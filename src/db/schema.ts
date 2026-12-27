import { Dexie, type EntityTable } from 'dexie'
import type { WordType } from '../rules/columns.ts'

/** У каждой записи: дата изменения и отметка об удалении. Они понадобятся для обмена с сервером. */
interface Synced {
  updatedAt: number
  deleted: 0 | 1
}

export interface Folder extends Synced {
  id: string
  name: string
}

export interface Deck extends Synced {
  id: string
  name: string
  folderId: string | null
}

export interface Word extends Synced {
  id: string
  deckId: string
  /** Место в колоде. */
  order: number
  ar: string
  ru: string
  type: WordType | null
  plural: string
  present: string
  masdar: string
  example: string
  exampleRu: string
  /** Номер слова в примере, которое нужно скрывать. null: не отмечено. */
  place: number | null
  hasImage: 0 | 1
  starred: 0 | 1
  paused: 0 | 1
}

export interface Picture extends Synced {
  /** Совпадает с id слова. */
  id: string
  data: ArrayBuffer
  mime: string
}

/** Прогресс лежит отдельно от слова: правка перевода его не сбрасывает. */
export interface Progress extends Synced {
  /** Совпадает с id слова. */
  id: string
  part: number | null
  /** 0: ещё не начато. */
  step: number
  /** День следующего повторения, ГГГГ-ММ-ДД. */
  due: string | null
  startedAt: number | null
  errors: number
  streak: number
}

export interface SettingRow {
  key: string
  value: unknown
  updatedAt: number
}

export type MiftahDb = Dexie & {
  folders: EntityTable<Folder, 'id'>
  decks: EntityTable<Deck, 'id'>
  words: EntityTable<Word, 'id'>
  pictures: EntityTable<Picture, 'id'>
  progress: EntityTable<Progress, 'id'>
  settings: EntityTable<SettingRow, 'key'>
}

/**
 * Структура базы. Уже выпущенную версию менять нельзя:
 * любое изменение это новая version(N) с upgrade(), чтобы слова не пропали.
 */
export function openDb(name = 'miftah'): MiftahDb {
  const db = new Dexie(name) as MiftahDb
  db.version(1).stores({
    folders: 'id',
    decks: 'id, folderId',
    words: 'id, deckId',
    pictures: 'id',
    progress: 'id, due',
    settings: 'key',
  })
  return db
}

export const db = openDb()
