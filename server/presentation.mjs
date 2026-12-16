import { spawn } from 'node:child_process'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { access, mkdir, mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { documentLimitBytes, documentLimitMB, presentationTimeoutMs } from './document-limits.mjs'

const windows = process.platform === 'win32'
const uploadTooLarge = `PPT 文件超过 ${documentLimitMB} MB。`
const formats = {
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    extension: 'pptx', filter: 'Impress MS PowerPoint 2007 XML', signature: Buffer.from('504b0304', 'hex'),
  },
  'application/vnd.ms-powerpoint': {
    extension: 'ppt', filter: 'MS PowerPoint 97', signature: Buffer.from('d0cf11e0a1b11ae1', 'hex'),
  },
}

const profileSettings = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
    <prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop>
    <prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
  </item>
</oor:items>`

class ConversionError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function findConverter(configuredPath) {
  const binary = windows ? 'soffice.com' : 'soffice'
  const bundled = fileURLToPath(new URL('../.local/libreoffice/', import.meta.url))
  const roots = windows ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean) : []
  const candidates = configuredPath ? [resolve(configuredPath)] : [
    join(bundled, 'program', binary),
    join(bundled, 'LibreOffice', 'program', binary),
    ...roots.map((root) => join(root, 'LibreOffice', 'program', binary)),
    ...(process.platform === 'darwin' ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] : []),
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).map((root) => resolve(root, binary)),
  ]
  for (const path of candidates) {
    try {
      await access(path, constants.X_OK)
      if ((await stat(path)).isFile()) return path
    } catch {
      // Continue looking for an installed converter.
    }
  }
  throw new ConversionError(503, '运行 PaperLens 的电脑没有找到 LibreOffice，暂时无法导入 PPT。')
}

async function* limitedBody(request) {
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > documentLimitBytes) throw new ConversionError(413, uploadTooLarge)
    yield chunk
  }
}

async function checkSignature(path, signature) {
  const file = await open(path, 'r')
  try {
    const header = Buffer.alloc(signature.length)
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    return bytesRead === header.length && header.equals(signature)
  } finally {
    await file.close()
  }
}

function runConverter(command, args, directory, signal) {
  signal.throwIfAborted()
  return new Promise((resolveConversion, reject) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:DEEPSEEK|OPENAI|PAPERLENS)_/i.test(name)))
    const child = spawn(command, args, {
      cwd: directory, windowsHide: true, stdio: 'ignore',
      env: { ...env, TMPDIR: directory, TMP: directory, TEMP: directory },
    })
    const stop = () => {
      if (child.exitCode !== null || child.signalCode || !child.pid) return
      if (!windows) {
        child.kill('SIGKILL')
        return
      }
      const systemDirectory = process.env.SystemRoot ?? 'C:\\Windows'
      const killer = spawn(join(systemDirectory, 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)],
        { windowsHide: true, stdio: 'ignore' })
      killer.on('error', () => child.kill())
      killer.on('exit', (code) => { if (code !== 0) child.kill() })
    }
    signal.addEventListener('abort', stop, { once: true })
    child.once('error', (error) => {
      signal.removeEventListener('abort', stop)
      reject(error.code === 'ENOENT'
        ? new ConversionError(503, '无法启动 LibreOffice，请检查运行 PaperLens 的电脑。')
        : error)
    })
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      if (signal.aborted) reject(signal.reason)
      else if (code !== 0) reject(new ConversionError(422, '无法转换此演示文稿，请检查文件是否损坏或加密。'))
      else resolveConversion(undefined)
    })
  })
}

async function makePdf(command, source, directory, format, signal) {
  const profile = join(directory, 'profile')
  const preferences = join(profile, 'user', 'registrymodifications.xcu')
  await mkdir(dirname(preferences), { recursive: true })
  await writeFile(preferences, profileSettings)
  await runConverter(command, [
    `-env:UserInstallation=${pathToFileURL(profile).href}`, '--headless', '--nologo', '--norestore',
    `--infilter=${format.filter}`, '--convert-to', 'pdf:impress_pdf_Export', '--outdir', directory, source,
  ], directory, signal)
  const output = join(directory, 'slides.pdf')
  const info = await stat(output).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    throw new ConversionError(422, '无法转换此演示文稿，请检查文件是否损坏或加密。')
  })
  if (info.size > documentLimitBytes) throw new ConversionError(413, `转换后的 PDF 超过 ${documentLimitMB} MB。`)
  if (!(await checkSignature(output, Buffer.from('%PDF-')))) throw new ConversionError(422, '转换未生成可阅读的 PDF。')
  return { output, size: info.size }
}

export function createPresentationHandler(configuredPath) {
  let activeJob

  return async function convertPresentation(request, response) {
    const format = Object.hasOwn(formats, request.headers['content-type'] ?? '') ? formats[request.headers['content-type']] : undefined
    const reject = (status, error) => {
      request.resume()
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ error }))
    }
    if (!format) return reject(415, '请选择 .ppt 或 .pptx 文件。')
    if (Number(request.headers['content-length']) > documentLimitBytes) return reject(413, uploadTooLarge)
    if (activeJob) return reject(503, '另一份 PPT 正在转换，请稍后重试。')

    const client = new AbortController()
    activeJob = client
    const release = () => { if (activeJob === client) activeJob = undefined }
    const disconnect = () => { if (!response.writableEnded) client.abort() }
    response.once('close', disconnect)
    const deadline = AbortSignal.timeout(presentationTimeoutMs)
    const signal = AbortSignal.any([client.signal, deadline])
    const temporaryRoot = resolve(tmpdir())
    let directory
    try {
      const command = await findConverter(configuredPath)
      directory = await mkdtemp(join(temporaryRoot, 'paperlens-presentation-'))
      const source = join(directory, `slides.${format.extension}`)
      await pipeline(limitedBody(request), createWriteStream(source, { flags: 'wx', mode: 0o600 }), { signal })
      if (!(await checkSignature(source, format.signature))) throw new ConversionError(422, '文件内容与 PPT 格式不符。')
      const { output, size } = await makePdf(command, source, directory, format, signal)
      release()
      response.writeHead(200, {
        'Content-Type': 'application/pdf', 'Content-Length': size, 'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      })
      await pipeline(createReadStream(output), response, { signal })
    } catch (error) {
      release()
      if (client.signal.aborted || response.destroyed) return
      if (response.headersSent) response.destroy()
      else if (deadline.aborted) reject(504, 'PPT 转换超时，请尝试导入较小的演示文稿。')
      else if (error instanceof ConversionError) reject(error.status, error.message)
      else reject(500, '无法完成 PPT 转换，请重试。')
    } finally {
      response.off('close', disconnect)
      if (directory && dirname(resolve(directory)) === temporaryRoot) {
        await rm(directory, { recursive: true, force: true, maxRetries: windows ? 3 : 0 }).catch(() => {})
      }
    }
  }
}
