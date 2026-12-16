import type { JSONContent } from '@tiptap/react'
import type { AnswerNote, NoteDraft } from './types'

export const noteImagePlaceholder = '[图片选区]'

export function noteImageSource(value: unknown) {
  return typeof value === 'string' && value.length <= 2_800_000 && /^data:image\/(?:png|jpeg);base64,/.test(value) ? value : undefined
}

export function textBoxSize(value: unknown): 'small' | 'large' | undefined {
  return value === 'small' || value === 'large' ? value : undefined
}

export function textBoxAlignment(value: unknown): 'left' | 'center' | 'right' | undefined {
  return value === 'left' || value === 'center' || value === 'right' ? value : undefined
}

export function plainDocument(text: string) {
  return { type: 'doc', content: text.split(/\r\n|\n|\r/).map((line) => ({
    type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [],
  })) }
}

export function appendNoteText(draft: NoteDraft, text: string): NoteDraft {
  return appendNoteDraft(draft, { body: text })
}

export function appendNoteDraft(draft: NoteDraft, addition: NoteDraft): NoteDraft {
  if (!draft.body.trim()) return addition
  const body = `${draft.body}\n\n${addition.body}`
  if (!draft.richText && !addition.richText) return { body }
  return {
    body, richText: { type: 'doc', content: [
      ...(draft.richText?.content ?? plainDocument(draft.body).content),
      { type: 'paragraph' },
      ...(addition.richText?.content ?? plainDocument(addition.body).content),
    ] },
  }
}

export function draftForAnswer({ source, answer, imageText }: AnswerNote): NoteDraft {
  const title = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] })
  const reply = answer.trim().replace(/\r\n?/g, '\n')
  const image = 'image' in source
  const selectedText = image ? noteImagePlaceholder : source.text
  const imageNodes: JSONContent[] = image ? [{ type: 'noteImage', attrs: {
    src: source.image, alt: imageText?.trim().slice(0, 160) || `第 ${source.page} 页的图片选区`,
  } }] : []
  return {
    body: `我选中的内容\n${selectedText}\n\nAI 的回答\n${reply}`,
    richText: { type: 'doc', content: [title('我选中的内容'), ...(image ? imageNodes : plainDocument(selectedText).content),
      { type: 'paragraph' }, title('AI 的回答'), ...plainDocument(reply).content] },
  }
}
