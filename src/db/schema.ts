import { Dexie, type EntityTable } from 'dexie'
import type { WordType } from '../rules/columns.ts'
import type { DayState } from '../rules/day.ts'
import type { Kind } from '../rules/merge.ts'
import type { LogKind, Run, RunKind } from '../rules/run.ts'
import { baseName } from './base.ts'
import { trackChanges } from './outbox.ts'

/** У каждой записи: дата изменения и отметка об удалении. По ним телефон и сервер решают, чья запись новее. */
interface Synced {
  updatedAt: number
  deleted: 0 | 1
  /** Когда запись вернули из копии, см. rules/merge.ts. */
  life?: number
}

export interface Folder extends Synced {
  id: string
  name: string
}

export interface Deck extends Synced {
  id: string
  name: string
  folderId: string | null
  /** Номера троек частей, по которым уже было общее повторение: 1 это части 1–3. */
  reviewed: number[]
  /** Сколько слов было в колоде, когда прошли тест после неё. */
  tested: number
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
  /** «Уже знаю»: ждёт одной проверки письмом. */
  known: 0 | 1
}

/** Журнал ответов. Записи только добавляются, «Отменить» ставит отметку об удалении. */
export interface Answer extends Synced {
  id: string
  wordId: string
  /** Учебный день, ГГГГ-ММ-ДД. */
  day: string
  at: number
  kind: LogKind
  ok: 0 | 1
}

export interface Day extends Synced {
  /** Учебный день, ГГГГ-ММ-ДД. */
  id: string
  state: DayState
}

/** «Своё предложение». Приложение его не проверяет. */
export interface Sentence extends Synced {
  id: string
  wordId: string
  text: string
  createdAt: number
}

/** Незаконченное или только что законченное занятие. По одному каждого вида, только на этом телефоне. */
export interface RunRow {
  id: RunKind
  run: Run
  /** Что вернуть, если нажать «Отменить». */
  undo: { run: Run; progress: Progress[]; answers: string[]; dayClosed: boolean } | null
  /** Когда последний раз нажали «Отменить»: экран по нему понимает, что задание началось заново. */
  undone: number
  updatedAt: number
}

export interface SettingRow {
  key: string
  value: unknown
  updatedAt: number
  life?: number
}

/** Что изменилось на телефоне и ещё не дошло до сервера. */
export interface OutboxRow {
  /** Ящик и запись: «words|id». */
  key: string
  kind: Kind
  id: string
  /** Меняется при каждой правке: так видно, не изменили ли запись, пока она отправлялась. */
  mark: string
  /** Сервер эту запись не принял. Попробуем снова, когда её изменят. */
  refused?: 1
}

/** Заметки обмена: номер последнего полученного изменения, какие картинки ещё скачать. */
export interface SyncRow {
  key: string
  value: unknown
}

export type MiftahDb = Dexie & {
  folders: EntityTable<Folder, 'id'>
  decks: EntityTable<Deck, 'id'>
  words: EntityTable<Word, 'id'>
  pictures: EntityTable<Picture, 'id'>
  progress: EntityTable<Progress, 'id'>
  answers: EntityTable<Answer, 'id'>
  days: EntityTable<Day, 'id'>
  sentences: EntityTable<Sentence, 'id'>
  runs: EntityTable<RunRow, 'id'>
  settings: EntityTable<SettingRow, 'key'>
  outbox: EntityTable<OutboxRow, 'key'>
  sync: EntityTable<SyncRow, 'key'>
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
  // Этап 2: журнал ответов, дни, прерванный урок, «Уже знаю»
  db.version(2)
    .stores({ answers: 'id, day, wordId', days: 'id', runs: 'id' })
    .upgrade(async (tx) => {
      await tx.table('progress').toCollection().modify({ known: 0 })
      await tx.table('decks').toCollection().modify({ reviewed: [], tested: 0 })
    })
  // Этап 3: свои предложения
  db.version(3).stores({ sentences: 'id, wordId' })
  // Этап 4: обмен с сервером
  db.version(4).stores({ outbox: 'key', sync: 'key' })
  trackChanges(db)
  return db
}

export const db = openDb(baseName())
