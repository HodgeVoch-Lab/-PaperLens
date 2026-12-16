import { devices, expect, test, webkit, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { selectPdfText, selectedPdfTextBox } from './pdf-selection'

const fixture = fileURLToPath(new URL('../public/reading-sample.pdf', import.meta.url))
const firstPage = '[data-page-number="1"]'

function marginNoteGeometry(note: Locator) {
  return note.evaluate((element) => {
    const viewport = element.closest('.reader-scroll')!
    const paper = element.closest('.page-spread')!.querySelector('.pdf-sheet')!.getBoundingClientRect()
    const { x, y, width, height } = element.getBoundingClientRect()
    return { width, height, paperWidth: paper.width, paperHeight: paper.height,
      position: { x, y, paperX: paper.x, paperY: paper.y, left: viewport.scrollLeft, top: viewport.scrollTop } }
  })
}

function mixedSizePdf(count: number) {
  const pageIds = Array.from({ length: count }, (_, index) => index + 4)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`,
    '<< /Length 0 >>\nstream\nendstream',
    ...pageIds.map((_, index) =>
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${index % 3 === 1 ? '840 480' : '600 840'}] /Contents 3 0 R >>`),
  ]
  return pdfObjects(objects)
}

function pdfObjects(objects: string[]) {
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = pdf.length
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'ascii')
}

