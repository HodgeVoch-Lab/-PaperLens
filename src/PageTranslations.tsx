import { Fragment } from 'react'
import { FlaskConical, Languages, Pencil } from 'lucide-react'
import type { TranslationCard } from './page-layout'
import type { Note } from './types'

type Props = { cards: TranslationCard[]; visible: boolean; onEdit: (note: Note) => void }

export default function PageTranslations({ cards, visible, onEdit }: Props) {
  const visibility = visible ? 'visible' : 'hidden'
  return cards.map(({ note, compact, left, top, maxWidth, arrow }) => {
    const status = note.translationEdited ? '人工修改' : note.mode === 'mock' ? '离线模拟' : undefined
    const edit = <button type="button" className="page-translation-edit" aria-label="编辑页内译文" title="编辑或删除页内译文"
      onClick={() => onEdit(note)}><Pencil size={13} /></button>
    const dx = arrow ? arrow.toX - arrow.fromX : 0
    const dy = arrow ? arrow.toY - arrow.fromY : 0
    return <Fragment key={note.id}>
      {arrow && <span className="translation-arrow" aria-hidden="true" style={{ visibility, left: arrow.fromX, top: arrow.fromY,
        width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)` }} />}
      <article className={`page-translation${compact ? ' page-translation-compact' : ''}`} data-page-card={note.id} data-note-target={note.id}
        aria-label="页内译文" title={compact ? status : undefined} style={{ visibility, left, top, maxWidth, width: compact ? 'max-content' : maxWidth }}>
        {!compact && <header><Languages size={14} /><strong>页内译文</strong>{status && <small>{status}</small>}{edit}</header>}
        {compact && status === '离线模拟' && <FlaskConical className="translation-mode-icon" role="img" aria-label="离线模拟" size={11} />}
        <p>{note.body}</p>
        {compact && edit}
      </article>
    </Fragment>
  })
}
