import { Fragment, type ReactNode } from 'react'
import MathText from './MathText'
import type { JSONContent } from '@tiptap/react'
import type { NoteDraft } from './types'
import { noteImagePlaceholder, noteImageSource, textBoxAlignment, textBoxSize } from './note-content'

function renderNode(node: JSONContent): ReactNode {
  if (node.type === 'text') {
    const source = <MathText text={node.text ?? ''} />
    return node.marks?.reduce<ReactNode>((text, mark) => {
      switch (mark.type) {
        case 'bold': return <strong>{text}</strong>
        case 'italic': return <em>{text}</em>
        case 'underline': return <u>{text}</u>
        case 'strike': return <s>{text}</s>
        default: return text
      }
    }, source) ?? source
  }
  const children = node.content?.map((child, index) => <Fragment key={index}>{renderNode(child)}</Fragment>)
  const textAlign = textBoxAlignment(node.attrs?.textAlign)
  const typography = { 'data-text-size': textBoxSize(node.attrs?.textSize), style: textAlign ? { textAlign } : undefined }
  switch (node.type) {
    case 'noteImage': {
      const src = noteImageSource(node.attrs?.src)
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : noteImagePlaceholder
      return src ? <img className="note-source-image" src={src} alt={alt} loading="lazy" /> : alt
    }
    case 'paragraph': return <p {...typography}>{children?.length ? children : <br />}</p>
    case 'heading': return node.attrs?.level === 3 ? <h5 {...typography}>{children}</h5> : <h4 {...typography}>{children}</h4>
    case 'bulletList': return <ul>{children}</ul>
    case 'orderedList': return <ol start={Number.isInteger(node.attrs?.start) ? node.attrs?.start : undefined}>{children}</ol>
    case 'listItem': return <li>{children}</li>
    case 'blockquote': return <blockquote>{children}</blockquote>
    case 'hardBreak': return <br />
    default: return children
  }
}

export default function RichNoteBody({ body, richText }: NoteDraft) {
  if (!richText?.content?.length) return <p className="plain-note-body"><MathText text={body} /></p>
  return <div className="rich-note-prose">{renderNode(richText)}</div>
}
