import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { EditorContent, Extension, Node, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, List, ListOrdered, Quote, Redo2, RemoveFormatting, Strikethrough, Underline, Undo2 } from 'lucide-react'
import type { NoteDraft } from './types'
import { noteImagePlaceholder, noteImageSource, plainDocument, textBoxAlignment, textBoxSize } from './note-content'

const NoteImage = Node.create({
  name: 'noteImage',
  group: 'block',
  atom: true,
  addAttributes: () => ({ src: { default: null }, alt: { default: noteImagePlaceholder } }),
  parseHTML: () => [{ tag: 'img[data-paperlens-selection]', getAttrs: (element) => noteImageSource(element.getAttribute('src')) ? null : false }],
  renderHTML: ({ node }) => ['img', { src: noteImageSource(node.attrs.src), alt: node.attrs.alt,
    'data-paperlens-selection': '', class: 'note-source-image' }],
  renderText: () => noteImagePlaceholder,
})

const extensions = [StarterKit.configure({
  heading: { levels: [2, 3] },
  link: false,
  code: false,
  codeBlock: false,
  horizontalRule: false,
})]
const noteExtensions = [...extensions, NoteImage]

const textBoxExtensions = [...extensions, Extension.create({
  name: 'textBoxTypography',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        textSize: {
          default: null,
          parseHTML: (element) => textBoxSize(element.dataset.textSize) ?? null,
          renderHTML: (attrs) => textBoxSize(attrs.textSize) ? { 'data-text-size': attrs.textSize } : {},
        },
        textAlign: {
          default: null,
          parseHTML: (element) => textBoxAlignment(element.style.textAlign) ?? null,
          renderHTML: (attrs) => textBoxAlignment(attrs.textAlign) ? { style: `text-align: ${attrs.textAlign}` } : {},
        },
      },
    }]
  },
})]

type Props = {
  label: string
  draft: NoteDraft
  saving: boolean
  focusRequest: object
  revealInline?: boolean
  textBox?: boolean
  actions?: ReactNode
  saveLabel: string
  onChange: (draft: NoteDraft) => void
  onSave: () => void
  onCancel: () => void
}

const formatButtons = [
  { format: 'bold', label: '加粗', icon: Bold, apply: (editor: Editor) => editor.chain().focus().toggleBold().run() },
  { format: 'italic', label: '斜体', icon: Italic, apply: (editor: Editor) => editor.chain().focus().toggleItalic().run() },
  { format: 'underline', label: '下划线', icon: Underline, apply: (editor: Editor) => editor.chain().focus().toggleUnderline().run() },
  { format: 'strike', label: '删除线', icon: Strikethrough, apply: (editor: Editor) => editor.chain().focus().toggleStrike().run() },
  { format: 'bulletList', label: '项目符号列表', icon: List, apply: (editor: Editor) => editor.chain().focus().toggleBulletList().run() },
  { format: 'orderedList', label: '编号列表', icon: ListOrdered, apply: (editor: Editor) => editor.chain().focus().toggleOrderedList().run() },
  { format: 'blockquote', label: '引用', icon: Quote, apply: (editor: Editor) => editor.chain().focus().toggleBlockquote().run() },
]

