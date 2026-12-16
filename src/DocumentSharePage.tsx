import { renderToStaticMarkup } from 'react-dom/server'
import { noteTitle } from './annotations'
import { documentFilename, downloadDocumentFile } from './document-transfer'
import RichNoteBody from './RichNoteBody'
import type { Note, Paper } from './types'

const styles = `
  :root { color-scheme: light dark; --surface: #f2f5fb; --paper: #fff; --ink: #172334; --muted: #4d6079; --line: #dbe2ee; --accent: #175cc4; }
  @media (prefers-color-scheme: dark) {
    :root { --surface: #000; --paper: #111; --ink: #f0f0f0; --muted: #c3c3c3; --line: #333; --accent: #9dc2ff; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--surface); color: var(--ink); font: 15px/1.65 system-ui, "Microsoft YaHei UI", "PingFang SC", sans-serif; }
  h1, h2, h3, p { margin: 0; }
  header, main { max-width: 1440px; margin-inline: auto; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 24px; }
  h1 { overflow-wrap: anywhere; font-size: clamp(19px, 2.2vw, 27px); line-height: 1.25; }
  button, #download-pdf { flex: none; border: 1px solid var(--line); border-radius: 8px; padding: 6px 12px; background: var(--paper); color: var(--accent); font: inherit; text-decoration: none; cursor: pointer; }
  #download-pdf:not([href]) { color: var(--muted); cursor: default; }
  main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 390px); gap: 16px; padding: 0 24px 24px; align-items: start; }
  .document { position: sticky; top: 12px; }
  #pdf-frame { width: 100%; height: max(400px, calc(100vh - 108px)); border: 1px solid var(--line); border-radius: 12px; }
  aside { min-width: 0; }
  h2 { font-size: 16px; margin-bottom: 10px; }
  .note-page { margin-bottom: 14px; padding: 13px; background: var(--paper); border: 1px solid var(--line); border-radius: 12px; }
  .page-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .page-heading h3 { font-size: 15px; }
  .page-heading button { font-size: 12px; padding: 3px 8px; }
  .page-note { padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .note-label { font-size: 12px; font-weight: 650; color: var(--accent); margin-bottom: 2px; }
  blockquote { margin: 5px 0; padding-left: 10px; border-left: 2px solid var(--line); color: var(--muted); }
  .plain-note-body { white-space: pre-wrap; }
  .rich-note-prose p + p { margin-top: 5px; }
  .rich-note-prose [data-text-size="small"] { font-size: .85em; }
  .rich-note-prose [data-text-size="large"] { font-size: 1.35em; }
  .note-source-image { max-width: 100%; height: auto; }
  .muted { color: var(--muted); }
  @media (max-width: 760px) {
    header, main { padding-inline: 12px; }
    header { flex-wrap: wrap; }
    main { grid-template-columns: minmax(0, 1fr); }
    .document { position: static; }
    #pdf-frame { height: 54vh; }
  }
`

const viewer = `
  const frame = document.querySelector('#pdf-frame');
  const download = document.querySelector('#download-pdf');
  const sourceStatus = document.querySelector('#pdf-status');
  try {
    const chunks = [];
    for (const embedded of document.querySelectorAll('script[data-pdf-chunk]')) {
      const encoded = embedded.textContent;
      embedded.remove();
      for (let offset = 0; offset < encoded.length; offset += 65536) {
        const text = atob(encoded.slice(offset, offset + 65536));
        chunks.push(Uint8Array.from(text, character => character.charCodeAt(0)));
      }
    }
    const pdf = new Blob(chunks, { type: 'application/pdf' });
    download.href = URL.createObjectURL(pdf);
    if (navigator.pdfViewerEnabled === false) {
      sourceStatus.textContent = '可下载原文 PDF 后阅读。';
    } else {
      let previewUrl;
      const showPage = (page) => {
        const previousUrl = previewUrl;
        // A fresh URL makes the native PDF viewer evaluate the initial page again.
        previewUrl = URL.createObjectURL(pdf);
        frame.src = previewUrl + '#page=' + page;
        if (previousUrl) URL.revokeObjectURL(previousUrl);
      };
      showPage(1);
      frame.hidden = false;
      sourceStatus.hidden = true;
      for (const button of document.querySelectorAll('[data-pdf-page]')) {
        button.hidden = false;
        button.addEventListener('click', () => showPage(button.dataset.pdfPage));
      }
    }
  } catch {
    sourceStatus.textContent = '原文 PDF 无法读取，右侧笔记可继续查看。';
  }
`

function readPdfData(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result.slice(reader.result.indexOf(',') + 1))
      else reject(new Error('Missing PDF data'))
    }
    reader.onerror = () => reject(reader.error)
    reader.onabort = () => reject(new Error('PDF conversion canceled'))
    reader.readAsDataURL(file)
  })
}

export async function downloadDocumentSharePage(paper: Paper, notes: Note[], file: Blob) {
  const pages = new Map<number, Note[]>()
  for (const note of notes) {
    const group = pages.get(note.page) ?? []
    group.push(note)
    pages.set(note.page, group)
  }
  const head = renderToStaticMarkup(<head>
    <meta charSet="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta httpEquiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; frame-src blob:" />
    <title>{paper.name} · PaperLens 笔记</title>
    <style>{styles}</style>
  </head>)
  const content = renderToStaticMarkup(<>
    <header><h1>{paper.name}</h1><a id="download-pdf" download={documentFilename(paper.name, '.pdf')}>下载原文 PDF</a></header>
    <main>
      <section className="document" aria-label="原文 PDF">
        <p id="pdf-status" className="muted">正在准备原文 PDF…</p>
        <iframe id="pdf-frame" title="原文 PDF" hidden />
      </section>
      <aside aria-label="文献笔记">
        <h2>文献笔记</h2>
        {!notes.length && <p className="muted">这份文献还没有已保存的笔记。</p>}
        {[...pages].sort(([left], [right]) => left - right).map(([page, entries]) =>
          <section key={page} className="note-page" aria-label={`第 ${page} 页笔记`}>
            <div className="page-heading"><h3>第 {page} 页</h3>
              <button type="button" data-pdf-page={page} hidden>查看原文第 {page} 页</button>
            </div>
            {entries.map((note) => <article className="page-note" key={note.id}>
              <div className="note-label">{noteTitle(note)}</div>
              {note.quote && !note.savedAnswerIds?.length && <blockquote>{note.quote}</blockquote>}
              {note.body && <RichNoteBody body={note.body} richText={note.richText} />}
            </article>)}
          </section>)}
      </aside>
    </main>
  </>)
  const parts = ['<!doctype html><html lang="zh-CN">', head, '<body>', content] as BlobPart[]
  // Keep each embedded piece below the browser's string length limit.
  const chunkSize = 4 * 1024 * 1024
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const encoded = await readPdfData(file.slice(offset, offset + chunkSize, 'application/pdf'))
    parts.push(new Blob(['<script data-pdf-chunk type="application/octet-stream">', encoded, '</script>']))
  }
  const html = new Blob([...parts, '<script>', viewer, '</script></body></html>'], { type: 'text/html;charset=utf-8' })
  downloadDocumentFile(html, documentFilename(paper.name, ' - PaperLens 笔记.html'))
}
