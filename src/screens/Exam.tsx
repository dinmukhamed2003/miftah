import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { Screen } from '../components/ui.tsx'
import type { Deck } from '../db/schema.ts'
import { allDecks, allFolders, allWords } from '../db/store.ts'
import { byName, wordsCount } from '../rules/names.ts'
import { go } from '../router.ts'
import { examUrl } from '../study.ts'

/** «Учить перед экзаменом»: одна или несколько колод либо папка целиком. */
export function ExamScreen() {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const data = useLiveQuery(async () => {
    const counts = new Map<string, number>()
    for (const w of await allWords()) if (!w.paused) counts.set(w.deckId, (counts.get(w.deckId) ?? 0) + 1)
    return { counts, folders: byName(await allFolders()), decks: byName((await allDecks()).filter((d) => counts.has(d.id))) }
  })
  if (!data) return <Screen title="Перед экзаменом" backTo="kolody">{null}</Screen>
  const { counts, folders, decks } = data
  const sum = (list: Deck[]) => list.reduce((n, d) => n + (counts.get(d.id) ?? 0), 0)
  const picked = decks.filter((d) => chosen.has(d.id))

  const toggle = (list: Deck[]) => {
    const next = new Set(chosen)
    const all = list.every((d) => next.has(d.id))
    for (const d of list) if (all) next.delete(d.id)
    else next.add(d.id)
    setChosen(next)
  }
  const row = (key: string, name: string, list: Deck[], folder: boolean) => {
    const n = list.filter((d) => chosen.has(d.id)).length
    return (
      <li key={key}>
        <label className={`item check ${folder ? 'folder' : ''}`}>
          <input
            type="checkbox" checked={n === list.length} onChange={() => toggle(list)}
            ref={(el) => {
              if (el) el.indeterminate = n > 0 && n < list.length
            }}
          />
          <span className="t">
            {folder && <Icon name="folder" />} {name}
          </span>
          <span className="muted small">{wordsCount(sum(list))}</span>
        </label>
      </li>
    )
  }
  const loose = decks.filter((d) => !folders.some((f) => f.id === d.folderId))

  return (
    <Screen
      title="Перед экзаменом"
      backTo="kolody"
      foot={
        <button className="btn main" disabled={picked.length === 0} onClick={() => go(examUrl(picked.map((d) => d.id)))}>
          {picked.length === 0 ? 'Выберите колоды' : `Начать: ${wordsCount(sum(picked))}`}
        </button>
      }
    >
      <p className="muted">Все слова пройдут карточками, пока вы не отметите каждое «Знаю». Расписание повторений от этого не меняется.</p>
      {folders.map((f) => {
        const inside = decks.filter((d) => d.folderId === f.id)
        return (
          inside.length > 0 && (
            <ul key={f.id} className="list" style={{ marginTop: 16 }}>
              {row(f.id, f.name, inside, true)}
              {inside.map((d) => row(d.id, d.name, [d], false))}
            </ul>
          )
        )
      })}
      {loose.length > 0 && (
        <ul className="list" style={{ marginTop: 16 }}>
          {loose.map((d) => row(d.id, d.name, [d], false))}
        </ul>
      )}
      {decks.length === 0 && <p className="empty">Пока нет ни одной колоды со словами.</p>}
    </Screen>
  )
}