export default function RichNoteEditor({ label, draft, saving, focusRequest, revealInline, textBox, actions,
  saveLabel, onChange, onSave, onCancel }: Props) {
  const form = useRef<HTMLFormElement>(null)
  const [content] = useState(() => draft.richText ?? plainDocument(draft.body))
  const editor = useEditor({
    immediatelyRender: false,
    extensions: textBox ? textBoxExtensions : noteExtensions,
    content,
    editorProps: { attributes: { class: 'rich-note-prose rich-note-input', role: 'textbox', 'aria-label': label, 'aria-multiline': 'true' } },
    onUpdate: ({ editor: updated }) => onChange({ body: updated.getText({ blockSeparator: '\n' }), richText: updated.getJSON() }),
  })
  const tools = useEditorState({
    editor,
    selector: ({ editor: current }) => current && ({
      formats: formatButtons.filter(({ format }) => current.isActive(format)).map(({ format }) => format),
      heading: current.isActive('heading', { level: 2 }) ? '2' : current.isActive('heading', { level: 3 }) ? '3' : 'paragraph',
      size: textBoxSize(current.state.selection.$from.parent.attrs.textSize) ?? '',
      alignment: textBoxAlignment(current.state.selection.$from.parent.attrs.textAlign) ?? 'left',
      undo: current.can().undo(),
      redo: current.can().redo(),
    }),
  })

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return
    editor.view.dom.focus({ preventScroll: true })
    if (!revealInline) return
    const frame = window.requestAnimationFrame(() => {
      form.current?.closest('.page-note-card')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [editor, focusRequest, revealInline])

  useLayoutEffect(() => {
    editor?.setEditable(!saving, false)
  }, [editor, saving])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!saving && draft.body.trim()) onSave()
  }

  function typography(attributes: { textSize?: string | null; textAlign?: string | null }) {
    editor?.chain().focus().updateAttributes('paragraph', attributes).updateAttributes('heading', attributes).run()
  }

  function clearFormatting() {
    if (!editor) return
    const chain = editor.chain().focus().unsetAllMarks().clearNodes()
    if (textBox) chain.resetAttributes('paragraph', ['textSize', 'textAlign'])
    chain.run()
  }

  return <form ref={form} className="rich-note-form" onSubmit={submit}>
      <div className="rich-note-tools" role="group" aria-label="文字排版">
        <select aria-label="段落样式" disabled={!editor || saving} value={tools?.heading ?? 'paragraph'} onChange={(event) => {
          const style = event.target.value
          if (style === 'paragraph') editor?.chain().focus().setParagraph().run()
          else editor?.chain().focus().setHeading({ level: style === '2' ? 2 : 3 }).run()
        }}>
          <option value="paragraph">正文</option>
          <option value="2">大标题</option>
          <option value="3">小标题</option>
        </select>
        {textBox && <>
          <select aria-label="字号" disabled={!editor || saving} value={tools?.size ?? ''}
            onChange={(event) => typography({ textSize: textBoxSize(event.target.value) ?? null })}>
            <option value="small">小字号</option><option value="">默认字号</option><option value="large">大字号</option>
          </select>
          <select aria-label="对齐方式" disabled={!editor || saving} value={tools?.alignment ?? 'left'}
            onChange={(event) => typography({ textAlign: textBoxAlignment(event.target.value) ?? null })}>
            <option value="left">靠左</option><option value="center">居中</option><option value="right">靠右</option>
          </select>
        </>}
        {formatButtons.map(({ format, label: name, icon: Icon, apply }) => <button type="button" className="icon-button" key={format}
          title={name} aria-label={name} aria-pressed={tools?.formats.includes(format) ?? false} disabled={!editor || saving}
          onMouseDown={(event) => event.preventDefault()} onClick={() => { if (editor) apply(editor) }}><Icon size={16} /></button>)}
        <button type="button" className="icon-button" aria-label="清除格式" title="清除格式" disabled={!editor || saving}
          onMouseDown={(event) => event.preventDefault()} onClick={clearFormatting}>
          <RemoveFormatting size={16} />
        </button>
        <button type="button" className="icon-button" aria-label="撤销" title="撤销" disabled={!tools?.undo || saving}
          onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={16} /></button>
        <button type="button" className="icon-button" aria-label="重做" title="重做" disabled={!tools?.redo || saving}
          onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={16} /></button>
      </div>
      <div className="rich-note-frame" data-empty={!draft.body}
        data-placeholder={textBox ? '输入要放在页面上的文字…' : '记下这一页的要点、疑问或想法…'}>
        <EditorContent editor={editor} />
      </div>
      <div className="entry-actions">
        {actions}
        <button type="button" className="light-button" disabled={saving} onClick={onCancel}>取消</button>
        <button type="submit" className="dark-button" disabled={saving || !draft.body.trim()}>
          {saving ? '正在保存…' : saveLabel}
        </button>
      </div>
    </form>
}