function pdfWithPicture() {
  const artwork = 'q 640 0 0 350 0 70 cm /Im0 Do Q\nBT /F1 24 Tf 32 30 Td (Reference text) Tj ET'
  return pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 420] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${artwork.length} >>\nstream\n${artwork}\nendstream`,
    '<< /Type /XObject /Subtype /Image /Width 2 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 13 >>\nstream\nff00000000ff>\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ])
}

function pdfWithText(pages: string[]) {
  return pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((text, index) => {
      const stream = `BT /F1 15 Tf 40 350 Td (${text}) Tj ET`
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 850] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ]
    }),
  ])
}

test('本页译文位于原文左侧、遵循学术术语并在刷新后保留', async ({ page }) => {
  const payloads: { blocks: { id: number; text: string }[]; glossary: { english: string; chinese: string }[] }[] = []
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/translate-page', (route) => {
    const input = route.request().postDataJSON() as (typeof payloads)[number]
    payloads.push(input)
    return route.fulfill({ json: { provider: 'deepseek', blocks: input.blocks.map(({ id, text }) => ({
      id, text: text.includes('Feature extraction') ? '特征提取与信号处理' : '右栏的译文',
    })) } })
  })
  await page.route('**/api/interpret', (route) => route.fulfill({ json: { mode: 'ai', translation: '模拟服务译文', detail: '' } }))
  const stream = 'BT /F1 15 Tf 40 640 Td (Feature extraction in signals.) Tj ET\n' +
    'BT /F1 15 Tf 345 640 Td (Evaluation appears in this column.) Tj ET'
  const source = pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 780] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ])
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'two-columns.pdf', mimeType: 'application/pdf', buffer: source })
  const sheet = page.locator('.pdf-sheet[data-rendered="true"]')
  await expect(sheet.locator('.textLayer')).toContainText('Feature extraction')
  await page.getByRole('button', { name: '我的词汇库' }).click()
  await page.getByRole('button', { name: '学术术语库' }).click()
  const terms = page.getByRole('dialog', { name: '自定义学术术语库' })
  await terms.getByRole('button', { name: '添加术语' }).click()
  await terms.getByLabel('英文术语').fill('feature extraction')
  await terms.getByLabel('首选中文译法').fill('特征提取')
  await terms.getByRole('button', { name: '保存术语' }).click()
  await expect(terms.getByText('特征提取', { exact: true })).toBeVisible()
  await terms.getByRole('button', { name: '关闭窗口' }).click()
  await page.getByRole('button', { name: '本页笔记', exact: true }).click()
  const note = page.getByRole('article', { name: '第 1 页笔记' })
  await note.getByRole('textbox', { name: '第 1 页笔记内容' }).fill('保留在右侧的阅读笔记')
  await note.getByRole('button', { name: '保存本页笔记' }).click()
  await page.getByRole('button', { name: '翻译本页', exact: true }).click()
  const translated = page.getByRole('complementary', { name: '第 1 页中文译文' })
  await expect(translated).toContainText('特征提取与信号处理')
  await expect(translated).toContainText('右栏的译文')
  expect(payloads[0].blocks).toHaveLength(2)
  expect(payloads[0].glossary).toEqual([{ english: 'feature extraction', chinese: '特征提取' }])
  const boxes = await translated.evaluate((element) => {
    const spread = element.closest('.page-spread')!
    return [element, spread.querySelector('.pdf-sheet')!, spread.querySelector('.page-note-card')!,
      ...element.querySelectorAll('.translated-paragraph'), ...spread.querySelectorAll('.textLayer span')]
      .map((part) => { const r = part.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right } })
  })
  expect(boxes[0].right).toBeLessThan(boxes[1].x)
  expect(boxes[1].right).toBeLessThanOrEqual(boxes[2].x + 1)
  expect(Math.abs(boxes[3].y - boxes[5].y)).toBeLessThan(4)
  expect(boxes[4].x - boxes[3].x).toBeGreaterThan(200)
  await page.reload()
  await page.getByRole('button', { name: '显示本页译文', exact: true }).click()
  await expect(translated).toContainText('特征提取')
  expect(payloads).toHaveLength(1)
})

test('旧译文避免段落重叠，超长译文可读且公式连同编号完整显示', async ({ page }) => {
  const formula = [
    'BT /F1 14 Tf 168 430 Td (a =) Tj ET',
    'BT /F1 14 Tf 216 440 Td (b) Tj ET',
    '2 w 212 436 m 228 436 l S',
    'BT /F1 14 Tf 216 421 Td (c) Tj ET',
    'BT /F1 14 Tf 496 430 Td (\\(7.18\\)) Tj ET',
  ].join('\n')
  const source = pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [4 0 R 6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 780] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
    '<< /Length ' + formula.length + ' >>\nstream\n' + formula + '\nendstream',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 780] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>',
    '<< /Length 0 >>\nstream\nendstream',
  ])
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'dense-translation.pdf', mimeType: 'application/pdf', buffer: source })
  await expect(page.locator('[data-page-number="1"] .textLayer')).toContainText('a =')
  let requests = 0
  await page.route('**/api/translate-page', (route) => { requests++; return route.abort() })
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('paperlens')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(['papers', 'pageTranslations'], 'readwrite')
      const papers = transaction.objectStore('papers').getAll()
      papers.onsuccess = () => {
        const { id } = papers.result.find(({ name }) => name === 'dense-translation')!
        const block = (text: string, x: number, y: number, width: number) =>
          ({ text, rect: { x, y, width, height: .025 }, fontHeight: .019 })
        transaction.objectStore('pageTranslations').put({
          id: id + ':1', paperId: id, page: 1,
          blocks: [
            block('完整的第一段。'.repeat(16), .07, .15, .76),
            block('本应紧随其后的译文。', .16, .153, .54),
            block('a =', .28, .43, .037),
            block('b', .36, .42, .014),
            block('c', .36, .449, .014),
            block('(7.18)', .826, .43, .06),
            block('页尾内容。'.repeat(24) + '末尾仍可见', .07, .95, .76),
          ],
        })
      }
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()
  })
  await page.reload()
  await page.getByRole('button', { name: '显示本页译文', exact: true }).click()
  const side = page.getByRole('complementary', { name: '第 1 页中文译文' })
  const paragraph = side.locator('.translated-paragraph-text')
  const image = side.getByRole('img', { name: /原文公式.*\bb\b.*\bc\b.*7\.18/ })
  await expect(image).toBeVisible()
  expect(await image.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element
    const pixels = element.getContext('2d')!.getImageData(0, 0, width, height).data
    let bar = false
    let number = false
    for (let y = 0; y < height; y++) {
      let run = 0
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4
        const ink = pixels[offset] < 130 && pixels[offset + 3] > 0
        if (ink && x > width * .87) number = true
        run = ink && x > width * .1 && x < width * .22 ? run + 1 : 0
        if (run > width * .025) bar = true
      }
    }
    return bar && number
  })).toBe(true)
  expect(await paragraph.count()).toBe(3)
  const first = (await paragraph.nth(0).boundingBox())!
  const second = (await paragraph.nth(1).boundingBox())!
  expect(first.y + first.height).toBeLessThan(second.y)
  expect(await paragraph.evaluateAll((items) => items.every((item) => item.clientHeight >= item.scrollHeight))).toBe(true)
  await expect(paragraph.last()).toContainText('末尾仍可见')
  const sideBox = (await side.boundingBox())!
  const sourceBox = (await page.locator('[data-page-number="1"] .pdf-sheet').boundingBox())!
  const nextPage = (await page.locator('[data-page-number="2"]').boundingBox())!
  expect(sideBox.height).toBeGreaterThan(sourceBox.height)
  expect(sideBox.y + sideBox.height).toBeLessThan(nextPage.y)
  expect(requests).toBe(0)
})

test('AI 问答把转义损坏的科学公式渲染为数学标记', async ({ page }) => {
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/ask', (route) => route.fulfill({ json: {
    answer: '公式 $$x = \u000crac{d}{t}$$\n其中 x 是速度，d 是位移，t 是所用时间。',
  } }))
  await page.goto('/')
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const panel = page.getByRole('region', { name: 'AI 问答' })
  await panel.getByRole('checkbox', { name: '全文问答（附出处）' }).uncheck()
  await panel.getByRole('textbox').fill('如何计算速度？')
  await panel.getByRole('button', { name: '提问', exact: true }).click()
  await expect(panel.locator('math mfrac')).toBeVisible()
  await expect(panel.getByText('其中 x 是速度', { exact: false })).toBeVisible()
})

test('筛选 Zotero 附件、导入 PDF 并在刷新后复用同一份副本', async ({ page }) => {
  const entries = '/api/zotero/pdfs'
  const data = {
    instance: 'fixture', collections: [{ key: 'COL23456', name: '测试分类', parentCollection: false }],
    documents: [
      { key: 'PDF23456', title: 'Zotero 导入测试', filename: 'Reference.pdf', authors: 'Ada Chen',
        tags: ['Zotero 测试标签'], collections: ['COL23456'] },
      { key: 'PDF23457', title: '其他文献', filename: 'Other.pdf', authors: '', tags: [], collections: [] },
    ],
  }
  await page.route(entries, (route) => route.fulfill({ json: data }))
  let downloads = 0
  await page.route('**/api/zotero/pdfs/PDF23456?*', (route) => {
    downloads++
    return route.fulfill({ contentType: 'application/pdf', body: pdfWithText(['Zotero import fixture']) })
  })
  await page.goto('/')
  const openDialog = () => page.getByRole('button', { name: '从 Zotero 导入' }).click()
  await openDialog()
  const dialog = page.getByRole('dialog', { name: '从 Zotero 导入' })
  await dialog.getByLabel('Zotero 分类').selectOption('COL23456')
  await expect(dialog.getByText('其他文献')).toHaveCount(0)
  await dialog.getByLabel('搜索 Zotero 文献').fill('Ada')
  await dialog.getByLabel('导入到 PaperLens').selectOption({ label: '示例文献' })
  await dialog.getByRole('button', { name: '导入 PDF', exact: true }).click()
  await dialog.getByRole('button', { name: '打开已导入文献' }).click()
  await expect(page.locator('.textLayer').getByText('Zotero import fixture')).toBeVisible()
  await page.reload()
  await expect(page.locator('.textLayer').getByText('Zotero import fixture')).toBeVisible()
  await openDialog()
  await expect(dialog.getByRole('button', { name: '打开已导入文献' })).toHaveCount(1)
  await dialog.getByRole('button', { name: '关闭窗口' }).click()
  await page.getByRole('button', { name: '管理文献 Zotero 导入测试' }).click()
  const details = page.getByRole('dialog', { name: '文献信息' })
  await expect(details.getByLabel('标签')).toHaveValue('Zotero 测试标签')
  await expect(details.getByRole('link', { name: '在 Zotero 中定位原条目' })).toHaveAttribute('href', 'zotero://select/library/items/PDF23456')
  await details.getByRole('button', { name: '关闭窗口' }).click()
  expect(downloads).toBe(1)

  let opened = 0
  await page.route('**/api/desktop-open/*', (route) => {
    opened++
    return route.fulfill({
      headers: { 'X-PaperLens-Document': encodeURIComponent(JSON.stringify({
        id: 'zotero-fixture-PDF23456', name: '来自动作的新标题', tags: [], zoteroKey: 'PDF23456',
      })) },
      contentType: 'application/pdf', body: pdfWithText(['This file should not replace the saved copy']),
    })
  })
  await page.goto('/#open-pdf=84e2a89e3d024df4b3db05407badf987')
  await expect.poll(() => opened).toBe(1)
  await expect(page.locator('.textLayer').getByText('Zotero import fixture')).toBeVisible()
  await expect(page).not.toHaveURL(/#open-pdf/)
  await expect(page.getByRole('button', { name: '管理文献 Zotero 导入测试' })).toHaveCount(1)
})

test('桌面阅读台显示三栏、实际 PDF 像素与模拟词条', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const library = page.getByRole('complementary', { name: '文献目录' })
  const tools = library.getByRole('group', { name: '文献工具' })
  await expect(tools.getByRole('button')).toHaveText(['全库搜索', '论文证据对照', '并排阅读', '链接管理器', '我的词汇库'])
  const [libraryBox, toolsBox] = await Promise.all([library.boundingBox(), tools.boundingBox()])
  expect(toolsBox!.y + toolsBox!.height).toBeCloseTo(libraryBox!.y + libraryBox!.height)
  await expect(page.getByRole('main', { name: 'PDF 阅读区' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '翻译与笔记' })).toBeVisible()
  await expect(page.getByText('互信息', { exact: true })).toBeVisible()
  await expect(page.getByText('离线模拟', { exact: true })).toBeVisible()
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  const hasInk = await page.locator(`${firstPage} canvas.pdf-source`).evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, index) => index % 4 === 0 && value < 90)
  })
  expect(hasInk).toBeTruthy()
  expect(errors).toEqual([])
  if (process.env.PAPERLENS_SCREENSHOTS === '1') await page.screenshot({ path: '.local/paperlens-desktop.png' })
  await page.locator(`${firstPage} .pdf-sheet`).click({ position: { x: 16, y: 18 } })
  await expect(page.locator('.mark-selection')).toHaveCount(0)
})

test('本机页面的截图按钮启动框选，服务不可用时说明启动方式', async ({ page }) => {
  let clicks = 0
  await page.route('**/api/desktop-capture', (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['x-paperlens-action']).toBe('screenshot')
    clicks += 1
    if (clicks === 1) return route.fulfill({ status: 202 })
    return route.fulfill({ status: 503, json: { error: '请用 Windows 桌面快捷方式启动。' } })
  })
  await page.goto('/')
  const banner = page.getByRole('banner')
  const button = banner.getByRole('button', { name: '截图', exact: true })
  await expect(button).toBeVisible()
  expect(clicks).toBe(0)
  const accepted = page.waitForResponse((response) => response.url().endsWith('/api/desktop-capture') && response.status() === 202)
  await button.click()
  await accepted
  await button.click()
  await expect(page.getByRole('alert')).toHaveText(/桌面快捷方式启动/)
  expect(clicks).toBe(2)
})

test('中文全文问答在长文中找到英文证据，点击引用跳到该页原文', async ({ page }) => {
  const quote = 'The authors used a randomized validation protocol.'
  const question = '作者如何验证结论？'
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/document-keywords', (route) => {
    const body = route.request().postDataJSON()
    expect(body.question).toBeTruthy()
    expect(body.passages).toBeUndefined()
    return route.fulfill({ json: { terms: ['randomized validation protocol', '验证'] } })
  })
  await page.route('**/api/ask-document', (route) => {
    const input = route.request().postDataJSON()
    expect(input.passages.length).toBeLessThanOrEqual(10)
    if (input.question !== question) {
      expect(input.history.at(-1).question).toBe(question)
      return route.fulfill({ json: { provider: 'deepseek', claims: [], insufficientEvidence: true } })
    }
    const match = input.passages.find((item: { text: string }) => item.text.includes(quote))
    expect(match?.page).toBe(12)
    return route.fulfill({ json: { provider: 'deepseek', insufficientEvidence: false,
      claims: [{ text: '作者采用随机化验证方案。', citations: [{ id: match.id, quote }] }],
    } })
  })
  await page.goto('/')
  const pages = Array.from({ length: 15 }, (_, index) => index === 11 ? quote : `Unrelated material on page ${index + 1}`)
  await page.getByLabel('选择文献文件').setInputFiles({ name: '实验论文.pdf', mimeType: 'application/pdf', buffer: pdfWithText(pages) })
  await expect(page.getByRole('heading', { name: '实验论文' })).toBeVisible()
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const qa = page.getByRole('region', { name: 'AI 问答' })
  await expect(qa.getByRole('checkbox', { name: '全文问答（附出处）' })).toBeChecked()
  await qa.getByRole('textbox', { name: '你的问题' }).fill(question)
  await qa.getByRole('button', { name: '提问', exact: true }).click()
  const answer = qa.getByRole('article', { name: 'AI 回答' })
  await expect(answer).toContainText('作者采用随机化验证方案。')
  await answer.getByRole('button', { name: `第 12 页 ${quote}` }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('12')
  await expect(page.locator('[data-page-number="12"] .mark-text-target')).toBeVisible()
  await qa.getByRole('textbox', { name: '继续追问' }).fill('作者最喜欢的音乐是什么？')
  await qa.getByRole('button', { name: '追问', exact: true }).click()
  await expect(answer).toContainText('没有找到足以回答此问题的原文依据。')
  await expect(answer.getByRole('button')).toHaveCount(0)
})

test('全库搜索离线显示跨文献正文、笔记和词汇，结果可定位', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') requests.push(request.url())
  })
  await page.goto('/')
  await selectPdfText(page, 'mutual information')
  await page.getByRole('button', { name: '加入词汇库' }).click()
  await expect(page.getByRole('button', { name: '已收录' })).toBeDisabled()
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await page.getByRole('button', { name: '写本页笔记（第 2 页）' }).click()
  await page.getByRole('textbox', { name: '第 2 页笔记内容' }).fill('复习笔记：mutual information 与独立性。')
  await page.getByRole('button', { name: '保存本页笔记' }).click()
  await expect(page.getByRole('status').filter({ hasText: '已保存第 2 页笔记' })).toBeVisible()
  const quote = 'Compare mutual information across both channels.'
  await page.getByLabel('选择文献文件').setInputFiles({
    name: '信号研究.pdf', mimeType: 'application/pdf', buffer: pdfWithText(['Opening page', quote]),
  })
  await expect(page.getByRole('heading', { name: '信号研究' })).toBeVisible()

  const dialog = page.getByRole('dialog', { name: '全库搜索' })
  async function searchAll() {
    await page.getByRole('button', { name: '全库搜索', exact: true }).click()
    await dialog.getByRole('searchbox', { name: '全库关键词' }).fill('mutual information')
    await dialog.getByRole('button', { name: '搜索', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('搜索完成')
  }
  await searchAll()
  const body = dialog.getByRole('region', { name: '正文', exact: true })
  await expect(body).toContainText('Notes on Information Theory')
  await expect(body).toContainText('信号研究')
  await expect(dialog.getByRole('region', { name: '词汇', exact: true })).toContainText('mutual information')
  await dialog.getByRole('region', { name: '笔记和批注' }).getByRole('button', { name: /复习笔记/ }).click()
  await expect(page.getByRole('heading', { name: 'Notes on Information Theory', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(page.getByRole('article', { name: '第 2 页笔记' })).toContainText('复习笔记')

  await searchAll()
  await dialog.getByRole('region', { name: '词汇', exact: true }).getByRole('button').click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('1')
  await searchAll()
  await body.getByRole('button', { name: /信号研究.*第 2 页/ }).click()
  await expect(page.getByRole('heading', { name: '信号研究' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(page.locator('[data-page-number="2"] .mark-text-target')).toBeVisible()
  expect(requests).toEqual([])
})

test('右键建立跨文献链接，圆点跟随缩放并在刷新后准确双向定位', async ({ page }) => {
  await page.goto('/')
  await selectPdfText(page, 'mutual information')
  const selection = await selectedPdfTextBox(page)
  const original = page.locator(`${firstPage} .pdf-sheet`)
  const box = (await original.boundingBox())!
  const origin = { x: selection.x + selection.width / 2, y: selection.y + selection.height / 2 }
  await page.mouse.click(origin.x, origin.y, { button: 'right' })
  const menu = page.getByRole('menu', { name: '页面操作' })
  await expect(menu.getByRole('menuitem', { name: '建立链接终点', exact: true })).toBeDisabled()
  await menu.getByRole('menuitem', { name: '建立链接起点', exact: true }).click()
  const start = page.getByRole('button', { name: '起点 · 链接 1', exact: true })
  await expect(start).toHaveAttribute('data-link-pending', 'true')
  const marker = (await start.boundingBox())!
  expect(marker.x + marker.width / 2).toBeCloseTo(origin.x, 0)
  await page.reload()
  await expect(start).toHaveAttribute('data-link-pending', 'true')
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(original).toHaveAttribute('data-rendered', 'true')
  const [scaledDot, scaledPage] = await Promise.all([start.boundingBox(), original.boundingBox()])
  const initialRatio = (origin.x - box.x) / box.width
  expect((scaledDot!.x + scaledDot!.width / 2 - scaledPage!.x) / scaledPage!.width).toBeCloseTo(initialRatio, 4)

  await page.getByLabel('选择文献文件').setInputFiles({
    name: '链接参考资料.pdf', mimeType: 'application/pdf', buffer: pdfWithText(['Introduction', 'Evidence for the reference']),
  })
  await expect(page.getByRole('heading', { name: '链接参考资料', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  const destination = page.locator('[data-page-number="2"] .pdf-sheet')
  await expect(destination).toHaveAttribute('data-rendered', 'true')
  await destination.click({ button: 'right', position: { x: 180, y: 535 } })
  await menu.getByRole('menuitem', { name: '建立链接终点', exact: true }).click()
  const end = page.getByRole('button', { name: '终点 · 链接 1', exact: true })
  await expect(end).toBeInViewport()

  const manager = page.getByRole('dialog', { name: '链接管理器' })
  await page.getByRole('button', { name: '链接管理器', exact: true }).click()
  await expect(manager.getByText('mutual information', { exact: true })).toBeVisible()
  await manager.getByRole('button', { name: '重命名链接' }).click()
  await manager.getByRole('textbox', { name: '链接名称' }).fill('验证方法出处')
  await manager.getByRole('button', { name: '保存名称' }).click()
  await expect(manager.getByRole('heading', { name: '验证方法出处' })).toBeVisible()
  await manager.getByRole('button', { name: /起点 · 第 1 页/ }).click()
  const renamedStart = page.getByRole('button', { name: '起点 · 验证方法出处', exact: true })
  await expect(renamedStart).toHaveAttribute('data-link-focused', 'true')
  await renamedStart.click()
  const renamedEnd = page.getByRole('button', { name: '终点 · 验证方法出处', exact: true })
  await expect(renamedEnd).toHaveAttribute('data-link-focused', 'true')
  await expect(renamedEnd).toBeInViewport()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await page.reload()
  await expect(renamedEnd).toBeVisible()
  await renamedEnd.click()
  await expect(renamedStart).toHaveAttribute('data-link-focused', 'true')

  await page.getByRole('button', { name: '链接管理器', exact: true }).click()
  await manager.getByRole('searchbox', { name: '搜索链接' }).fill('链接参考资料')
  await expect(manager.getByRole('heading', { name: '验证方法出处' })).toBeVisible()
  await manager.getByRole('button', { name: '删除链接' }).click()
  await manager.getByRole('button', { name: '确认删除' }).click()
  await expect(manager.getByRole('heading', { name: '验证方法出处' })).toHaveCount(0)
  await manager.getByRole('button', { name: '关闭窗口' }).click()
  await expect(renamedStart).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: '链接管理器', exact: true }).click()
  await expect(manager.getByRole('heading', { name: '验证方法出处' })).toHaveCount(0)
})

test('多篇论文证据对照按文献展示引文，能打开原文和并排阅读', async ({ page }) => {
  const first = 'The trial used a randomized validation protocol.'
  const second = 'Sensitivity was the primary evaluation metric.'
  let requests = 0
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/document-keywords', (route) => {
    requests++
    expect(route.request().postDataJSON().question).toContain('比较有效性')
    return route.fulfill({ json: { terms: ['validation protocol', 'evaluation metric'] } })
  })
  await page.route('**/api/compare-documents', (route) => {
    const { documents } = route.request().postDataJSON()
    expect(documents).toHaveLength(2)
    expect(documents.map((item: { id: number }) => item.id)).toEqual([1, 2])
    const one = documents[0].passages.find((item: { text: string }) => item.text.includes(first))
    const two = documents[1].passages.find((item: { text: string }) => item.text.includes(second))
    expect(one.page).toBe(2)
    expect(two.page).toBe(2)
    return route.fulfill({ json: { rows: [
      { document: 1, method: { text: '采用随机化验证。', citations: [{ id: one.id, quote: first }] }, metrics: null, conclusion: null },
      { document: 2, method: { text: '跨文献伪造内容', citations: [{ id: two.id, quote: first }] },
        metrics: { text: '以灵敏度为指标。', citations: [{ id: two.id, quote: second }] }, conclusion: null },
    ] } })
  })
  await page.goto('/')
  await page.getByLabel('选择文献文件').setInputFiles([
    { name: '实验甲.pdf', mimeType: 'application/pdf', buffer: pdfWithText(['Introduction A', first]) },
    { name: '实验乙.pdf', mimeType: 'application/pdf', buffer: pdfWithText(['Introduction B', second]) },
  ])
  await expect(page.getByRole('status').filter({ hasText: '已导入 2 份文献' })).toBeVisible()
  const entry = page.getByRole('button', { name: '论文证据对照', exact: true })
  await entry.click()
  const dialog = page.getByRole('dialog', { name: '多篇论文证据对照' })
  const generate = dialog.getByRole('button', { name: '生成证据对照' })
  await expect(generate).toBeDisabled()
  for (const name of ['实验甲', '实验乙']) await dialog.getByRole('checkbox', { name, exact: true }).uncheck()
  await dialog.getByRole('checkbox', { name: '实验甲' }).check()
  await dialog.getByRole('checkbox', { name: '实验乙' }).check()
  await dialog.getByRole('textbox', { name: '关注的问题（选填）' }).fill('比较有效性验证的方法')
  await generate.click()
  const table = dialog.getByRole('table', { name: '论文证据对照结果' })
  await expect(table.getByRole('row', { name: /实验甲/ })).toContainText('采用随机化验证。')
  await expect(table.getByRole('row', { name: /实验乙/ })).toContainText('以灵敏度为指标。')
  await expect(table.getByText('跨文献伪造内容')).toHaveCount(0)
  await expect(table.getByText('未找到依据', { exact: true })).toHaveCount(4)
  await table.getByRole('button', { name: `第 2 页 ${second}` }).click()
  await expect(page.getByRole('heading', { name: '实验乙', exact: true })).toBeVisible()
  await expect(page.locator('[data-page-number="2"] .mark-text-target')).toBeVisible()
  await entry.click()
  await expect(table).toBeVisible()
  await dialog.getByRole('button', { name: '并排阅读这两篇' }).click()
  const parallel = page.getByRole('dialog', { name: '双文档并排阅读' })
  await expect(parallel.getByLabel('左侧文献').locator('option:checked')).toHaveText('实验甲')
  await expect(parallel.getByLabel('右侧文献').locator('option:checked')).toHaveText('实验乙')
  expect(requests).toBe(1)
})

test('并排阅读的文献、页码和缩放各自独立，退出回到原阅读位置', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('选择文献文件').setInputFiles({
    name: '对照教材.pdf', mimeType: 'application/pdf', buffer: pdfWithText(['First sample page', 'Second sample page', 'Third sample page']),
  })
  await expect(page.getByRole('heading', { name: '对照教材', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await page.getByRole('button', { name: '并排阅读', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '双文档并排阅读' })
  const left = dialog.getByRole('region', { name: '左侧阅读区', exact: true })
  const right = dialog.getByRole('region', { name: '右侧阅读区', exact: true })
  await expect(left.locator('.pdf-sheet')).toHaveAttribute('data-rendered', 'true')
  await expect(right.locator('.pdf-sheet')).toHaveAttribute('data-rendered', 'true')
  expect((await left.boundingBox())!.x).toBeLessThan((await right.boundingBox())!.x)
  await expect(left.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(right.getByRole('textbox', { name: '页码' })).toHaveValue('1')
  await left.getByRole('button', { name: '放大' }).click()
  await expect(left.getByLabel('缩放比例')).toHaveText('115%')
  await expect(right.getByLabel('缩放比例')).toHaveText('100%')
  await right.getByRole('button', { name: '下一页' }).click()
  await right.getByRole('button', { name: '下一页' }).click()
  await expect(right.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  await expect(left.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await right.getByLabel('右侧文献').selectOption({ label: '对照教材' })
  await expect(right.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(right.locator('.textLayer')).toContainText('Second sample page')
  await dialog.getByRole('button', { name: '关闭窗口' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(page.getByLabel('缩放比例')).toHaveText('100%')
})

test('DeepSeek 精读状态、翻译、专业解释及附选区问答能在阅读台使用', async ({ page }) => {
  const interpretations: { action: string; text: string }[] = []
  const questions: { question: string; text: string; context: string; history?: { question: string; answer: string }[] }[] = []
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek', model: 'deepseek-flash' } }))
  await page.route('**/api/interpret', async (route) => {
    const input = route.request().postDataJSON()
    interpretations.push(input)
    await route.fulfill({ json: { mode: 'ai', provider: 'deepseek', translation: '信息论', detail: '用概率描述信息。',
      grammar: input.action === 'explain' ? '在句中充当主语。' : '' } })
  })
  await page.route('**/api/ask', (route) => {
    questions.push(route.request().postDataJSON())
    return route.fulfill({ json: { provider: 'deepseek', answer: '熵可以衡量随机变量的不确定性。' } })
  })
  await page.goto('/')
  await expect(page.locator('.inspector-footer')).toHaveText('DeepSeek · deepseek-flash')
  expect(interpretations).toHaveLength(0)
  await selectPdfText(page, 'Information theory')
  await expect(page.locator('.term-translation')).toHaveText('信息论')
  await expect(page.locator('.translation-heading .mode-badge')).toHaveText('DeepSeek')
  await page.getByRole('button', { name: '专业解释' }).click()
  await expect(page.locator('.grammar')).toContainText('充当主语')
  expect(interpretations.map(({ action }) => action)).toEqual(['translate', 'explain'])

  await page.getByRole('button', { name: '问答', exact: true }).click()
  await selectPdfText(page, 'Entropy')
  const panel = page.getByRole('region', { name: 'AI 问答' })
  await expect(panel.locator('.assistant-source blockquote')).toHaveText('Entropy')
  const include = panel.getByRole('checkbox', { name: '附上第 1 页选区与上下文' })
  await expect(include).toBeChecked()
  await panel.getByRole('textbox', { name: '你的问题' }).fill('这个术语是什么意思？')
  await panel.getByRole('button', { name: '提问' }).click()
  await expect(panel.getByRole('article', { name: 'AI 回答' })).toContainText('熵可以衡量随机变量的不确定性。')
  expect(questions[0].question).toBe('这个术语是什么意思？')
  expect(questions[0].text).toBe('Entropy')
  expect(questions[0].context).toContain('Entropy')

  await include.uncheck()
  await expect(panel.getByRole('button', { name: '总结要点' })).toBeDisabled()
  await panel.getByRole('textbox', { name: '继续追问' }).fill('举一个不确定性的例子')
  await panel.getByRole('button', { name: '追问', exact: true }).click()
  await expect(panel.getByRole('article', { name: 'AI 回答' })).toContainText('举一个不确定性的例子')
  expect(questions[1]).toEqual({ question: '举一个不确定性的例子', text: '', context: '',
    history: [{ question: '这个术语是什么意思？', answer: '熵可以衡量随机变量的不确定性。' }] })
  await panel.getByText('此前问答（1）').click()
  await expect(panel.getByText('这个术语是什么意思？')).toBeVisible()
  await panel.getByRole('button', { name: '新对话' }).click()
  await expect(panel.getByRole('article', { name: 'AI 回答' })).toHaveCount(0)
  await include.check()
  const tasks = [
    ['总结要点', '主旨'], ['解释公式', '每个符号'], ['研究方法与结论', '实验设计'],
    ['梳理术语', '当前研究语境'], ['分析局限', '推断'],
  ]
  for (const [label, instruction] of tasks) {
    await panel.getByRole('button', { name: label }).click()
    await expect(panel.getByRole('article', { name: 'AI 回答' })).toContainText(label)
    expect(questions.at(-1)).toMatchObject({ text: 'Entropy', question: expect.stringContaining(instruction) })
  }
  expect(questions[2].history).toBeUndefined()
  expect(questions.at(-1)?.history).toHaveLength(3)
  expect(interpretations).toHaveLength(2)
})

test('问答保存发出时的原文，把回答加到原页末尾或新建页边笔记', async ({ page }) => {
  let releaseFirst!: () => void
  const pending = new Promise<void>((resolve) => { releaseFirst = resolve })
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/interpret', (route) => route.fulfill({ json: { mode: 'ai', translation: '信息论', detail: '' } }))
  await page.route('**/api/ask', async (route) => {
    const { text } = route.request().postDataJSON()
    if (text === 'Information theory') await pending
    await route.fulfill({ json: { answer: text === 'Information theory' ? '第一条回答解释信息论。' : '第二条回答解释熵。', provider: 'deepseek' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '本页笔记', exact: true }).click()
  const pageNote = page.getByRole('article', { name: '第 1 页笔记' })
  const input = pageNote.getByRole('textbox', { name: '第 1 页笔记内容' })
  await input.fill('已有的总结合集')
  await input.press('ControlOrMeta+a')
  await pageNote.getByRole('button', { name: '加粗', exact: true }).click()
  await pageNote.getByRole('button', { name: '保存本页笔记' }).click()
  const reader = page.getByRole('region', { name: '可滚动阅读页' })
  await reader.evaluate((element) => { element.scrollLeft = 0; element.scrollTop = 0 })
  await selectPdfText(page, 'Information theory')
  await page.getByRole('button', { name: '写页边笔记' }).click()
  await page.getByRole('textbox', { name: '笔记内容' }).fill('这条是我已有的旁注。')
  await page.getByRole('button', { name: '保存笔记', exact: true }).click()
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const panel = page.getByRole('region', { name: 'AI 问答' })
  await expect(panel.locator('.assistant-source blockquote')).toHaveText('Information theory')
  await panel.getByRole('textbox', { name: '你的问题' }).fill('解释第一处选区')
  await panel.getByRole('button', { name: '提问', exact: true }).click()
  await selectPdfText(page, 'Entropy')
  await expect(panel.locator('.assistant-source blockquote')).toHaveText('Entropy')
  releaseFirst()
  const latest = panel.getByRole('article', { name: 'AI 回答' })
  await expect(latest).toContainText('第一条回答解释信息论。')
  await panel.getByRole('textbox', { name: '继续追问' }).fill('解释第二处选区')
  await panel.getByRole('button', { name: '追问', exact: true }).click()
  await expect(latest).toContainText('第二条回答解释熵。')
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')

  await panel.getByText('此前问答（1）').click()
  const oldAnswer = panel.locator('.assistant-history .assistant-answer')
  await oldAnswer.getByRole('button', { name: '加入本页笔记', exact: true }).click()
  await expect(oldAnswer.getByRole('button', { name: '已加入本页笔记' })).toBeDisabled()
  await oldAnswer.getByRole('button', { name: '加入页边笔记', exact: true }).click()
  await expect(oldAnswer.getByRole('button', { name: '已加入页边笔记' })).toBeDisabled()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const entries = page.locator('.entry-card')
  const wholePage = entries.filter({ has: page.getByRole('button', { name: '本页笔记 · 第 1 页' }) })
  const comments = entries.filter({ has: page.getByRole('button', { name: '批注 · 第 1 页' }) })
  const newComment = comments.filter({ hasText: '第一条回答解释信息论。' })
  await expect(comments).toHaveCount(2)
  await expect(comments.filter({ hasText: '这条是我已有的旁注。' })).toHaveCount(1)
  const paragraphs = ['我选中的内容', 'Information theory', 'AI 的回答', '第一条回答解释信息论。']
  await expect(wholePage.locator('p').filter({ hasText: /\S/ })).toHaveText(['已有的总结合集', ...paragraphs])
  await expect(wholePage.locator('strong').first()).toHaveText('已有的总结合集')
  await expect(newComment.locator('p').filter({ hasText: /\S/ })).toHaveText(paragraphs)
  await expect(page.getByRole('button', { name: '本页笔记 · 第 2 页' })).toHaveCount(0)

  await page.reload()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await expect(wholePage).toContainText('第一条回答解释信息论。')
  await expect(newComment).toContainText('Information theory')
})

test('没配置密钥时问答显示配置提示', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const panel = page.getByRole('region', { name: 'AI 问答' })
  await expect(panel.getByText('待配置')).toBeVisible()
  await expect(panel.getByRole('button', { name: '提问' })).toBeDisabled()
})

test('框选只截取指定图片区域，可选择翻译和解释并返回原生划词', async ({ page }) => {
  const calls: { image: string; action: string }[] = []
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/interpret', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek', translation: '参考文字', detail: '' } }))
  await page.route('**/api/interpret-image', (route) => {
    const input = route.request().postDataJSON()
    calls.push(input)
    return route.fulfill({ json: {
      text: 'Image label', translation: '图片标签', detail: input.action === 'explain' ? '这是图中的标识。' : '',
    } })
  })
  await page.goto('/')
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  await page.getByLabel('选择文献文件').setInputFiles({ name: '图文示例.pdf', mimeType: 'application/pdf', buffer: pdfWithPicture() })
  await expect(page.getByRole('heading', { name: '图文示例', exact: true })).toBeVisible()
  const toggle = page.getByRole('button', { name: '框选图片' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  const layer = page.locator(`${firstPage} .image-picker-active`)
  await expect(layer).toBeVisible()
  const box = (await layer.boundingBox())!
  // Start at the lower-right to exercise reverse dragging.
  await page.mouse.move(box.x + box.width * .36, box.y + box.height * .52)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .12, box.y + box.height * .24, { steps: 6 })
  await page.mouse.up()
  const panel = page.getByRole('region', { name: '图片选区' })
  const preview = panel.getByRole('img')
  await expect(preview).toBeVisible()
  const crop = await preview.evaluate(async (element: HTMLImageElement) => {
    await element.decode()
    const canvas = document.createElement('canvas')
    canvas.width = element.naturalWidth
    canvas.height = element.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(element, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    return {
      width: canvas.width, height: canvas.height,
      allRed: !pixels.some((channel, i) => i % 4 === 0 && channel < 241 || i % 4 === 2 && channel > 8),
    }
  })
  expect(crop.allRed).toBe(true)
  expect(crop.width / crop.height).toBeCloseTo((box.width * .24) / (box.height * .28), 2)
  expect(calls).toHaveLength(0)
  await panel.getByRole('button', { name: '翻译图片' }).click()
  await expect(panel.getByText('图片标签', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '解释图片' }).click()
  await expect(panel.getByText('这是图中的标识。')).toBeVisible()
  const image = await preview.getAttribute('src')
  expect(calls).toEqual([{ image, action: 'translate' }, { image, action: 'explain' }])
  const relativeRegion = (locator: Locator) => locator.evaluate((element) => {
    const mark = element.getBoundingClientRect()
    const paper = element.closest('.pdf-sheet')!.getBoundingClientRect()
    return [(mark.left - paper.left) / paper.width, (mark.top - paper.top) / paper.height,
      mark.width / paper.width, mark.height / paper.height]
  })
  const region = await relativeRegion(page.locator(`${firstPage} .image-pick-frame`))
  await panel.getByRole('button', { name: '加入本页笔记', exact: true }).click()
  await expect(panel.getByRole('button', { name: '已加入本页笔记' })).toBeDisabled()
  await panel.getByRole('button', { name: '加入划线笔记', exact: true }).click()
  await expect(panel.getByRole('button', { name: '已加入划线笔记' })).toBeDisabled()
  const imageMark = page.locator(`${firstPage} .mark-comment-image`)
  await expect(imageMark).toHaveCount(1)
  const anchor = await relativeRegion(imageMark)
  region.forEach((value, index) => expect(anchor[index]).toBeCloseTo(value, 3))
  await toggle.focus()
  await page.keyboard.press('Escape')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await selectPdfText(page, 'Reference text', 'Reference text', true)
  await expect(page.locator('.excerpt-card')).toHaveText('Reference text')
  await expect(panel).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const entries = page.locator('.entry-card')
  const picture = entries.filter({ has: page.getByRole('button', { name: '图片笔记 · 第 1 页' }) })
  const wholePage = entries.filter({ has: page.getByRole('button', { name: '本页笔记 · 第 1 页' }) })
  await expect(wholePage).toContainText('这是图中的标识。')
  await expect(picture).toContainText('Image label')
  await expect(picture).toContainText('这是图中的标识。')
  await picture.getByRole('button', { name: '图片笔记 · 第 1 页' }).click()
  await expect(imageMark).toHaveClass(/mark-focused/)
})

test('AI 专业解释追加到原文所在页和已有划线笔记，保留排版与未保存草稿', async ({ page }) => {
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/interpret', (route) => route.fulfill({ json: {
    mode: 'ai', provider: 'deepseek', translation: '信息论', detail: '用概率描述信息。',
    grammar: route.request().postDataJSON().action === 'explain' ? '这里作主语。' : '',
  } }))
  await page.goto('/')
  const inspector = page.getByRole('complementary', { name: '翻译与笔记' })
  const reader = page.getByRole('region', { name: '可滚动阅读页' })
  const edit = page.getByRole('button', { name: '本页笔记', exact: true })
  const firstNote = page.getByRole('article', { name: '第 1 页笔记' })
  const input = firstNote.getByRole('textbox', { name: '第 1 页笔记内容' })
  const save = firstNote.getByRole('button', { name: '保存本页笔记' })

  await edit.click()
  await input.fill('原有的页面总结')
  await input.press('ControlOrMeta+a')
  await firstNote.getByRole('button', { name: '加粗' }).click()
  await save.click()
  await expect(firstNote.locator('strong')).toHaveText('原有的页面总结')
  await firstNote.getByRole('button', { name: '编辑第 1 页笔记' }).click()
  await input.press('ControlOrMeta+End')
  await input.press('Enter')
  await page.keyboard.insertText('仍在编辑的思考')
  await expect(input).toContainText('仍在编辑的思考')

  await reader.evaluate((element) => { element.scrollTop = 0; element.scrollLeft = 0 })
  await selectPdfText(page, 'Information theory')
  await expect(inspector.locator('.term-translation')).toHaveText('信息论')
  await inspector.getByRole('button', { name: '写页边笔记' }).click()
  await inspector.getByRole('textbox', { name: '笔记内容' }).fill('我对术语的原批注')
  await inspector.getByRole('button', { name: '保存笔记' }).click()
  await inspector.getByRole('button', { name: '翻译', exact: true }).click()
  await expect(inspector.getByRole('group', { name: '保存 AI 解释' })).toHaveCount(0)
  await inspector.getByRole('button', { name: '专业解释' }).click()
  await expect(inspector.locator('.grammar')).toContainText('这里作主语。')
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await inspector.getByRole('button', { name: '加入本页笔记', exact: true }).click()
  await expect(inspector.getByRole('button', { name: '已加入本页笔记' })).toBeDisabled()
  await inspector.getByRole('button', { name: '加入划线笔记', exact: true }).click()
  await expect(inspector.getByRole('button', { name: '已加入划线笔记' })).toBeDisabled()

  await inspector.getByRole('button', { name: '笔记', exact: true }).click()
  const comment = inspector.locator('.entry-card').filter({ has: page.getByRole('button', { name: '批注 · 第 1 页' }) })
  await expect(comment).toHaveCount(1)
  await expect(comment).toContainText('我对术语的原批注')
  await expect(comment).toContainText('这里作主语。')
  await expect(inspector.getByRole('button', { name: '本页笔记 · 第 2 页' })).toHaveCount(0)
  await inspector.getByRole('button', { name: '翻译', exact: true }).click()
  await inspector.getByRole('button', { name: '加入本页笔记', exact: true }).click()
  await expect(inspector.getByRole('button', { name: '已加入本页笔记' })).toBeDisabled()

  await page.getByRole('button', { name: '上一页', exact: true }).click()
  await expect(input).toContainText('仍在编辑的思考')
  await save.click()
  await expect(firstNote).toContainText('这里作主语。')
  await expect(firstNote.locator('strong').first()).toHaveText('原有的页面总结')
  await page.reload()
  await inspector.getByRole('button', { name: '笔记', exact: true }).click()
  const savedNote = inspector.locator('.entry-card').filter({ has: page.getByRole('button', { name: '本页笔记 · 第 1 页' }) })
  await expect(savedNote.locator('strong').first()).toHaveText('原有的页面总结')
  await expect(savedNote).toContainText('仍在编辑的思考')
  await expect(savedNote.getByText('用概率描述信息。', { exact: true })).toHaveCount(1)
  await expect(comment).toContainText('我对术语的原批注')
})

test('后端断开时可重新检测，设置内保存密钥后立即启用问答', async ({ page }) => {
  let ready = false
  let configured = false
  const dummyKey = 'fixture-api-key-0'
  const status = () => configured ? { mode: 'ai', provider: 'deepseek', model: 'deepseek-flash' } : { mode: 'mock' }
  await page.route('**/api/status', (route) => route.fulfill(ready ? { json: status() } : { status: 503 }))
  await page.route('**/api/ai-settings', (route) => {
    if (route.request().method() === 'PUT') {
      expect(route.request().postDataJSON()).toEqual({ apiKey: dummyKey })
      configured = true
    }
    return route.fulfill({ json: { status: status(), source: configured ? 'settings' : undefined } })
  })
  await page.route('**/api/ai-settings/check', (route) => {
    expect(route.request().method()).toBe('POST')
    return route.fulfill({ json: { model: 'deepseek-flash' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const panel = page.getByRole('region', { name: 'AI 问答' })
  await expect(panel.getByText('后端未连接', { exact: true })).toBeVisible()
  ready = true
  await panel.getByRole('button', { name: '重新检测' }).click()
  await expect(panel.getByText('待配置', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '打开 AI 设置' }).click()
  const settings = page.getByRole('dialog', { name: 'AI 设置' })
  const input = settings.getByLabel('DeepSeek API Key')
  await expect(input).toHaveAttribute('type', 'password')
  await expect(settings.getByRole('button', { name: '检查连接' })).toBeDisabled()
  await input.fill(dummyKey)
  await settings.getByRole('button', { name: '保存密钥' }).click()
  await expect(settings.getByText(/密钥已保存/)).toBeVisible()
  await expect(input).toHaveValue('')
  await settings.getByRole('button', { name: '检查连接' }).click()
  await expect(settings.getByText(/DeepSeek 连接正常/)).toBeVisible()
  await settings.getByRole('button', { name: '关闭 AI 设置' }).click()
  await expect(page.locator('.inspector-footer')).toHaveText('DeepSeek · deepseek-flash')
  await panel.getByRole('textbox', { name: '你的问题' }).fill('解释熵')
  await expect(panel.getByRole('button', { name: '提问' })).toBeEnabled()
  expect(await page.evaluate(() => Object.values(localStorage).some((value) => value.includes('fixture-api-key-0')))).toBe(false)
  await page.reload()
  await page.getByRole('button', { name: 'AI 设置', exact: true }).click()
  await expect(settings.getByText('由应用设置管理')).toBeVisible()
  await expect(input).toHaveValue('')
})

test('AI 大纲按原文顺序显示章节并跳到页内标题，刷新离线后仍可用', async ({ page }) => {
  let online = true
  let requests = 0
  await page.route('**/api/status', (route) => route.fulfill({ json: online ?
    { mode: 'ai', provider: 'deepseek', model: 'test-model' } : { mode: 'mock' } }))
  await page.route('**/api/outline', (route) => {
    requests++
    const { pages } = route.request().postDataJSON()
    expect(pages.map((source: { page: number }) => source.page)).toEqual([1, 2, 3])
    expect(pages[1].excerpts.join(' ')).toContain('Conditional entropy')
    return route.fulfill({ json: { sections: [
      { page: 3, title: '3. 通信', anchor: '3. Communication', level: 1 },
      { page: 2, title: '条件熵', anchor: 'Conditional entropy', level: 2 },
      { page: 2, title: '无原文的项目', anchor: 'Missing heading', level: 1 },
      { page: 2, title: '2. 熵', anchor: '2. Entropy', level: 1 },
    ] } })
  })
  await page.goto('/')
  const button = page.getByRole('button', { name: '文献大纲', exact: true })
  const outline = page.getByRole('region', { name: '文献大纲' })
  await button.click()
  const [triggerBox, outlineBox] = await Promise.all([button.boundingBox(), outline.boundingBox()])
  expect(outlineBox!.y - (triggerBox!.y + triggerBox!.height)).toBeLessThan(9)
  expect(outlineBox!.x + outlineBox!.width).toBeGreaterThan(triggerBox!.x)
  expect(outlineBox!.x).toBeLessThan(triggerBox!.x + triggerBox!.width)
  await expect(outline.getByText(/文字节选/)).toBeVisible()
  await outline.getByRole('button', { name: 'AI 生成大纲' }).click()
  await expect(outline.getByRole('listitem')).toHaveText(['2. 熵第 2 页', '条件熵第 2 页', '3. 通信第 3 页'])
  await expect(outline.getByRole('listitem').nth(1)).toHaveAttribute('data-level', '2')
  await outline.getByRole('button', { name: '条件熵 第 2 页' }).click()
  await expect(outline).toBeVisible()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  const section = page.locator('[data-page-number="2"]')
  const mark = section.locator('.mark-outline')
  await expect(mark).toBeInViewport()
  const toolbar = page.locator('.reader-toolbar')
  const heading = section.locator('.textLayer').getByText('Conditional entropy', { exact: true })
  await expect.poll(async () => {
    const [anchor, original] = await Promise.all([mark.boundingBox(), heading.boundingBox()])
    return Boolean(anchor && original && Math.abs(anchor.y - original.y) < 3)
  }).toBe(true)
  await expect.poll(async () => {
    const bottom = await toolbar.evaluate((element) => element.getBoundingClientRect().bottom)
    const offset = (await mark.boundingBox())!.y - bottom
    return offset >= 0 && offset < 100
  }).toBe(true)
  await page.getByRole('button', { name: '全文搜索' }).click()
  await page.getByRole('textbox', { name: '搜索 PDF 全文' }).click()
  await page.getByRole('button', { name: '关闭搜索' }).click()
  await expect(outline).toBeVisible()
  await outline.getByRole('button', { name: '关闭文献大纲' }).click()
  await expect(outline).toBeHidden()

  online = false
  await page.reload()
  await button.click()
  await outline.getByRole('button', { name: '3. 通信 第 3 页' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  await expect(page.locator('[data-page-number="3"] .mark-outline')).toBeInViewport()
  expect(requests).toBe(1)
})

test('无文字层的 PDF 生成大纲或全文问答时显示 OCR 提示且不请求 AI', async ({ page }) => {
  let requests = 0
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/outline', (route) => { requests++; return route.abort() })
  await page.route('**/api/document-keywords', (route) => { requests++; return route.abort() })
  await page.goto('/')
  await page.getByLabel('选择文献文件').setInputFiles({ name: '没有文字的 PDF.pdf', mimeType: 'application/pdf', buffer: mixedSizePdf(2) })
  await expect(page.getByRole('heading', { name: '没有文字的 PDF' })).toBeVisible()
  await page.getByRole('button', { name: '文献大纲', exact: true }).click()
  await page.getByRole('button', { name: 'AI 生成大纲' }).click()
  await expect(page.getByRole('region', { name: '文献大纲' }).getByRole('alert')).toContainText('OCR')
  await page.getByRole('button', { name: '问答', exact: true }).click()
  const assistant = page.getByRole('region', { name: 'AI 问答' })
  await assistant.getByRole('textbox', { name: '你的问题' }).fill('这篇文章讲了什么？')
  await assistant.getByRole('button', { name: '提问', exact: true }).click()
  await expect(assistant.getByRole('alert')).toContainText('OCR')
  expect(requests).toBe(0)
})

test('桌面可收起文献目录并释放阅读空间，窄屏仍可单独打开目录', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('complementary', { name: '文献目录' })
  const reader = page.getByRole('main', { name: 'PDF 阅读区' })
  const close = page.getByRole('button', { name: '收起文献目录' })
  const open = page.getByRole('button', { name: '展开文献目录' })
  await expect(library).toBeVisible()
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  const fullWidth = (await reader.boundingBox())!.width
  await close.click()
  await expect(library).toBeHidden()
  await expect(open).toHaveAttribute('aria-expanded', 'false')
  expect((await reader.boundingBox())!.width).toBeGreaterThan(fullWidth)
  await expect(page.getByRole('complementary', { name: '翻译与笔记' })).toBeVisible()

  await page.reload()
  await expect(library).toBeHidden()
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.getByRole('button', { name: '打开文献目录' }).click()
  await expect(library).toBeVisible()
  await page.getByRole('button', { name: '关闭文献目录' }).click()
  await expect(library).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 900 })
  await open.click()
  await expect(library).toBeVisible()
  await expect(close).toHaveAttribute('aria-expanded', 'true')
  await expect(library.getByRole('button', { name: /^Notes on Information Theory/ })).toHaveAttribute('aria-current', 'true')
})

test('两侧可拖动和键盘调整宽度，刷新后恢复并给 PDF 保留空间', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('complementary', { name: '文献目录' })
  const inspector = page.getByRole('complementary', { name: '翻译与笔记' })
  const reader = page.getByRole('main', { name: 'PDF 阅读区' })
  const left = page.getByRole('separator', { name: '调整文献区宽度' })
  const right = page.getByRole('separator', { name: '调整翻译区宽度' })
  const width = async (element: Locator) => (await element.boundingBox())!.width
  const drag = async (handle: Locator, delta: number, duringDrag: () => Promise<void>) => {
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + delta, y, { steps: 8 })
    await duringDrag()
    await page.mouse.up()
  }

  await expect(reader).toBeVisible()
  const originalLeft = await width(library)
  const originalRight = await width(inspector)
  await drag(left, 100, async () => {
    await expect.poll(() => width(library)).toBe(originalLeft + 100)
    expect(await width(inspector)).toBe(originalRight)
  })
  await drag(right, -84, async () => {
    await expect.poll(() => width(inspector)).toBe(originalRight + 84)
    expect(await width(library)).toBe(originalLeft + 100)
  })
  await drag(left, -40, async () => expect.poll(() => width(library)).toBe(originalLeft + 60))
  await drag(right, 30, async () => expect.poll(() => width(inspector)).toBe(originalRight + 54))
  await page.reload()
  await expect.poll(() => width(library)).toBe(originalLeft + 60)
  await expect.poll(() => width(inspector)).toBe(originalRight + 54)

  await right.press('ArrowLeft')
  await expect.poll(() => width(inspector)).toBe(originalRight + 70)
  await right.press('End')
  await expect.poll(() => width(reader)).toBe(430)
  expect(await width(library)).toBe(originalLeft + 60)
  await page.setViewportSize({ width: 1140, height: 900 })
  await expect.poll(() => width(reader)).toBe(430)
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  await right.press('Home')
  await expect.poll(() => width(inspector)).toBe(255)
  await page.getByRole('button', { name: '收起文献目录' }).click()
  await expect(left).toBeHidden()
  await page.getByRole('button', { name: '展开文献目录' }).click()
  await expect.poll(() => width(library)).toBe(originalLeft + 60)
})

test('滚轮跨页连续滚动，Ctrl 加滚轮在指针处缩放', async ({ page }) => {
  await page.goto('/')
  const scroll = page.getByRole('region', { name: '可滚动阅读页' })
  const first = page.locator(firstPage)
  const second = page.locator('[data-page-number="2"]')
  const pageInput = page.getByRole('textbox', { name: '页码' })
  await expect(first.locator('[data-rendered="true"]')).toHaveCount(1)
  await expect(second.locator('[data-rendered="true"]')).toHaveCount(1)
  const bounds = (await scroll.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.wheel(0, 530)
  await expect(first.locator('.pdf-sheet')).toBeInViewport({ ratio: .15 })
  await expect(second.locator('.pdf-sheet')).toBeInViewport({ ratio: .15 })
  await page.mouse.wheel(0, 475)
  await expect(pageInput).toHaveValue('2')
  await expect(page.getByLabel('缩放比例')).toHaveText('100%')
  const pointerY = bounds.y + 165
  const offset = () => second.evaluate((slot, y) => {
    const box = slot.getBoundingClientRect()
    return (y - box.top) / box.height
  }, pointerY)
  const before = await offset()
  await page.mouse.move(bounds.x + bounds.width / 2, pointerY)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -120)
  await page.keyboard.up('Control')
  await expect(page.getByLabel('缩放比例')).toHaveText('124%')
  await expect.poll(offset).toBeCloseTo(before, 1)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(pageInput).toHaveValue('3')
  await expect(page.locator('[data-page-number="3"] .pdf-sheet')).toBeInViewport({ ratio: .5 })
})

test('右键拖动上下左右平移，移出阅读区仍可松开，长按菜单可转入拖动', async ({ page }) => {
  await page.goto('/')
  const viewport = page.getByRole('region', { name: '可滚动阅读页' })
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(page.getByLabel('缩放比例')).toHaveText('160%')
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(150)

  const offsets = () => viewport.evaluate((element) => ({ left: element.scrollLeft, top: element.scrollTop }))
  const start = await offsets()
  const bounds = (await viewport.boundingBox())!
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + 310
  const menu = page.getByRole('menu', { name: '页面操作' })
  await viewport.evaluate((element) => element.addEventListener('pointerdown', (event) => {
    (element as HTMLElement).dataset.testPanPointer = String((event as PointerEvent).pointerId)
  }, { once: true }))
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x - 100, y - 124, { steps: 8 })
  await expect(viewport).toHaveClass(/is-panning/)
  await expect.poll(offsets).toEqual({ left: start.left + 100, top: start.top + 124 })
  await expect(menu).toBeHidden()
  await viewport.evaluate((element) => {
    const pointer = Number((element as HTMLElement).dataset.testPanPointer)
    if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer)
  })
  await page.mouse.move(bounds.x - 15, y - 210, { steps: 8 })
  await expect.poll(async () => (await offsets()).top).toBe(start.top + 210)
  await page.mouse.up({ button: 'right' })
  await expect(viewport).not.toHaveClass(/is-panning/)
  await expect(menu).toBeHidden()
  const released = await offsets()
  await page.mouse.move(x, y)
  expect(await offsets()).toEqual(released)

  await page.mouse.down({ button: 'right' })
  await expect(menu).toBeVisible()
  await page.mouse.move(x + 60, y + 74, { steps: 8 })
  await expect(menu).toBeHidden()
  await expect.poll(offsets).toEqual({ left: released.left - 60, top: released.top - 74 })
  await page.mouse.up({ button: 'right' })
  await expect(menu).toBeHidden()
  await expect(viewport).not.toHaveClass(/is-panning/)
})

test('多页混排 PDF 可跳转到远处页面，画布只在视口附近渲染', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'mixed-pages.pdf', mimeType: 'application/pdf', buffer: mixedSizePdf(28),
  })
  await expect(page.getByRole('heading', { name: 'mixed-pages' })).toBeVisible()
  await expect(page.locator('.page-slot')).toHaveCount(28)
  const pageInput = page.getByRole('textbox', { name: '页码' })
  await pageInput.fill('20')
  await pageInput.press('Enter')
  const target = page.locator('[data-page-number="20"] .pdf-sheet')
  await expect(target).toHaveAttribute('data-rendered', 'true')
  await expect(target).toBeInViewport({ ratio: .8 })
  await expect(pageInput).toHaveValue('20')
  const viewport = page.getByRole('region', { name: '可滚动阅读页' })
  await expect.poll(() => viewport.locator('canvas.pdf-source').count()).toBeLessThan(8)
  await page.reload()
  await expect(target).toBeInViewport({ ratio: .8 })
  await expect(pageInput).toHaveValue('20')
})

test('右键支持标注，长划词笔记可在缩略和全文之间切换', async ({ page }) => {
  await page.goto('/')
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  const menu = page.getByRole('menu', { name: '页面操作' })
  await sheet.click({ button: 'right', position: { x: 22, y: 24 } })
  await expect(menu.getByRole('menuitem', { name: '高亮' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()

  await selectPdfText(page, 'mutual information')
  await expect(page.getByRole('button', { name: '高亮', exact: true })).toBeEnabled()
  const coords = async () => {
    const rect = await selectedPdfTextBox(page)
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }
  let point = await coords()
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await menu.getByRole('menuitem', { name: '高亮' }).click()
  await expect(sheet.locator('.mark-highlight')).toHaveCount(1)

  await selectPdfText(page, 'The mutual information between', 'uncertainty about the other.')
  await expect(page.locator('.excerpt-card')).toHaveText(/^The mutual information between.*uncertainty about the other\.$/)
  point = await coords()
  await page.mouse.move(point.x, point.y)
  await page.mouse.down({ button: 'right' })
  await expect(menu).toBeVisible()
  await page.mouse.up({ button: 'right' })
  await menu.getByRole('menuitem', { name: '写页边笔记' }).click()
  const noteText = Array.from({ length: 18 }, (_, index) => `第 ${index + 1} 行笔记，记录这段原文里的关键推理。`).join('\n')
  await page.getByRole('textbox', { name: '笔记内容' }).fill(noteText)
  await page.getByRole('button', { name: '保存笔记' }).click()
  const note = page.getByRole('article', { name: '笔记内容' })
  const body = note.locator('.margin-note-preview-body')
  const expand = note.getByRole('button', { name: '展开全文', exact: true })
  const compact = note.getByRole('button', { name: '缩略显示', exact: true })
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect(await body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
  await expand.scrollIntoViewIfNeeded()
  const original = await marginNoteGeometry(note)
  await expand.click()
  await expect(compact).toHaveAttribute('aria-expanded', 'true')
  const expanded = await marginNoteGeometry(note)
  expect(expanded.width).toBeCloseTo(expanded.paperWidth)
  expect(expanded.height).toBeCloseTo(expanded.paperHeight)
  expect(expanded.position).toEqual(original.position)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(note).toContainText('第 18 行笔记')
  expect(await body.evaluate((element) => element.scrollHeight === element.clientHeight && element.clientHeight > 188)).toBe(true)
  if (process.env.PAPERLENS_SCREENSHOTS === '1') await page.screenshot({ path: '.local/paperlens-expanded-note.png' })
  await page.reload()
  await expect(compact).toHaveAttribute('aria-expanded', 'true')
  await compact.click()
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  await note.getByRole('button', { name: '编辑划线笔记', exact: true }).click()
  const edit = note.getByRole('textbox', { name: '划线笔记内容' })
  await expect(edit).toBeFocused()
  await expect(edit).toHaveValue(noteText)
  await edit.fill('改过的划线笔记')
  await note.getByRole('button', { name: '保存划线笔记', exact: true }).click()
  await expect(note).toContainText('改过的划线笔记')
  await expect(sheet.locator('.mark-comment').first()).toBeVisible()
  await page.reload()
  await expect(note).toContainText('改过的划线笔记')
  const remove = note.getByRole('button', { name: '删除划线笔记', exact: true })
  await remove.click()
  await note.getByRole('button', { name: '取消', exact: true }).click()
  await expect(note).toContainText('改过的划线笔记')
  await remove.click()
  await note.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(note).toHaveCount(0)
  await expect(sheet.locator('.mark-comment')).toHaveCount(0)
  await expect(sheet.locator('.mark-highlight')).toHaveCount(1)
  await page.reload()
  await expect(sheet.locator('.mark-highlight')).toHaveCount(1)
  await expect(note).toHaveCount(0)
})

test('导入 PDF、分类、缩放、搜索及恢复阅读进度', async ({ page }) => {
  await page.goto('/')
  const files = page.locator('input[type=file]')
  await files.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') })
  await expect(page.getByRole('alert')).toContainText('broken.pdf')
  await files.setInputFiles(fixture)
  await expect(page.getByRole('heading', { name: 'reading-sample', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '新建文件夹', exact: true }).click()
  const folderDialog = page.getByRole('dialog', { name: '新建文件夹' })
  await folderDialog.getByLabel('文件夹名称').fill('实验')
  await folderDialog.getByRole('button', { name: '创建文件夹' }).click()
  await page.getByRole('button', { name: '文献设置' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('文献名称').fill('实验复现笔记')
  await dialog.getByLabel('文件夹').selectOption({ label: '实验' })
  await dialog.getByLabel('标签').fill('通信，阅读')
  await dialog.getByRole('button', { name: '保存更改' }).click()
  await expect(page.getByRole('heading', { name: '实验复现笔记' })).toBeVisible()
  await page.getByRole('button', { name: '通信', exact: true }).click()
  await expect(page.getByRole('button', { name: '通信', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /实验复现笔记.*3 页/ })).toBeVisible()

  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await page.getByRole('button', { name: '放大' }).click()
  await expect(page.getByLabel('缩放比例')).toHaveText('115%')
  await page.getByRole('button', { name: '全文搜索' }).click()
  const query = page.getByRole('textbox', { name: '搜索 PDF 全文' })
  await query.fill('channel capacity')
  await expect(page.getByText('1 处匹配', { exact: true })).toBeVisible()
  await query.press('Enter')
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  await expect(page.locator('.mark-search')).toBeVisible()
  await page.getByRole('button', { name: '关闭搜索' }).click()
  await page.locator('.reader-scroll').evaluate((scroller) => {
    scroller.scrollTop = scroller.querySelector<HTMLElement>('[data-page-number="3"]')!.offsetTop + 175
  })
  await expect.poll(() => page.evaluate(async () => {
    const request = indexedDB.open('paperlens')
    return new Promise<number>((resolve) => {
      request.onsuccess = () => {
        const db = request.result
        const items = db.transaction('papers').objectStore('papers').getAll()
        items.onsuccess = () => {
          resolve(items.result.find((paper) => paper.name === '实验复现笔记')?.pageOffset ?? 0)
          db.close()
        }
      }
    })
  })).toBeGreaterThan(.1)
  await page.reload()
  await expect(page.getByRole('heading', { name: '实验复现笔记' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  await expect(page.getByLabel('缩放比例')).toHaveText('115%')
  await expect(page.locator('.textLayer').getByText(/Channel capacity describes/)).toHaveCount(1)
  await expect.poll(() => page.locator('.reader-scroll').evaluate((scroller) =>
    scroller.scrollTop - scroller.querySelector<HTMLElement>('[data-page-number="3"]')!.offsetTop)).toBeGreaterThan(100)

  await page.getByRole('button', { name: '文献设置' }).click()
  await dialog.getByRole('button', { name: '删除文献', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByRole('heading', { name: 'Notes on Information Theory' })).toBeVisible()
})

test('文件夹支持嵌套、重命名、移动、导入和保留内容的删除', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('complementary', { name: '文献目录' })
  await expect(library.getByRole('button', { name: /^Notes on Information Theory/ })).toBeVisible()
  const create = async (name: string, parent: string) => {
    await library.getByRole('button', { name: '新建文件夹', exact: true }).click()
    const popup = page.getByRole('dialog', { name: '新建文件夹' })
    await expect(popup.getByLabel('上级文件夹').locator('option:checked')).toHaveText(parent)
    await popup.getByLabel('文件夹名称').fill(name)
    await popup.getByRole('button', { name: '创建文件夹' }).click()
    await expect(popup).toBeHidden()
  }
  await create('课程', '文献库（根目录）')
  await create('实验', '课程')
  const chooser = page.waitForEvent('filechooser')
  await library.getByRole('button', { name: '导入 PDF / PPT', exact: true }).click()
  await (await chooser).setFiles(fixture)
  await expect(library.getByRole('list', { name: '实验的内容' }).getByRole('button', { name: /^reading-sample/ })).toBeVisible()

  await library.getByRole('button', { name: '管理文献 reading-sample' }).click()
  const paperDetails = page.getByRole('dialog', { name: '文献信息' })
  await paperDetails.getByLabel('文献名称').fill('测量研究')
  await paperDetails.getByRole('button', { name: '保存更改' }).click()
  await expect(page.getByRole('heading', { name: '测量研究', exact: true })).toBeVisible()
  await library.getByRole('button', { name: '管理文件夹 实验', exact: true }).click()
  const folderDetails = page.getByRole('dialog', { name: '文件夹设置' })
  await expect(folderDetails.getByLabel('上级文件夹').locator('option', { hasText: '课程 / 实验' })).toHaveCount(0)
  await folderDetails.getByLabel('文件夹名称').fill('实验记录')
  await folderDetails.getByRole('button', { name: '保存更改' }).click()
  await expect(page.locator('.breadcrumb-root')).toHaveText('课程 / 实验记录')

  await library.getByRole('button', { name: '文献库', exact: true }).click()
  await library.getByRole('button', { name: '新建文件夹', exact: true }).click()
  const duplicate = page.getByRole('dialog', { name: '新建文件夹' })
  await duplicate.getByLabel('文件夹名称').fill('课程')
  await duplicate.getByRole('button', { name: '创建文件夹' }).click()
  await expect(duplicate.getByRole('alert')).toHaveText('该位置已有同名文件夹。')
  await duplicate.getByRole('button', { name: '取消', exact: true }).click()
  await create('归档', '文献库（根目录）')
  await library.getByRole('button', { name: '管理文献 测量研究' }).click()
  await paperDetails.getByLabel('文件夹').selectOption({ label: '归档' })
  await paperDetails.getByRole('button', { name: '保存更改' }).click()
  await library.getByRole('button', { name: '管理文件夹 实验记录', exact: true }).click()
  await folderDetails.getByLabel('上级文件夹').selectOption({ label: '归档' })
  await folderDetails.getByRole('button', { name: '保存更改' }).click()
  const archive = library.getByRole('list', { name: '归档的内容' })
  await expect(archive.getByRole('button', { name: /^测量研究/ })).toBeVisible()
  await expect(archive.getByRole('button', { name: /^实验记录/ })).toBeVisible()
  await page.reload()
  await expect(archive.getByRole('button', { name: /^实验记录/ })).toBeVisible()
  await library.getByRole('button', { name: '管理文件夹 归档', exact: true }).click()
  await folderDetails.getByRole('button', { name: '删除文件夹', exact: true }).click()
  await expect(folderDetails).toContainText('里面的文献和子文件夹会移到「文献库」')
  await folderDetails.getByRole('button', { name: '确认删除' }).click()
  await expect(archive).toHaveCount(0)
  await expect(library.getByRole('button', { name: /^实验记录/ })).toBeVisible()
  await expect(library.getByRole('button', { name: /^测量研究/ })).toBeVisible()
  await page.reload()
  await expect(page.locator('.breadcrumb-root')).toHaveText('文献库')
  await expect(page.locator('.pdf-sheet[data-rendered="true"]').first()).toBeVisible()
})

test('左键拖动在文件夹内排序、移入折叠文件夹和移回根目录', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('complementary', { name: '文献目录' })
  const rootButton = library.getByRole('button', { name: '文献库', exact: true })
  const tree = library.getByRole('list', { name: '文件夹与文献' })
  await expect(library.getByRole('button', { name: /^Notes on Information Theory/ })).toBeVisible()
  const buffer = mixedSizePdf(1)
  await page.getByLabel('选择文献文件').setInputFiles(['甲论文', '乙论文', '丙论文'].map((name) => ({
    name: `${name}.pdf`, mimeType: 'application/pdf', buffer,
  })))
  const titles = tree.locator(':scope > .library-row .paper-item-copy strong')
  await expect(titles).toHaveCount(3)
  const initial = await titles.allTextContents()
  const [first, second, third] = initial
  const row = (name: string) => library.getByRole('button', { name: new RegExp(`^${name}`) })
  await row(third).dragTo(row(first), { targetPosition: { x: 20, y: 5 } })
  await expect(titles).toHaveText([third, first, second])
  await row(third).dragTo(row(second), { targetPosition: { x: 20, y: 42 } })
  await expect(titles).toHaveText([first, second, third])

  await library.getByRole('button', { name: '新建文件夹', exact: true }).click()
  const popup = page.getByRole('dialog', { name: '新建文件夹' })
  await popup.getByLabel('文件夹名称').fill('拖动归档')
  await popup.getByRole('button', { name: '创建文件夹' }).click()
  const folder = row('拖动归档')
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await row(first).dragTo(folder)
  const archive = library.getByRole('list', { name: '拖动归档的内容' })
  const archivedTitles = archive.locator('.paper-item-copy strong')
  await expect(archivedTitles).toHaveText([first])
  await row(second).dragTo(row(first), { targetPosition: { x: 20, y: 5 } })
  await row(third).dragTo(folder)
  await expect(archivedTitles).toHaveText([second, first, third])
  await row(third).dragTo(rootButton)
  await expect(archivedTitles).toHaveText([second, first])
  await expect(titles).toHaveText([third])
  await row(first).click()
  await expect(archivedTitles).toHaveText([second, first])
  await page.reload()
  await expect(archivedTitles).toHaveText([second, first])
  await expect(titles).toHaveText([third])
})

test('整个工作台切换外观，刷新后保留主题与原始 PDF 色彩', async ({ page }) => {
  await page.goto('/')
  const toggle = page.getByRole('button', { name: '深色模式', exact: true })
  const header = page.locator('.workspace-header')
  const toolbar = page.locator('.reader-toolbar')
  const scroller = page.getByRole('region', { name: '可滚动阅读页' })
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  const canvas = page.locator(`${firstPage} .pdf-source`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  await expect(header).toHaveCSS('backdrop-filter', /blur\(/)
  await expect(header).toHaveCSS('height', '44px')
  await expect(toolbar).toHaveCSS('height', '38px')
  expect(await toolbar.evaluate((element) => getComputedStyle(element, '::before').backdropFilter)).toMatch(/blur\(/)
  const headerTop = (await header.boundingBox())!.y
  const toolbarBottom = await toolbar.evaluate((element) => element.getBoundingClientRect().bottom)
  const initialTop = (await sheet.boundingBox())!.y
  expect((await scroller.boundingBox())!.y).toBe(headerTop)
  expect(initialTop).toBeGreaterThan(toolbarBottom)
  await scroller.evaluate((element) => { element.scrollTop = 180 })
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeLessThan(headerTop)
  await scroller.evaluate((element) => { element.scrollTop = 0 })
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBe(initialTop)
  const readImage = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  const original = await readImage()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.workspace-header')).toHaveCSS('background-color', /^rgba\(255, 255, 255, 0\./)
  await expect(page.locator('.library')).toHaveCSS('backdrop-filter', /blur\(14px\)/)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  for (const selector of ['html', '.app-shell', '.reader-scroll']) {
    await expect(page.locator(selector)).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  }
  await expect(scroller).toHaveCSS('background-image', 'none')
  for (const selector of ['.workspace-header', '.library', '.inspector']) {
    await expect(page.locator(selector)).toHaveCSS('background-color', /^rgba\(0, 0, 0, 0\./)
    await expect(page.locator(selector)).toHaveCSS('backdrop-filter', /blur\(16px\)/)
  }
  const darkToolbar = await toolbar.evaluate((element) => {
    const style = getComputedStyle(element, '::before')
    return { fill: style.backgroundColor, filter: style.backdropFilter }
  })
  expect(darkToolbar.fill).toMatch(/^rgba\(0, 0, 0, 0\./)
  expect(darkToolbar.filter).toContain('blur(16px)')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#000000')
  const pageNumber = page.getByRole('textbox', { name: '页码' })
  await expect(pageNumber).toHaveCSS('background-color', 'rgb(16, 16, 16)')
  await expect(pageNumber).toHaveCSS('color', 'rgb(240, 240, 240)')
  expect(await readImage()).toBe(original)
  await page.getByRole('button', { name: '新建文件夹', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新建文件夹' })
  await expect(dialog).toHaveCSS('background-color', /^rgba\(18, 18, 18, 0\./)
  await expect(dialog).toHaveCSS('backdrop-filter', /blur\(16px\)/)
  await expect(dialog.getByLabel('文件夹名称')).toHaveCSS('color', 'rgb(240, 240, 240)')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('旧版分类迁移为真实文件夹，PDF、页码和笔记保留', async ({ page }) => {
  await page.route('**/legacy-library-fixture', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Legacy library</title>' }))
  await page.goto('/legacy-library-fixture')
  await page.evaluate(async () => {
    const bytes = await (await fetch('/reading-sample.pdf')).arrayBuffer()
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('paperlens', 1)
      request.onerror = () => reject(request.error)
      request.onupgradeneeded = () => {
        const db = request.result
        const papers = db.createObjectStore('papers', { keyPath: 'id' })
        const files = db.createObjectStore('files', { keyPath: 'id' })
        const notes = db.createObjectStore('notes', { keyPath: 'id' })
        notes.createIndex('paperId', 'paperId')
        db.createObjectStore('terms', { keyPath: 'id' }).createIndex('paperId', 'paperId')
        const old = { id: 'legacy-paper', name: '升级前的论文', folder: '旧课程', tags: ['课堂'], page: 2, scale: 1.15,
          scroll: 0, pageCount: 3, addedAt: 1, openedAt: 2 }
        papers.add(old)
        papers.add({ ...old, id: 'legacy-second', name: '同分类的论文', openedAt: 1 })
        files.add({ id: old.id, bytes })
        files.add({ id: 'legacy-second', bytes })
        notes.add({ id: 'legacy-note', paperId: old.id, page: 2, kind: 'note', body: '升级前写的笔记', quote: '', rects: [], createdAt: 1 })
      }
      request.onsuccess = () => { request.result.close(); resolve() }
    })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '升级前的论文' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await expect(page.getByLabel('缩放比例')).toHaveText('115%')
  const group = page.getByRole('list', { name: '旧课程的内容' })
  await expect(group.getByRole('button', { name: /^升级前的论文/ })).toBeVisible()
  await expect(group.getByRole('button', { name: /^同分类的论文/ })).toBeVisible()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await expect(page.locator('.entry-card')).toContainText('升级前写的笔记')
})

test('直接选择 PPTX 和 PPT，转换后的幻灯片可搜索并在刷新后恢复', async ({ page }) => {
  const acceptedTypes = [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-powerpoint',
  ]
  const posted: string[] = []
  await page.route('**/api/presentation', async (route) => {
    posted.push(route.request().headers()['content-type'])
    await route.fulfill({ path: fixture, contentType: 'application/pdf' })
  })
  await page.goto('/')
  const input = page.getByLabel('选择文献文件')
  await expect(input).toHaveAttribute('accept', /\.pdf,\.ppt,\.pptx/)
  await input.setInputFiles([
    { name: '科研课件.PPTX', mimeType: 'application/octet-stream', buffer: Buffer.from('pptx fixture') },
    { name: '往年课件.ppt', mimeType: acceptedTypes[1], buffer: Buffer.from('ppt fixture') },
  ])
  await expect(page.getByRole('heading', { name: '往年课件', exact: true })).toBeVisible()
  expect(posted).toEqual(acceptedTypes)
  const modern = page.getByRole('button', { name: /科研课件.*PPTX.*3 页/ })
  await modern.click()
  await expect(page.getByRole('heading', { name: '科研课件', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '全文搜索' }).click()
  await page.getByRole('textbox', { name: '搜索 PDF 全文' }).fill('Channel capacity')
  await expect(page.getByText('1 处匹配', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: '搜索 PDF 全文' }).press('Enter')
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  await page.reload()
  await expect(modern).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('3')
  expect(posted).toHaveLength(2)
})

test('原生双击选词、多行选句、中文译文及语法解释', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  const word = await page.locator(`${firstPage} .textLayer`).evaluate((layer) => {
    const span = [...layer.querySelectorAll('span')].find((item) => item.textContent?.includes('Entropy summarizes') || item.textContent?.endsWith('Entropy'))
    if (!span?.firstChild) throw new Error('Entropy not in text layer')
    const start = span.textContent!.indexOf('Entropy')
    const range = document.createRange()
    range.setStart(span.firstChild, start)
    range.setEnd(span.firstChild, start + 7)
    const rect = range.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })
  await page.mouse.dblclick(word.x, word.y)
  await expect(page.locator('.excerpt-card')).toHaveText('Entropy')
  await expect(page.locator('.term-translation')).toHaveText('熵')
  await selectPdfText(page, 'The mutual information between', 'uncertainty about the other.', true)
  await expect(page.locator('.sentence-translation')).toContainText('两个变量之间的互信息')
  await expect(page.locator('.context-section')).toContainText('The mutual information between two variables')
  await page.getByRole('button', { name: '专业解释' }).click()
  await expect(page.getByRole('heading', { name: '语法结构' })).toBeVisible()
  await expect(page.locator('.grammar')).toContainText('how much')
})

test('翻译区长原文默认折叠，可展开收起并为新选区重置', async ({ page }) => {
  await page.goto('/')
  await selectPdfText(page, 'Information theory provides', 'much we can learn from observing a signal.')
  const preview = page.locator('.excerpt-preview')
  const expand = page.getByRole('button', { name: '展开原文' })
  const collapse = page.getByRole('button', { name: '收起原文' })
  const isClipped = () => preview.evaluate((element) => element.scrollHeight > element.clientHeight + 1)
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect(await isClipped()).toBe(true)
  await expand.click()
  await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  expect(await isClipped()).toBe(false)
  await collapse.click()
  await expect(expand).toBeVisible()
  expect(await isClipped()).toBe(true)

  await expand.click()
  await selectPdfText(page, 'An observation is informative', 'uncertainty about the other.')
  await expect(page.locator('.excerpt-card')).toContainText('An observation is informative')
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect(await isClipped()).toBe(true)

  await selectPdfText(page, 'Entropy')
  await expect(page.locator('.excerpt-card')).toHaveText('Entropy')
  await expect(expand.or(collapse)).toHaveCount(0)
  expect(await isClipped()).toBe(false)
})

test('从行首空白起拖及反向跨行拖选，精确落在原文字边界', async ({ page }) => {
  await page.goto('/')
  const layer = page.locator(`${firstPage} .textLayer`)
  const firstLine = 'Information theory provides a mathematical language for uncertainty and communication.'
  const lastLine = 'much we can learn from observing a signal.'
  const first = (await layer.getByText(firstLine, { exact: true }).boundingBox())!
  const last = (await layer.getByText(lastLine, { exact: true }).boundingBox())!
  const firstY = first.y + first.height / 2
  await page.mouse.move(first.x - 12, firstY)
  await page.mouse.down()
  await page.mouse.move(first.x + first.width + 14, first.y + first.height + 1, { steps: 14 })
  await page.mouse.up()
  await expect(page.locator('.excerpt-card')).toHaveText(firstLine)

  await page.mouse.move(last.x + last.width + 12, last.y + last.height / 2)
  await page.mouse.down()
  await page.mouse.move(first.x - 12, firstY, { steps: 12 })
  await page.mouse.up()
  await expect(page.locator('.excerpt-card')).toHaveText(
    `${firstLine} This note introduces entropy and mutual information, two quantities that describe how ${lastLine}`,
  )

  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(page.getByLabel('缩放比例')).toHaveText('115%')
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await selectPdfText(page, 'a mathematical language', 'a mathematical language', true)
  await expect(page.locator('.excerpt-card')).toHaveText('a mathematical language')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('a mathematical language')
})

test('取消鼠标选区后清除临时底色，译文与手动保存的高亮仍可使用', async ({ page }) => {
  await page.goto('/')
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  await selectPdfText(page, 'mutual information', 'mutual information', true)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('mutual information')
  const highlight = page.getByRole('button', { name: '高亮', exact: true })
  await expect(highlight).toBeEnabled()

  await sheet.click({ position: { x: 16, y: 18 } })
  await expect.poll(() => page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true)
  await expect(sheet.locator('.mark-selection')).toHaveCount(0)
  await expect(sheet.locator('.mark-highlight')).toHaveCount(0)
  await expect(page.locator('.term-translation')).toHaveText('互信息')

  await highlight.click()
  await expect(sheet.locator('.mark-highlight')).toHaveCount(1)
  await expect(sheet.locator('.mark-selection')).toHaveCount(0)
})

test('透明文本框可在保存后直接拖动，排版和位置能恢复，鼠标可以穿透选字', async ({ page }) => {
  await page.goto('/')
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  const tool = page.getByRole('button', { name: '文本框', exact: true })
  const layer = sheet.locator('.page-textbox-layer')
  const textbox = layer.locator('.page-textbox')
  const dialog = page.getByRole('dialog')
  const body = dialog.getByRole('textbox', { name: '文本框内容' })

  await selectPdfText(page, 'mutual information')
  const source = await selectedPdfTextBox(page)
  await tool.click()
  await expect(tool).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.click(source.x - 4, source.y)
  await expect(dialog).toHaveAccessibleName('插入文本框')
  await body.fill('重点：复习互信息。')
  await dialog.getByRole('button', { name: '保存文本框' }).click()
  await expect(textbox).toHaveText('重点：复习互信息。')
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  await expect(layer).toHaveCSS('pointer-events', 'none')
  await expect(textbox).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(textbox).toHaveCSS('box-shadow', 'none')
  const handle = textbox.getByRole('button', { name: '拖动文本框' })
  await expect(handle).toBeVisible()
  const box = (await textbox.boundingBox())!
  expect(source.x + 1).toBeGreaterThan(box.x)
  expect(source.x + source.width - 1).toBeLessThan(box.x + box.width)
  expect(source.y + source.height / 2).toBeGreaterThan(box.y)
  expect(source.y + source.height / 2).toBeLessThan(box.y + box.height)

  await selectPdfText(page, 'mutual information', 'mutual information', true)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('mutual information')
  await expect(page.locator('.term-translation')).toHaveText('互信息')
  await expect(handle).toHaveCount(0)

  const glyph = await textbox.locator('p').first().evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const rect = range.getClientRects()[0]
    return { x: rect.left + 5, y: rect.top + rect.height / 2 }
  })
  await page.mouse.dblclick(glyph.x, glyph.y)
  await expect(dialog).toHaveAccessibleName('编辑文本框')
  await body.fill('复习提纲')
  await body.press('ControlOrMeta+a')
  await dialog.getByRole('button', { name: '加粗', exact: true }).click()
  await dialog.getByRole('combobox', { name: '字号' }).selectOption('large')
  await dialog.getByRole('combobox', { name: '对齐方式' }).selectOption('center')
  await body.press('ControlOrMeta+End')
  await body.press('Enter')
  await page.keyboard.insertText('解释互信息的含义。')
  await dialog.getByRole('button', { name: '保存文本框' }).click()
  await expect(textbox).toContainText('解释互信息的含义。')
  await expect(textbox.locator('p').first()).toHaveAttribute('data-text-size', 'large')
  await expect(textbox.locator('p').first()).toHaveCSS('text-align', 'center')
  await expect(textbox.locator('strong').first()).toHaveText('复习提纲')

  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  const grip = (await handle.boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 - 65, grip.y + grip.height / 2 + 70, { steps: 8 })
  await page.mouse.up()
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  const moved = (await textbox.boundingBox())!
  expect(moved.x).toBeCloseTo(box.x - 65, 0)
  expect(moved.y).toBeCloseTo(box.y + 70, 0)
  await expect(handle).toBeVisible()

  await tool.click()
  const content = (await textbox.locator('.page-textbox-content').boundingBox())!
  await page.mouse.move(content.x + content.width / 2, content.y + content.height / 2)
  await page.mouse.down()
  await page.mouse.move(content.x + content.width / 2 + 30, content.y + content.height / 2 + 35, { steps: 8 })
  await page.mouse.up()
  await expect(tool).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await textbox.boundingBox())!.y).toBeCloseTo(moved.y + 35, 0)
  await page.keyboard.press('Escape')
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  await expect(textbox).toHaveCSS('pointer-events', 'none')
  await expect.poll(async () => (await textbox.boundingBox())!.y).toBeCloseTo(moved.y + 35, 0)

  const savedPosition = await textbox.evaluate((element) => ({ left: element.style.left, top: element.style.top }))
  await page.reload()
  await expect(textbox).toContainText('解释互信息的含义。')
  await expect.poll(() => textbox.evaluate((element) => ({ left: element.style.left, top: element.style.top }))).toEqual(savedPosition)
  await expect(textbox.locator('strong').first()).toHaveText('复习提纲')
  await expect(textbox.locator('p').first()).toHaveCSS('text-align', 'center')
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(textbox).toHaveCSS('pointer-events', 'none')
  expect(await textbox.evaluate((element) => element.style.left)).toBe(savedPosition.left)
  expect(await textbox.evaluate((element) => Number.parseFloat(element.style.top))).toBeGreaterThan(Number.parseFloat(savedPosition.top))
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.getByRole('button', { name: '文本框 · 第 1 页' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('1')
  await expect(textbox).toHaveClass(/page-textbox-focused/)

  await tool.click()
  await textbox.getByRole('button', { name: '编辑文本框' }).click()
  await dialog.getByRole('button', { name: '删除文本框' }).click()
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(textbox).toHaveCount(0)
  await page.reload()
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  await expect(textbox).toHaveCount(0)
})

test('文本框可以移到页纸外并恢复，图形可绘制和删除', async ({ page }) => {
  await page.goto('/')
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  const textTool = page.getByRole('button', { name: '文本框', exact: true })
  await textTool.click()
  await sheet.locator('.page-textbox-layer').click({ position: { x: 65, y: 100 } })
  const dialog = page.getByRole('dialog', { name: '插入文本框' })
  await dialog.getByRole('textbox', { name: '文本框内容' }).fill('移到页外')
  await dialog.getByRole('button', { name: '保存文本框' }).click()
  const box = sheet.locator('.page-textbox')
  await expect(box).toContainText('移到页外')
  await textTool.click()
  const start = (await box.boundingBox())!
  const pageBounds = (await sheet.boundingBox())!
  await page.mouse.move(start.x + 12, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(pageBounds.x - 20, start.y + 28, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.press('Escape')
  await expect.poll(() => box.evaluate((element) => parseFloat(element.style.left))).toBeLessThan(0)
  await page.reload()
  await expect(box).toContainText('移到页外')
  expect(await box.evaluate((element) => parseFloat(element.style.left))).toBeLessThan(0)

  const tools = page.getByRole('button', { name: '绘制图形', exact: true })
  for (const [kind, label, offset] of [['arrow', '箭头', 0], ['rectangle', '矩形', 90], ['ellipse', '椭圆', 180]] as const) {
    await tools.click()
    await page.getByRole('group', { name: '图形工具' }).getByRole('button', { name: label, exact: true }).click()
    const bounds = (await sheet.locator('.page-drawings[data-active="true"]').boundingBox())!
    await page.mouse.move(bounds.x + 100 + offset, bounds.y + 130)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 170 + offset, bounds.y + 180, { steps: 6 })
    await page.mouse.up()
    await expect(sheet.locator(`[data-drawing="${kind}"]`)).toHaveCount(1)
    await page.keyboard.press('Escape')
  }
  await page.reload()
  await expect(sheet.locator('[data-drawing]')).toHaveCount(3)
  const arrow = (await sheet.locator('[data-drawing="arrow"] line').boundingBox())!
  await page.mouse.click(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2, { button: 'right' })
  await page.getByRole('menu', { name: '页面操作' }).getByRole('menuitem', { name: '删除图形' }).click()
  await expect(sheet.locator('[data-drawing="arrow"]')).toHaveCount(0)
  await expect(sheet.locator('[data-drawing]')).toHaveCount(2)
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.locator('.entry-card').filter({ hasText: '矩形' }).getByRole('button', { name: '删除图形' }).click()
  await expect(sheet.locator('[data-drawing]')).toHaveCount(1)
  await page.reload()
  await expect(sheet.locator('[data-drawing]')).toHaveCount(1)
  await expect(sheet.locator('[data-drawing="ellipse"]')).toHaveCount(1)
})

test('高亮、下划线、批注、笔记和词条能刷新恢复并定位', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  await selectPdfText(page, 'mutual information')
  await expect(page.getByRole('button', { name: '高亮', exact: true })).toBeEnabled()
  const pageBox = await page.locator(`${firstPage} .pdf-sheet`).boundingBox()
  const selection = await selectedPdfTextBox(page)
  await page.getByRole('button', { name: '高亮', exact: true }).click()
  await expect(page.locator('.mark-highlight')).toHaveCount(1)
  await page.getByRole('button', { name: '下划线', exact: true }).click()
  await expect(page.locator('.mark-underline')).toHaveCount(1)
  await page.getByRole('button', { name: '写页边笔记' }).click()
  await page.getByRole('textbox', { name: '笔记内容' }).fill('批注：互信息用于比较两个变量。')
  await page.getByRole('button', { name: '保存笔记' }).click()
  await expect(page.locator('.mark-comment')).toHaveCount(1)
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await page.getByRole('textbox', { name: '笔记内容' }).fill('个人笔记：复习条件熵。')
  await page.getByRole('button', { name: '保存笔记' }).click()
  await expect(page.getByText('个人笔记：复习条件熵。')).toBeVisible()
  await page.getByRole('button', { name: '翻译', exact: true }).click()
  await page.getByRole('button', { name: '加入词汇库' }).click()
  await expect(page.getByRole('button', { name: '已收录' })).toBeDisabled()
  await page.getByRole('button', { name: '下一页' }).click()
  await page.reload()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await expect(page.getByText('个人笔记：复习条件熵。')).toBeVisible()
  await page.getByRole('button', { name: '批注 · 第 1 页' }).click()
  await expect(page.locator('.mark-comment.mark-focused')).toBeVisible()
  await page.getByRole('button', { name: '放大' }).click()
  await expect(page.getByLabel('缩放比例')).toHaveText('115%')
  const reloadedBox = await page.locator(`${firstPage} .pdf-sheet`).boundingBox()
  const restored = await page.locator('.mark-comment').boundingBox()
  expect((selection.x - pageBox!.x) / pageBox!.width).toBeCloseTo((restored!.x - reloadedBox!.x) / reloadedBox!.width, 3)
  expect((selection.y - pageBox!.y) / pageBox!.height).toBeCloseTo((restored!.y - reloadedBox!.y) / reloadedBox!.height, 3)
  await page.getByRole('button', { name: '词汇', exact: true }).click()
  await expect(page.getByRole('heading', { name: '个人词汇库 1' })).toBeVisible()
  await expect(page.locator('.term-chinese')).toHaveText('互信息')
  await expect(page.locator('.entry-card blockquote')).toContainText('two quantities that describe')
  await expect(page.getByRole('button', { name: 'Notes on Information Theory · 第 1 页' })).toBeVisible()
})

test('分享网页可在离线浏览器打开，并带有原文 PDF 和按页组织的笔记', async ({ page, browser }, testInfo) => {
  await page.goto('/')
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await page.getByRole('button', { name: '下一页' }).click()
  await page.getByRole('button', { name: '写本页笔记（第 2 页）' }).click()
  const note = '分享这段笔记 <script>window.unexpectedScript = true</script>'
  await page.getByRole('textbox', { name: '第 2 页笔记内容' }).fill(note)
  await page.getByRole('button', { name: '保存本页笔记' }).click()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await expect(page.locator('.entry-card')).toContainText(note)
  await page.getByRole('button', { name: '分享', exact: true }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出分享网页', exact: true }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.html$/)
  const path = testInfo.outputPath('shared-notes.html')
  await download.saveAs(path)

  const recipient = await browser.newContext({ offline: true })
  try {
    const viewer = await recipient.newPage()
    await viewer.goto(pathToFileURL(path).href)
    await expect(viewer.getByRole('heading', { name: 'Notes on Information Theory', exact: true })).toBeVisible()
    const notes = viewer.getByRole('region', { name: '第 2 页笔记' })
    await expect(notes.getByText(note, { exact: true })).toBeVisible()
    expect(await viewer.evaluate(() => (window as Window & { unexpectedScript?: boolean }).unexpectedScript)).toBeUndefined()

    const source = viewer.getByRole('link', { name: '下载原文 PDF' })
    await expect(source).toHaveAttribute('href', /^blob:/)
    const originalDownload = viewer.waitForEvent('download')
    await source.click()
    const file = await originalDownload
    expect(await readFile((await file.path())!)).toEqual(await readFile(fixture))
    if (await viewer.evaluate(() => navigator.pdfViewerEnabled)) {
      const frame = viewer.locator('#pdf-frame')
      const previous = await frame.getAttribute('src')
      await notes.getByRole('button', { name: '查看原文第 2 页' }).click()
      await expect(frame).toHaveAttribute('src', /#page=2$/)
      expect((await frame.getAttribute('src'))?.split('#')[0]).not.toBe(previous?.split('#')[0])
    }
  } finally {
    await recipient.close()
  }
})

test('从 Windows 导出的文献包可在独立的 iPad 浏览器查看笔记', async ({ page, baseURL }) => {
  await page.goto('/')
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await page.getByRole('button', { name: '写本页笔记（第 1 页）' }).click()
  const note = '复习提醒：互信息和联合熵的关系。'
  await page.getByRole('textbox', { name: '第 1 页笔记内容' }).fill(note)
  await page.getByRole('button', { name: '保存本页笔记' }).click()
  await page.getByRole('button', { name: '分享文献', exact: true }).click()
  const shareDialog = page.getByRole('dialog', { name: '分享文献' })
  const downloading = page.waitForEvent('download')
  await shareDialog.getByRole('button', { name: '导出文献包' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.paperlens$/)
  const path = await download.path()
  expect(path).toBeTruthy()

  const browser = await webkit.launch({ channel: undefined })
  try {
    const ipad = await browser.newPage({ ...devices['iPad (gen 7)'], baseURL })
    await ipad.goto('/')
    await expect(ipad.locator('.pdf-sheet').first()).toHaveAttribute('data-rendered', 'true')
    await ipad.getByRole('button', { name: '分享文献', exact: true }).tap()
    const ipadShareDialog = ipad.getByRole('dialog', { name: '分享文献' })
    await expect(ipadShareDialog.getByRole('button', { name: '导出文献包' })).toBeVisible()
    await ipadShareDialog.getByRole('button', { name: '关闭窗口', exact: true }).tap()
    const chooser = ipad.getByLabel('选择文献文件')
    await chooser.setInputFiles({ name: '损坏.paperlens', mimeType: 'application/octet-stream', buffer: Buffer.from('incorrect data') })
    await expect(ipad.getByRole('alert')).toContainText('文献包格式无效')
    await ipad.getByRole('button', { name: '打开文献目录' }).tap()
    const picking = ipad.waitForEvent('filechooser')
    await ipad.getByRole('button', { name: '导入文献包', exact: true }).tap()
    const picker = await picking
    await expect(chooser).not.toHaveAttribute('accept')
    await picker.setFiles({
      name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: await readFile(path!),
    })
    await expect(ipad.getByRole('status').filter({ hasText: '已导入 1 份文献' })).toBeVisible()
    const openInspector = ipad.getByRole('button', { name: '打开精读助手' })
    await openInspector.tap()
    await expect(ipad.locator('.entry-card')).toContainText(note)
    await expect(ipad.getByRole('button', { name: '本页笔记 · 第 1 页' })).toBeVisible()
    await ipad.reload()
    await openInspector.tap()
    await ipad.getByRole('button', { name: '笔记', exact: true }).tap()
    await expect(ipad.locator('.entry-card')).toContainText(note)
  } finally {
    await browser.close()
  }
})

test('本页笔记按钮固定在右上角，打开时向下展开半页并直接编辑', async ({ page }) => {
  await page.goto('/')
  const firstSheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(firstSheet).toHaveAttribute('data-rendered', 'true')
  await firstSheet.click({ position: { x: 18, y: 22 } })
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')

  const marker = page.getByRole('button', { name: '写本页笔记（第 1 页）' })
  await marker.scrollIntoViewIfNeeded()
  const original = await marginNoteGeometry(marker)
  expect(original.position.x).toBeGreaterThan(original.position.paperX + original.paperWidth)
  expect(original.position.y).toBeCloseTo(original.position.paperY)
  await marker.click()
  const firstNote = page.getByRole('article', { name: '第 1 页笔记' })
  const firstDraft = firstNote.getByRole('textbox', { name: '第 1 页笔记内容' })
  await expect(firstDraft).toBeFocused()
  await expect(firstDraft).toBeInViewport()
  await expect(firstNote.getByRole('button', { name: '保存本页笔记' })).toBeDisabled()
  const opened = await marginNoteGeometry(firstNote)
  expect(opened.position.x).toBeGreaterThan(original.position.x)
  expect(opened.position.y).toBeCloseTo(original.position.y)
  expect(opened.height).toBeCloseTo(opened.paperHeight / 2, 0)
  expect(opened.position.left).toBe(original.position.left)
  expect(opened.position.top).toBe(original.position.top)
  expect(opened.position.paperX).toBe(original.position.paperX)
  expect(opened.position.paperY).toBe(original.position.paperY)
  await firstDraft.fill('第一页读完后，复习不确定性的定义。')
  await firstNote.getByRole('button', { name: '保存本页笔记' }).click()
  await expect(firstNote).toContainText('第一页读完后，复习不确定性的定义。')
  await expect(firstDraft).toHaveCount(0)

  await page.getByRole('button', { name: '隐藏本页笔记（第 1 页）' }).click()
  await expect(firstNote).toHaveCount(0)
  await page.reload()
  const show = page.getByRole('button', { name: '显示本页笔记（第 1 页）' })
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  await show.click()
  await expect(firstDraft).toBeFocused()
  await expect(firstDraft).toHaveText('第一页读完后，复习不确定性的定义。')
  await firstDraft.fill('第一页读完后，复习不确定性的定义。\n补充：结合掷硬币的例子。')
  await firstNote.getByRole('button', { name: '保存本页笔记' }).click()
  await expect(firstNote).toContainText('结合掷硬币的例子')
  await page.getByRole('button', { name: '隐藏本页笔记（第 1 页）' }).click()

  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('2')
  const secondSheet = page.locator('[data-page-number="2"] .pdf-sheet')
  await secondSheet.click({ button: 'right', position: { x: 18, y: 26 } })
  await page.getByRole('menuitem', { name: '写本页笔记' }).click()
  const secondNote = page.getByRole('article', { name: '第 2 页笔记' })
  await secondNote.getByRole('textbox', { name: '第 2 页笔记内容' }).fill('第二页的不同复习要点。')
  await secondNote.getByRole('button', { name: '保存本页笔记' }).click()
  await expect(secondNote).toContainText('第二页的不同复习要点。')
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const firstLink = page.getByRole('button', { name: '本页笔记 · 第 1 页' })
  await expect(firstLink).toHaveCount(1)
  await firstLink.click()
  await expect(page.getByRole('textbox', { name: '页码' })).toHaveValue('1')
  await expect(show).toBeInViewport()
  await show.click()
  await expect(firstNote).toContainText('结合掷硬币的例子')
})

test('本页笔记向下展开半页时保持阅读视角和排版草稿', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '本页笔记', exact: true }).click()
  const card = page.getByRole('article', { name: '第 1 页笔记' })
  const inline = card.getByRole('textbox', { name: '第 1 页笔记内容' })
  await expect(inline).toBeVisible()
  expect((await inline.boundingBox())!.height).toBeGreaterThan(220)
  await inline.fill('本页总结')
  await inline.press('ControlOrMeta+a')
  await card.getByRole('button', { name: '加粗' }).click()
  await card.getByRole('combobox', { name: '段落样式' }).selectOption('2')
  await expect(inline.locator('h2 strong')).toHaveText('本页总结')

  const enlarge = card.getByRole('button', { name: '放大笔记' })
  const shrink = card.getByRole('button', { name: '缩小笔记' })
  await enlarge.scrollIntoViewIfNeeded()
  const original = await marginNoteGeometry(card)
  await enlarge.click()
  await expect(shrink).toHaveAttribute('aria-expanded', 'true')
  await expect(inline).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const expanded = await marginNoteGeometry(card)
  expect(expanded.width).toBeCloseTo(expanded.paperWidth)
  expect(expanded.height).toBeCloseTo(expanded.paperHeight / 2, 0)
  expect(expanded.position).toEqual(original.position)
  await expect(inline.locator('h2 strong')).toHaveText('本页总结')
  await card.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(inline.locator('h2')).toHaveCount(0)
  await card.getByRole('button', { name: '重做', exact: true }).click()
  await expect(inline.locator('h2 strong')).toHaveText('本页总结')
  await inline.press('ControlOrMeta+End')
  await inline.press('Enter')
  await card.getByRole('button', { name: '项目符号列表' }).click()
  await page.keyboard.insertText('整理实验条件')
  await inline.press('Enter')
  await page.keyboard.insertText('记录待验证假设')
  await expect(inline.locator('li')).toHaveText(['整理实验条件', '记录待验证假设'])
  await shrink.click()
  await expect(enlarge).toHaveAttribute('aria-expanded', 'false')
  await expect(inline.locator('li')).toHaveText(['整理实验条件', '记录待验证假设'])
  await card.getByRole('button', { name: '保存本页笔记' }).click()
  await expect(card.locator('.rich-note-prose h4 strong')).toHaveText('本页总结')
  await expect(card.locator('.rich-note-prose li')).toHaveText(['整理实验条件', '记录待验证假设'])
  await page.reload()
  await expect(card.locator('.rich-note-prose li')).toHaveCount(2)

  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.locator('.entry-card').getByRole('button', { name: '编辑笔记' }).click()
  const inspector = page.getByRole('complementary', { name: '翻译与笔记' })
  await expect(inspector.getByRole('textbox', { name: '笔记内容' }).locator('h2 strong')).toHaveText('本页总结')
  await inspector.getByRole('button', { name: '保存笔记', exact: true }).click()
  await expect(card.locator('.rich-note-prose li')).toHaveCount(2)
})

test('纸面高亮支持八种配色并可直接换色和取消，下划线与高亮重叠时仍能看清', async ({ page }) => {
  await page.goto('/')
  await selectPdfText(page, 'mutual information')
  const tools = page.locator('.annotation-tools')
  const palette = tools.getByRole('group', { name: '高亮颜色' })
  await expect(palette.getByRole('button')).toHaveCount(8)
  await palette.getByRole('button', { name: '粉色高亮' }).click()
  await tools.getByRole('button', { name: '高亮', exact: true }).click()
  const highlight = page.locator(`${firstPage} .mark-highlight`)
  const underline = page.locator(`${firstPage} .mark-underline`)
  await expect(highlight).toHaveCSS('--highlight-ink', '#f58db7')
  await tools.getByRole('button', { name: '下划线', exact: true }).click()
  await expect(underline).toHaveCount(1)
  await expect(tools.getByRole('button', { name: '取消高亮' })).toBeEnabled()
  await tools.getByRole('button', { name: '取消高亮' }).click()
  await expect(highlight).toHaveCount(0)
  await expect(underline).toHaveCount(1)
  await tools.getByRole('button', { name: '高亮', exact: true }).click()
  await expect(highlight).toHaveCount(1)
  await palette.getByRole('button', { name: '紫色高亮' }).click()
  await expect(highlight).toHaveCSS('--highlight-ink', '#ba9df8')
  await page.reload()
  await expect(highlight).toHaveCSS('--highlight-ink', '#ba9df8')
  await expect(underline).toBeVisible()

  const stroke = (await underline.boundingBox())!
  const screenshot = await page.screenshot({ scale: 'css' })
  const visibleStrokeCoverage = await page.evaluate(async ({ screenshot, stroke }) => {
    const bytes = Uint8Array.from(atob(screenshot), (character) => character.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(Math.ceil(stroke.x), Math.floor(stroke.y + stroke.height - 4),
      Math.floor(stroke.width) - 1, 4)
    const teal = pixels.data.reduce((count, red, index, channels) =>
      index % 4 === 0 && red < 70 && channels[index + 1] >= 75 && channels[index + 1] <= 145 &&
      channels[index + 2] >= 60 && channels[index + 2] <= 140 ? count + 1 : count, 0)
    return teal / pixels.width
  }, { screenshot: screenshot.toString('base64'), stroke })
  expect(visibleStrokeCoverage).toBeGreaterThan(0.75)

  const menu = page.getByRole('menu', { name: '页面操作' })
  const rightClickMark = async () => {
    const box = (await underline.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  }
  await expect.poll(() => page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true)
  await rightClickMark()
  await menu.getByRole('menuitemradio', { name: '青色高亮' }).click()
  await expect(highlight).toHaveCSS('--highlight-ink', '#64d8ef')
  await expect(highlight).toHaveCount(1)
  await rightClickMark()
  await menu.getByRole('menuitem', { name: '取消高亮' }).click()
  await expect(highlight).toHaveCount(0)
  await rightClickMark()
  await menu.getByRole('menuitem', { name: '取消下划线' }).click()
  await expect(underline).toHaveCount(0)
  await page.reload()
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await expect(highlight.or(underline)).toHaveCount(0)
})

test('旧版重复高亮可在缩放后一次取消', async ({ page }) => {
  await page.goto('/')
  await selectPdfText(page, 'mutual information')
  await page.getByRole('button', { name: '高亮', exact: true }).click()
  const highlight = page.locator(`${firstPage} .mark-highlight`)
  await expect(highlight).toHaveCount(1)
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('paperlens')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('notes', 'readwrite')
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
      const notes = transaction.objectStore('notes')
      const read = notes.getAll()
      read.onsuccess = () => {
        const { id, start, end, color, ...legacy } = read.result[0]
        notes.delete(id)
        notes.add({ ...legacy, id: 'old-highlight-a' })
        notes.add({ ...legacy, id: 'old-highlight-b' })
      }
    }
  }))
  await page.reload()
  await expect(highlight).toHaveCount(2)
  await expect(highlight.first()).toHaveCSS('--highlight-ink', '#ffdc61')
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await selectPdfText(page, 'mutual information')
  await page.getByRole('button', { name: '取消高亮' }).click()
  await expect(highlight).toHaveCount(0)
  await page.reload()
  await expect(page.locator(`${firstPage} .pdf-sheet`)).toHaveAttribute('data-rendered', 'true')
  await expect(highlight).toHaveCount(0)
})

test('译文插入选区下方，后续原文仍可选中，刷新后可定位和删除', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.mark-selection')).toHaveCount(1)
  const nextLine = page.locator('.textLayer').getByText(/This note introduces entropy and mutual/)
  const before = await nextLine.boundingBox()
  await selectPdfText(page, 'Information theory provides', 'and communication.')
  await page.getByRole('button', { name: '将译文加入原文下方' }).click()
  const translation = page.getByRole('article', { name: '页内译文' })
  await expect(translation).toContainText('信息论为描述不确定性和通信提供了一套数学语言。')
  await expect(translation).toContainText('离线模拟')
  await expect(page.getByRole('button', { name: '译文已加入页面' })).toBeDisabled()
  const placement = await page.locator(`${firstPage} .pdf-sheet`).evaluate((sheet) => {
    const source = sheet.querySelector('.mark-translation')!.getBoundingClientRect()
    const translation = sheet.querySelector('.page-translation')!.getBoundingClientRect()
    const next = Array.from(sheet.querySelectorAll('.textLayer span'))
      .find((span) => span.textContent?.startsWith('This note introduces entropy'))!.getBoundingClientRect()
    return { sourceEnd: source.bottom, translateTop: translation.top, translateEnd: translation.bottom, nextStart: next.top }
  })
  expect(placement.sourceEnd).toBeLessThan(placement.translateTop)
  expect(placement.translateEnd).toBeLessThan(placement.nextStart)
  expect((await nextLine.boundingBox())!.y).toBeGreaterThan(before!.y)
  await expect(page.locator('.pdf-fragment')).toHaveCount(2)
  await selectPdfText(page, 'mutual information', 'mutual information', true)
  await expect(page.locator('.term-translation')).toHaveText('互信息')
  await page.getByRole('button', { name: '将译文加入原文下方' }).click()
  await expect(translation).toHaveCount(2)
  await expect(page.locator('.pdf-fragment')).toHaveCount(3)
  await selectPdfText(page, 'The mutual information between', 'uncertainty about the other.')
  await expect(page.locator('.excerpt-card')).toHaveText(/^The mutual information between.*uncertainty about the other\.$/)
  await page.getByRole('button', { name: '写页边笔记' }).click()
  await page.getByRole('textbox', { name: '笔记内容' }).fill('比较观测前后的不确定性。')
  await page.getByRole('button', { name: '保存笔记' }).click()
  const marginNote = page.getByRole('article', { name: '笔记内容' })
  await expect(marginNote).toContainText('比较观测前后的不确定性。')
  await expect.poll(() => page.locator(`${firstPage} .page-spread`).evaluate((spread) => {
    const quotedLine = Array.from(spread.querySelectorAll('.textLayer span'))
      .find((span) => span.textContent?.startsWith('The mutual information between'))!
    const card = spread.querySelector('.page-note-card')!
    return Math.abs(card.getBoundingClientRect().top - quotedLine.getBoundingClientRect().top)
  })).toBeLessThan(10)
  if (process.env.PAPERLENS_SCREENSHOTS === '1') {
    await page.setViewportSize({ width: 1600, height: 1040 })
    await page.screenshot({ path: '.local/paperlens-inline.png' })
  }

  await page.reload()
  await expect(translation).toHaveCount(2)
  await expect(marginNote).toContainText('比较观测前后的不确定性。')
  await expect(page.locator('.pdf-fragment')).toHaveCount(3)
  await page.getByRole('button', { name: '放大' }).click()
  await expect(translation).toHaveCount(2)
  await expect(page.locator('.pdf-fragment')).toHaveCount(3)
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const first = page.locator('.entry-card').filter({ hasText: '信息论为描述不确定性和通信提供了一套数学语言。' })
  await first.getByRole('button', { name: '页内译文 · 第 1 页' }).click()
  await expect(page.locator('.mark-translation.mark-focused')).toBeVisible()
  await first.getByRole('button', { name: '删除页内译文' }).click()
  await expect(translation).toHaveCount(1)
  await expect(translation).toContainText('互信息')
})

test('同一行的短译文对齐原词并共用一行，过宽的译文用箭头连接，可编辑和删除', async ({ page }) => {
  const longTranslation = '这条译文比对应的原文更长，需要在选区旁边显示，读者可以沿着箭头确认它对应的词语。'
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/interpret', (route) => {
    const text = route.request().postDataJSON().text
    const translation = text === 'Information theory' ? '信息论' : text === 'mathematical language' ? '数学语言' : longTranslation
    return route.fulfill({ json: { mode: 'ai', translation, detail: '' } })
  })
  await page.goto('/')
  const sheet = page.locator(`${firstPage} .pdf-sheet`)
  await expect(sheet).toHaveAttribute('data-rendered', 'true')
  const cards = sheet.getByRole('article', { name: '页内译文' })
  const first = cards.nth(0)
  const second = cards.filter({ hasText: '数学语言' })
  const insert = page.getByRole('button', { name: '将译文加入原文下方', exact: true })
  const arrow = sheet.locator('.translation-arrow')

  await selectPdfText(page, 'Information theory', 'Information theory', true)
  await expect(page.locator('.term-translation')).toHaveText('信息论')
  await insert.click()
  await expect(first).toHaveClass(/page-translation-compact/)
  await expect.poll(async () => {
    const word = (await sheet.locator('.mark-translation').boundingBox())!
    const card = (await first.boundingBox())!
    return card.x >= word.x && card.x + card.width <= word.x + word.width + 1 && card.y >= word.y + word.height
  }).toBe(true)

  await selectPdfText(page, 'mathematical language', 'mathematical language', true)
  await expect(page.locator('.term-translation')).toHaveText('数学语言')
  await insert.click()
  await expect(second).toHaveClass(/page-translation-compact/)
  await expect(sheet.locator('.pdf-fragment')).toHaveCount(2)
  const firstBox = (await first.boundingBox())!
  const secondBox = (await second.boundingBox())!
  expect(firstBox.y).toBeCloseTo(secondBox.y)
  expect(firstBox.x + firstBox.width).toBeLessThan(secondBox.x)
  await expect(arrow).toHaveCount(0)

  await selectPdfText(page, 'provides', 'provides', true)
  await expect(page.locator('.term-translation')).toHaveText(longTranslation)
  await insert.click()
  await expect(cards).toHaveCount(3)
  await expect(arrow).toHaveCount(1)
  const moved = cards.filter({ hasText: longTranslation })
  expect((await moved.boundingBox())!.width).toBeLessThan((await sheet.boundingBox())!.width * .6)
  await expect(sheet.locator('.pdf-fragment')).toHaveCount(2)

  // Older translations have the same stored page rectangles but no editor metadata.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('paperlens')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('notes', 'readwrite')
      const store = transaction.objectStore('notes')
      const lookup = store.getAll()
      lookup.onsuccess = () => {
        const note = lookup.result.find((entry) => entry.kind === 'translation' && entry.quote === 'Information theory')
        delete note.start
        delete note.end
        store.put(note)
      }
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  }))
  await page.reload()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const entry = page.locator('.entry-card').filter({ hasText: 'Information theory' })
  await entry.getByRole('button', { name: '编辑页内译文' }).click()
  const editor = page.getByRole('dialog', { name: '编辑页内译文' })
  const content = editor.getByRole('textbox', { name: '译文内容' })
  await expect(content).toHaveValue('信息论')
  await content.fill('信息理论')
  await editor.getByRole('button', { name: '保存译文' }).click()
  await expect(entry).toContainText('信息理论')
  await expect(first).toHaveText('信息理论')
  await page.reload()
  await expect(first).toHaveText('信息理论')
  await selectPdfText(page, 'Information theory', 'Information theory', true)
  await expect(page.getByRole('button', { name: '译文已加入页面' })).toBeDisabled()
  await first.getByRole('button', { name: '编辑页内译文' }).click()
  await editor.getByRole('button', { name: '删除页内译文' }).click()
  await editor.getByRole('button', { name: '确认删除' }).click()
  await expect(cards).toHaveCount(2)
  await page.reload()
  await expect(cards).toHaveCount(2)
  await expect(cards.filter({ hasText: '信息理论' })).toHaveCount(0)
})

test('紧密排版的多行原文中，译文仍紧接选中的那一行', async ({ page }) => {
  await page.route('**/api/status', (route) => route.fulfill({ json: { mode: 'ai', provider: 'deepseek' } }))
  await page.route('**/api/interpret', (route) => route.fulfill({ json: { mode: 'ai', translation: '第一行译文', detail: '' } }))
  const stream = 'BT /F1 20 Tf 25 250 Td (Selected terms) Tj 0 -14 Td (Following line) Tj 0 -14 Td (Third line) Tj ET'
  const bytes = pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 320] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ])
  await page.goto('/')
  await page.getByLabel('选择文献文件').setInputFiles({ name: '密集行距.pdf', mimeType: 'application/pdf', buffer: bytes })
  await expect(page.getByRole('heading', { name: '密集行距', exact: true })).toBeVisible()
  await selectPdfText(page, 'Selected terms')
  await page.getByRole('button', { name: '将译文加入原文下方' }).click()
  const next = page.locator('.textLayer').getByText('Following line', { exact: true })
  const translation = page.getByRole('article', { name: '页内译文' })
  await expect(translation).toContainText('第一行译文')
  await expect.poll(async () => {
    const [card, following] = await Promise.all([translation.boundingBox(), next.boundingBox()])
    return Boolean(card && following && card.y + card.height <= following.y)
  }).toBe(true)
})
