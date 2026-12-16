import { useState } from 'react'
import { Check, MessageSquare, NotebookPen } from 'lucide-react'
import type { ExplanationDestination } from './types'

const destinations = [
  { key: 'page-note', label: '本页笔记', icon: NotebookPen },
  { key: 'comment', label: '划线笔记', icon: MessageSquare },
] as const

export default function ExplanationNoteActions({ onSave, answer, savedDestinations }: {
  onSave: (destination: ExplanationDestination) => Promise<boolean>
  answer?: boolean
  savedDestinations?: ExplanationDestination[]
}) {
  const [saving, setSaving] = useState<ExplanationDestination>()
  const [localSaved, setLocalSaved] = useState<ExplanationDestination[]>([])
  const saved = savedDestinations ?? localSaved

  async function save(destination: ExplanationDestination) {
    if (saving || saved.includes(destination)) return
    setSaving(destination)
    try {
      if (await onSave(destination) && !savedDestinations) setLocalSaved((items) => [...items, destination])
    } finally {
      setSaving(undefined)
    }
  }

  return <div className="interpret-actions explanation-note-actions" role="group" aria-label={answer ? '保存 AI 回答' : '保存 AI 解释'}>
    {destinations.map(({ key, label, icon: Icon }) => {
      const done = saved.includes(key)
      const name = answer && key === 'comment' ? '页边笔记' : label
      return <button key={key} type="button" className="light-button" disabled={Boolean(saving) || done} onClick={() => void save(key)}>
        {done ? <Check size={15} /> : <Icon size={15} />}{done ? `已加入${name}` : saving === key ? '正在保存…' : `加入${name}`}
      </button>
    })}
  </div>
}
