import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { createDeck, createFolder } from '../db/store.ts'
import type { Folder } from '../db/schema.ts'
import { byName } from '../rules/names.ts'

type Render = (close: (value: unknown) => void) => ReactNode
interface Open {
  key: number
  render: Render
  resolve: (v: unknown) => void
}

let current: Open | null = null
let toastText: { key: number; text: string } | null = null
let counter = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

function openDialog<T>(render: (close: (v: T | null) => void) => ReactNode): Promise<T | null> {
  current?.resolve(null)
  return new Promise((resolve) => {
    current = { key: ++counter, render: render as Render, resolve: resolve as (v: unknown) => void }
    emit()
  })
}

export function toast(text: string): void {
  const key = ++counter
  toastText = { key, text }
  emit()
  setTimeout(() => {
    if (toastText?.key === key) {
      toastText = null
      emit()
    }
  }, 2200)
}

export function DialogHost() {
  const open = useSyncExternalStore(subscribe, () => current)
  const message = useSyncExternalStore(subscribe, () => toastText)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal()
  }, [open])
  const close = (value: unknown) => {
    const d = current
    current = null
    ref.current?.close()
    emit()
    d?.resolve(value)
  }
  return (
    <>
      {open && (
        <dialog
          key={open.key}
          ref={ref}
          className="asks"
          onCancel={(e) => {
            e.preventDefault()
            close(null)
          }}
          onClick={(e) => e.target === e.currentTarget && close(null)}
        >
          {open.render(close)}
        </dialog>
      )}
      <div role="status">{message && <div className="toast" key={message.key}>{message.text}</div>}</div>
    </>
  )
}

export interface Choice<T> {
  label: string
  value: T
  kind?: 'main' | 'danger'
}

/** Вопрос с кнопками. Закрыли окно: null. */
export const ask = <T,>(title: string, text: ReactNode, choices: Choice<T>[], cancel = 'Отмена'): Promise<T | null> =>
  openDialog<T>((close) => (
    <>
      <h2>{title}</h2>
      {text && <div>{text}</div>}
      <div className="stack">
        {choices.map((c) => (
          <button key={c.label} className={`btn wide ${c.kind ?? ''}`} onClick={() => close(c.value)}>
            {c.label}
          </button>
        ))}
        <button className="btn wide" onClick={() => close(null)}>
          {cancel}
        </button>
      </div>
    </>
  ))

export const askName = (title: string, label: string, initial = ''): Promise<string | null> =>
  openDialog<string>((close) => <NameForm title={title} label={label} initial={initial} close={close} />)

function NameForm({ title, label, initial, close }: { title: string; label: string; initial: string; close: (v: string | null) => void }) {
  const [name, setName] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) close(name.trim())
  }
  return (
    <form onSubmit={submit} style={{ marginTop: 0 }}>
      <h2>{title}</h2>
      <label className="field">
        <span>{label}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" maxLength={80} />
      </label>
      <div className="stack">
        <button className="btn main wide" disabled={!name.trim()}>
          Сохранить
        </button>
        <button type="button" className="btn wide" onClick={() => close(null)}>
          Отмена
        </button>
      </div>
    </form>
  )
}

export const NEW = '+new'

/** Поля «колода» и «папка» для новой колоды. Возвращает id созданной колоды. */
export const askNewDeck = (folders: Folder[], folderId: string | null = null): Promise<string | null> =>
  openDialog<string>((close) => <DeckForm folders={folders} initial={folderId} close={close} />)

function DeckForm({ folders, initial, close }: { folders: Folder[]; initial: string | null; close: (v: string | null) => void }) {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState(initial ?? '')
  const [folderName, setFolderName] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = name.trim() !== '' && (folder !== NEW || folderName.trim() !== '')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true)
    const folderId = folder === NEW ? await createFolder(folderName) : folder || null
    close(await createDeck(name, folderId))
  }
  return (
    <form onSubmit={submit} style={{ marginTop: 0 }}>
      <h2>Новая колода</h2>
      <div className="fields">
        <label className="field">
          <span>Название колоды</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" placeholder="Например, 1/16" maxLength={80} />
        </label>
        <label className="field">
          <span>Папка</span>
          <FolderSelect folders={folders} value={folder} onChange={setFolder} />
        </label>
        {folder === NEW && (
          <label className="field">
            <span>Название папки</span>
            <input className="input" value={folderName} onChange={(e) => setFolderName(e.target.value)} autoComplete="off" placeholder="Например, БЯ 2" maxLength={80} />
          </label>
        )}
      </div>
      <div className="stack">
        <button className="btn main wide" disabled={!ok || busy}>
          Создать колоду
        </button>
        <button type="button" className="btn wide" onClick={() => close(null)}>
          Отмена
        </button>
      </div>
    </form>
  )
}

const FolderSelect = ({ folders, value, onChange }: { folders: Folder[]; value: string; onChange: (v: string) => void }) => (
  <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Без папки</option>
    {byName(folders).map((f) => (
      <option key={f.id} value={f.id}>
        {f.name}
      </option>
    ))}
    <option value={NEW}>+ Новая папка</option>
  </select>
)

/** Куда перенести колоду. '' означает «без папки». */
export const askFolder = (folders: Folder[], value: string | null): Promise<string | null> =>
  openDialog<string>((close) => <MoveForm folders={folders} initial={value ?? ''} close={close} />)

function MoveForm({ folders, initial, close }: { folders: Folder[]; initial: string; close: (v: string | null) => void }) {
  const [folder, setFolder] = useState(initial)
  const [name, setName] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (folder === NEW && !name.trim()) return
    close(folder === NEW ? await createFolder(name) : folder)
  }
  return (
    <form onSubmit={submit} style={{ marginTop: 0 }}>
      <h2>Перенести колоду</h2>
      <div className="fields">
        <label className="field">
          <span>Папка</span>
          <FolderSelect folders={folders} value={folder} onChange={setFolder} />
        </label>
        {folder === NEW && (
          <label className="field">
            <span>Название папки</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" maxLength={80} />
          </label>
        )}
      </div>
      <div className="stack">
        <button className="btn main wide">Перенести</button>
        <button type="button" className="btn wide" onClick={() => close(null)}>
          Отмена
        </button>
      </div>
    </form>
  )
}
