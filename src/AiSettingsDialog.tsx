import { useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound, Plug, X } from 'lucide-react'
import { aiSettingsService, providerName } from './reading'
import type { AiSettings, ReadingStatus } from './types'

type Props = {
  onClose: () => void
  onSaved: (status: ReadingStatus) => void
}

export default function AiSettingsDialog({ onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [settings, setSettings] = useState<AiSettings>()
  const [key, setKey] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [action, setAction] = useState<'save' | 'check'>()
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    void aiSettingsService.get(controller.signal).then((value) => {
      if (active) setSettings(value)
    }).catch((error: Error) => {
      if (active) setMessage({ text: error.message, error: true })
    }).finally(() => {
      window.clearTimeout(timeout)
      if (active) setLoading(false)
    })
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!key.trim() || action || !settings) return
    setAction('save')
    setMessage(undefined)
    try {
      const updated = await aiSettingsService.save(key)
      setSettings(updated)
      setKey('')
      onSaved(updated.status)
      setMessage({ text: '密钥已保存，AI 已启用。可检查连接以确认密钥和模型。' })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : '保存失败，请重试。', error: true })
    } finally {
      setAction(undefined)
    }
  }

  async function check() {
    if (action || !settings?.source || key.trim()) return
    setAction('check')
    setMessage(undefined)
    try {
      const { model } = await aiSettingsService.check()
      setMessage({ text: `DeepSeek 连接正常，${model} 可用。` })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : '连接检查失败，请重试。', error: true })
    } finally {
      setAction(undefined)
    }
  }

  const status = settings?.status
  const statusLabel = status?.mode === 'ai' ? `${providerName(status.provider)} · ${status.model ?? '已配置'}` : '离线模拟'
  return <dialog className="metadata-dialog ai-settings-dialog" ref={dialog} aria-labelledby="ai-settings-title"
    onCancel={(event) => { event.preventDefault(); if (!action) onClose() }}>
    <div className="entry-top"><h2 id="ai-settings-title"><KeyRound size={18} />AI 设置</h2>
      <button type="button" className="icon-button" aria-label="关闭 AI 设置" disabled={Boolean(action)} onClick={onClose}><X /></button>
    </div>
    {loading ? <p className="muted-text" role="status">正在读取 AI 设置…</p> : settings && <form onSubmit={save}>
      <div className="ai-settings-status">
        <span className={`mode-badge${status?.mode === 'ai' ? ' ai' : ''}`}>{statusLabel}</span>
        {settings.source && <small>{settings.source === 'settings' ? '由应用设置管理' : '已读取本机配置'}</small>}
      </div>
      <label>DeepSeek API Key
        <input type="password" value={key} onChange={(event) => setKey(event.target.value)} required maxLength={512}
          autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={Boolean(action)}
          placeholder={settings.source ? '输入新密钥可替换当前配置' : '粘贴 DeepSeek API Key'} />
      </label>
      <p className="muted-text">密钥保存于本机后端。连接检查会验证密钥和当前模型。</p>
      <div className="entry-actions">
        <button type="button" className="light-button" disabled={!settings.source || Boolean(key.trim()) || Boolean(action)}
          onClick={() => void check()}><Plug size={15} />{action === 'check' ? '检查中…' : '检查连接'}</button>
        <button type="submit" className="dark-button" disabled={!key.trim() || Boolean(action)}>{action === 'save' ? '保存中…' : '保存密钥'}</button>
      </div>
    </form>}
    {message && <p className={`ai-settings-message${message.error ? ' error' : ''}`}
      role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {!loading && !settings && <button type="button" className="light-button" onClick={() => {
      setMessage(undefined)
      setLoading(true)
      setAttempt((value) => value + 1)
    }}>重新读取设置</button>}
  </dialog>
}
