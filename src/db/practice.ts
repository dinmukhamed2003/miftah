import { count, isHard } from '../rules/ladder.ts'
import type { Direction } from '../rules/run.ts'
import { dayStats, percentRight, stageCounts, type DayStat, type StageCounts } from '../rules/stats.ts'
import { currentStreak, type Study } from './runs.ts'
import { db, type Progress, type Sentence, type Word } from './schema.ts'
import { loadSettings, saveSetting } from './settings.ts'
import { allWords, progressOf } from './store.ts'
import { cleanText } from '../rules/arabic.ts'

/** Практика, трудные слова и прогресс. */

/** Практика берёт только начатые слова. */
export const startedWords = (study: Study): Word[] => study.words.filter((w) => (study.progress.get(w.id)?.startedAt ?? null) !== null)

export const hardWords = (study: Study): { word: Word; mark: Progress }[] =>
  study.words
    .flatMap((word) => {
      const mark = study.progress.get(word.id)
      return mark && isHard(mark) ? [{ word, mark }] : []
    })
    .sort((a, b) => b.mark.errors - a.mark.errors)

// ---------- Ошибки дня ----------

export interface Mistake {
  word: Word
  /** Уже отвечено верно в «Ошибках дня», и новых ошибок после этого не было. */
  fixed: boolean
}

/** Слова, в которых сегодня ошиблись где угодно. */
export async function todayMistakes(day: string, study: Study): Promise<Mistake[]> {
  const answers = (await db.answers.where('day').equals(day).toArray()).filter((a) => !a.deleted).sort((a, b) => a.at - b.at)
  const state = new Map<string, boolean>()
  for (const a of answers) {
    if (!a.ok) state.set(a.wordId, false)
    else if (a.kind === 'today' && state.has(a.wordId)) state.set(a.wordId, true)
  }
  const byId = new Map(study.words.map((w) => [w.id, w]))
  return [...state].flatMap(([id, fixed]) => {
    const word = byId.get(id)
    return word ? [{ word, fixed }] : []
  })
}

// ---------- Спринт ----------

/** Ответ в спринте: расписание не меняется, только журнал и счётчики трудных слов. */
export async function answerSprint(wordId: string, ok: boolean, counts: boolean, day: string): Promise<void> {
  await db.transaction('rw', [db.progress, db.answers], async () => {
    const at = Date.now()
    const p = (await progressOf([wordId])).get(wordId)
    if (p && counts) {
      const { errors, streak } = count(p, ok)
      await db.progress.update(wordId, { errors, streak, updatedAt: at })
    }
    await db.answers.add({ id: crypto.randomUUID(), wordId, day, at, kind: 'sprint', ok: ok ? 1 : 0, updatedAt: at, deleted: 0 })
  })
}

/** true: это новый рекорд. */
export async function saveRecord(dir: Direction, score: number): Promise<boolean> {
  return db.transaction('rw', [db.settings], async () => {
    const { records } = await loadSettings()
    if (score <= records[dir]) return false
    await saveSetting('records', { ...records, [dir]: score })
    return true
  })
}

// ---------- Свои предложения ----------

/** Сначала новые. */
export const allSentences = async (): Promise<Sentence[]> => (await db.sentences.toArray()).filter((s) => !s.deleted).sort((a, b) => b.createdAt - a.createdAt)

export async function addSentence(wordId: string, text: string): Promise<void> {
  const t = Date.now()
  await db.sentences.add({ id: crypto.randomUUID(), wordId, text: cleanText(text), createdAt: t, updatedAt: t, deleted: 0 })
}

export const updateSentence = (id: string, text: string) => db.sentences.update(id, { text: cleanText(text), updatedAt: Date.now() })
export const deleteSentence = (id: string) => db.sentences.update(id, { text: '', deleted: 1, updatedAt: Date.now() })

/** Слово для нового предложения: сначала те, с которыми предложений меньше всего. */
export async function offerWord(study: Study, except: string | null): Promise<Word | null> {
  const used = new Map<string, number>()
  for (const s of await allSentences()) used.set(s.wordId, (used.get(s.wordId) ?? 0) + 1)
  const all = startedWords(study)
  const list = all.length > 1 ? all.filter((w) => w.id !== except) : all
  const least = Math.min(...list.map((w) => used.get(w.id) ?? 0))
  const best = list.filter((w) => (used.get(w.id) ?? 0) === least)
  return best[Math.floor(Math.random() * best.length)] ?? null
}

// ---------- Прогресс ----------

export interface Stats {
  stages: StageCounts
  total: number
  days: DayStat[]
  percent: number | null
  streak: number
}

export async function loadStats(day: string): Promise<Stats> {
  const words = await allWords()
  const progress = new Map((await db.progress.toArray()).map((p) => [p.id, p]))
  const empty = dayStats([], day)
  const answers = (await db.answers.where('day').between(empty[0]!.day, day, true, true).toArray()).filter((a) => !a.deleted)
  return {
    stages: stageCounts(words.flatMap((w) => progress.get(w.id) ?? [])),
    total: words.length,
    days: dayStats(answers, day),
    percent: percentRight(answers),
    streak: await currentStreak(day),
  }
}
