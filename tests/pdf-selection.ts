import type { Page } from '@playwright/test'

export function selectedPdfTextBox(page: Page) {
  return page.evaluate(() => {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) throw new Error('No PDF text selected')
    const box = Array.from(selection.getRangeAt(0).getClientRects()).find((rect) => rect.width > 1 && rect.height > 1)
    if (!box) throw new Error('No visible PDF selection rectangle')
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  })
}

export async function selectPdfText(page: Page, begin: string, end = begin, viaMouse = false, number = 1) {
  const canvasPage = page.locator(`[data-page-number="${number}"] .pdf-sheet[data-rendered="true"] .textLayer`)
  await canvasPage.locator('span').first().waitFor()
  const points = await canvasPage.evaluate((layer, { begin, end, viaMouse }) => {
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    let node = walker.nextNode()
    while (node) {
      nodes.push(node as Text)
      node = walker.nextNode()
    }
    const first = nodes.findIndex((item) => item.data.includes(begin))
    const last = nodes.findIndex((item, index) => index >= first && item.data.includes(end))
    if (first < 0 || last < 0) throw new Error(`Text boundary unavailable: ${begin} / ${end}`)
    const range = document.createRange()
    range.setStart(nodes[first], nodes[first].data.indexOf(begin))
    range.setEnd(nodes[last], nodes[last].data.indexOf(end) + end.length)
    if (viaMouse) {
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1)
      const start = rects[0]
      const finish = rects.at(-1)!
      return { startX: start.left + .5, startY: start.top + start.height / 2,
        endX: finish.right - .5, endY: finish.top + finish.height / 2 }
    }
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }, { begin, end, viaMouse })
  if (points) {
    await page.mouse.move(points.startX, points.startY)
    await page.mouse.down()
    await page.mouse.move(points.endX, points.endY, { steps: 18 })
    await page.mouse.up()
  }
}
