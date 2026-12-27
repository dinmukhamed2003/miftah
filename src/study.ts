import { hardWords, startedWords, todayMistakes } from './db/practice.ts'
import { contextOf, currentStreak, dayPlan, loadStudy, saveRun, type DayPlan, type Study } from './db/runs.ts'
import { db, type Deck, type Folder, type Progress, type Word } from './db/schema.ts'
import { loadSettings, saveSetting, type Settings, type Target } from './db/settings.ts'
import { allDecks, deckWords, getAlive, progressOf } from './db/store.ts'
import { today } from './rules/day.ts'
import { isFresh, repeatExercise } from './rules/ladder.ts'
import { byName } from './rules/names.ts'
import { SHORT_LESSON } from './rules/reminders.ts'
import { describeParts, type PartInfo } from './rules/parts.ts'
import { canBuild } from './rules/phrase.ts'
import { shuffled } from './rules/quiz.ts'
import { startCards, startLesson, startLoop, startPhrases, startQuiz, type Run, type RunKind } from './rules/run.ts'

export interface DeckView {
  deck: Deck
  words: Word[]
  progress: Map<string, Progress>
  parts: PartInfo[]
  started: number
}

export async function viewDeck(deck: Deck): Promise<DeckView> {
  const words = await deckWords(deck.id)
  const progress = await progressOf(words.map((w) => w.id))
  const parts = describeParts(
    // Отложенное слово не мешает части считаться пройденной
    words.map((w) => ({ id: w.id, part: progress.get(w.id)?.part ?? null, started: w.paused === 1 || isStarted(progress.get(w.id)) })),
  )
  return { deck, words, progress, parts, started: words.filter((w) => isStarted(progress.get(w.id))).length }
}

export const isStarted = (p: Progress | undefined) => (p?.startedAt ?? null) !== null

/** Часть, которую учим сейчас: первая, где есть неначатые слова. */
export const activePart = (parts: PartInfo[]): PartInfo | null => parts.find((p) => p.state !== 'done') ?? parts[0] ?? null

export interface Goal {
  target: Target
  folder: Folder | null
  /** Для папки: колода, до которой дошли. */
  view: DeckView
  part: PartInfo | null
}

/** Что продолжает кнопка «УЧИТЬ». Если выбранное удалили, берётся первая колода со словами. */
export async function currentGoal(s: Settings): Promise<Goal | null> {
  const t = s.current
  if (t?.kind === 'folder') {
    const folder = await getAlive('folder', t.id)
    if (folder) {
      const decks = byName((await allDecks()).filter((d) => d.folderId === folder.id))
      const views = (await Promise.all(decks.map(viewDeck))).filter((v) => v.words.length > 0)
      const view = views.find((v) => v.parts.some((p) => p.state !== 'done')) ?? views[0]
      if (view) return { target: t, folder, view, part: activePart(view.parts) }
    }
  } else if (t) {
    const deck = await getAlive('deck', t.id)
    if (deck) {
      const view = await viewDeck(deck)
      // Выбранная часть пройдена: дальше идёт вся колода
      const chosen = t.kind === 'part' ? view.parts.find((p) => p.number === t.part && p.state !== 'done') : undefined
      const target: Target = chosen ? t : { kind: 'deck', id: deck.id }
      if (view.words.length > 0) return { target, folder: null, view, part: chosen ?? activePart(view.parts) }
    }
  }
  for (const deck of byName(await allDecks())) {
    const view = await viewDeck(deck)
    if (view.words.length > 0) return { target: { kind: 'deck', id: deck.id }, folder: null, view, part: activePart(view.parts) }
  }
  return null
}

// ---------- Адреса ----------

/** Откуда брать слова. «Важные» не запоминаются как последнее выбранное. */
export type Source = Target | { kind: 'starred' }

const targetQuery = (t: Source) => t.kind === 'starred' ? 'vazhnye=1' : `${t.kind === 'folder' ? 'papka' : 'koloda'}=${t.id}${t.kind === 'part' ? `&chast=${t.part}` : ''}`

/** Урок с Главной: повторение из всех колод. */
export const HOME_LESSON = 'urok'
/** После перерыва: только несколько слов на повторение. Повторять нечего: столько же новых. */
export const SHORT_RUN = 'urok?korotko=1'
export const lessonUrl = (t: Source) => `urok?${targetQuery(t)}`
export const testUrl = (deckId: string, all: boolean) => `test?koloda=${deckId}&skolko=${all ? 'vse' : 20}`
export const reviewUrl = (deckId: string, triple: number) => `povtorenie?koloda=${deckId}&troyka=${triple}`
export const cardsUrl = (t: Source) => `ekzamen?${targetQuery(t)}`
export const examUrl = (deckIds: string[]) => `ekzamen?kolody=${deckIds.join(',')}`
export const mistakesUrl = (from: 'test' | 'review') => `oshibki?iz=${from}`

export const TODAY_RUN = 'ispravit'
export const HARD_RUN = 'povtorit-trudnye'
export const PHRASE_RUN = 'perevedi'

const KINDS: Record<string, RunKind> = {
  urok: 'lesson', test: 'test', povtorenie: 'review', ekzamen: 'exam', oshibki: 'mistakes',
  [TODAY_RUN]: 'today', [HARD_RUN]: 'hard', [PHRASE_RUN]: 'phrase',
}
const parse = (address: string) => {
  const [path = '', query = ''] = address.split('?')
  return { kind: KINDS[path], query: new URLSearchParams(query) }
}
export const kindOf = (address: string): RunKind | undefined => parse(address).kind

function targetOf(q: URLSearchParams): Source | null {
  if (q.has('vazhnye')) return { kind: 'starred' }
  const folder = q.get('papka')
  if (folder) return { kind: 'folder', id: folder }
  const id = q.get('koloda')
  if (!id) return null
  const part = Number(q.get('chast'))
  return part ? { kind: 'part', id, part } : { kind: 'deck', id }
}

// ---------- Слова источника ----------

/** Слова папки, колоды или части в том порядке, в каком их учат. */
async function wordsOf(t: Source, study: Study, mix = false): Promise<{ title: string; words: Word[] } | null> {
  const partOf = (w: Word) => study.progress.get(w.id)?.part ?? 1
  const inDeck = (deckId: string) => study.words.filter((w) => w.deckId === deckId).sort((a, b) => partOf(a) - partOf(b) || a.order - b.order)
  if (t.kind === 'starred') return { title: 'Важные слова', words: byName(await allDecks()).flatMap((d) => inDeck(d.id)).filter((w) => w.starred === 1) }
  if (t.kind === 'folder') {
    const folder = await getAlive('folder', t.id)
    if (!folder) return null
    const words = byName((await allDecks()).filter((d) => d.folderId === t.id)).flatMap((d) => inDeck(d.id))
    return { title: folder.name, words: mix ? shuffled(words) : words }
  }
  const deck = await getAlive('deck', t.id)
  if (!deck) return null
  const words = inDeck(deck.id)
  if (t.kind === 'deck') return { title: deck.name, words }
  const many = new Set(words.map(partOf)).size > 1
  return { title: many ? `${deck.name}, часть ${t.part}` : deck.name, words: words.filter((w) => partOf(w) === t.part) }
}

/** Новые слова источника: сначала те, что начали и не закончили. */
const freshOf = (words: Word[], study: Study) => {
  const fresh = words.filter((w) => {
    const p = study.progress.get(w.id)
    return p !== undefined && isFresh(p)
  })
  return [...fresh.filter((w) => isStarted(study.progress.get(w.id))), ...fresh.filter((w) => !isStarted(study.progress.get(w.id)))]
}

/** target null: урок с Главной. Повторение тогда из всех колод, новые из выбранного последним. */
async function lessonWords(target: Source | null, s: Settings, study: Study) {
  if (target) {
    const found = await wordsOf(target, study, s.folderOrder === 'mix')
    return found && { title: found.title, scope: new Set(found.words.map((w) => w.id)), fresh: freshOf(found.words, study), total: found.words.length }
  }
  const goal = await currentGoal(s)
  const chosen = goal ? ((await wordsOf(goal.target, study, s.folderOrder === 'mix'))?.words ?? []) : []
  const since = (w: Word) => study.progress.get(w.id)?.startedAt ?? 0
  const unfinished = freshOf(study.words, study).filter((w) => since(w) > 0).sort((a, b) => since(a) - since(b) || a.order - b.order)
  return { title: 'Урок', scope: null, fresh: [...new Set([...unfinished, ...freshOf(chosen, study)])], total: study.words.length }
}

export interface HomeState {
  plan: DayPlan
  goal: Goal | null
  /** Прерванный урок этого дня. */
  open: Run | null
  /** Сколько новых есть там, где учимся сейчас. */
  freshHere: number
  streak: number
  /** Сколько трудных слов. */
  hard: number
}

export async function homeState(s: Settings): Promise<HomeState> {
  const study = await loadStudy()
  const day = today()
  const row = await db.runs.get('lesson')
  return {
    plan: await dayPlan(day, s, study),
    goal: await currentGoal(s),
    open: row && !row.run.finished && row.run.day === day ? row.run : null,
    freshHere: (await lessonWords(null, s, study))?.fresh.length ?? 0,
    streak: await currentStreak(day),
    hard: hardWords(study).length,
  }
}

/** Слово, которое берётся вместо «Уже знаю». */
export async function nextFresh(run: Run): Promise<string | null> {
  const study = await loadStudy()
  const found = await lessonWords(targetOf(parse(run.address).query), await loadSettings(), study)
  return found?.fresh.find((w) => !run.learn.includes(w.id))?.id ?? null
}

// ---------- Начало занятия ----------

/** Почему учить нечего. */
export type Nothing =
  | { why: 'lost' | 'empty' }
  /** Норма новых на сегодня выполнена, повторять нечего. */
  | { why: 'enough' }
  | { why: 'overload'; target: Source | null }
  /** Практике нечего показать. */
  | { why: 'none'; title: string; text: string }
  /** Всё начато. next: ближайший день повторения. */
  | { why: 'waiting'; next: string | null; target: Source | null }

export async function startRun(address: string): Promise<{ run: Run } | { nothing: Nothing }> {
  const { kind, query } = parse(address)
  const s = await loadSettings()
  const study = await loadStudy()
  const ctx = contextOf(study.words)
  const day = today()
  const save = async (run: Run) => {
    await saveRun(run)
    return { run }
  }
  const lost = { nothing: { why: 'lost' as const } }
  const empty = { nothing: { why: 'empty' as const } }

  if (kind === 'lesson') {
    const target = targetOf(query)
    const found = await lessonWords(target, s, study)
    if (!found) return lost
    if (found.total === 0) return empty
    if (target && target.kind !== 'starred') await saveSetting('current', target)
    const plan = await dayPlan(day, s, study)
    const short = query.has('korotko') ? SHORT_LESSON : Infinity
    const repeats = plan.due.filter((id) => !found.scope || found.scope.has(id)).slice(0, Math.min(plan.repeats, short))
    const fresh = found.fresh.slice(0, short < Infinity && repeats.length > 0 ? 0 : Math.min(plan.fresh, short)).map((w) => w.id)
    if (repeats.length + fresh.length === 0) {
      if (plan.overload) return { nothing: { why: 'overload', target } }
      if (found.fresh.length > 0) return { nothing: { why: 'enough' } }
      const dues = study.words.flatMap((w) => ((!found.scope || found.scope.has(w.id)) && study.progress.get(w.id)?.due) || []).sort()
      return { nothing: { why: 'waiting', next: dues[0] ?? null, target } }
    }
    const list = repeats.map((id) => {
      const p = study.progress.get(id)!
      return { id, exercise: repeatExercise(p), check: p.known === 1 }
    })
    return save(startLesson({ key: address, day, address, title: short < Infinity ? 'Короткий урок' : found.title }, list, fresh, ctx))
  }

  const quiz = (id: RunKind, title: string, words: Word[]) =>
    save(startQuiz({ id, key: address, day, address, title }, words.map((w) => ({ id: w.id, canGap: w.example !== '' && w.place !== null })), ctx))
  const cards = (id: RunKind, title: string, words: Word[]) => save(startCards({ id, key: address, day, address, title }, shuffled(words).map((w) => w.id), ctx))

  if (kind === 'test') {
    const found = await wordsOf({ kind: 'deck', id: query.get('koloda') ?? '' }, study)
    if (!found) return lost
    if (found.words.length === 0) return empty
    const words = query.get('skolko') === 'vse' ? found.words : shuffled(found.words).slice(0, 20)
    return quiz('test', `Тест: ${found.title}`, words)
  }

  if (kind === 'review') {
    const deck = await getAlive('deck', query.get('koloda') ?? '')
    const last = Number(query.get('troyka')) * 3
    if (!deck) return lost
    const words = study.words.filter((w) => {
      const part = study.progress.get(w.id)?.part ?? 1
      return w.deckId === deck.id && part > last - 3 && part <= last
    })
    if (words.length === 0) return empty
    return quiz('review', `Повторение: ${deck.name}, части ${last - 2}–${last}`, words)
  }

  if (kind === 'mistakes') {
    const from = await db.runs.get(query.get('iz') === 'review' ? 'review' : 'test')
    const wrong = new Set(from?.run.wrong)
    const words = study.words.filter((w) => wrong.has(w.id))
    return words.length === 0 ? empty : cards('mistakes', 'Повторить ошибки', words)
  }

  const start = (id: RunKind, title: string) => ({ id, key: address, day, address, title })
  const none = (title: string, text: string) => ({ nothing: { why: 'none' as const, title, text } })
  /** Упражнение по ступени слова, пока не ответят верно. */
  const loop = (id: RunKind, title: string, words: Word[]) =>
    save(
      startLoop(
        start(id, title),
        shuffled(words).map((w) => {
          const p = study.progress.get(w.id)!
          return { id: w.id, t: isFresh(p) ? 'choice' : repeatExercise(p) }
        }),
        ctx,
      ),
    )

  if (kind === 'today') {
    const words = (await todayMistakes(day, study)).filter((m) => !m.fixed).map((m) => m.word)
    return words.length === 0 ? none('Ошибки дня', 'Исправлять сейчас нечего.') : loop('today', 'Ошибки дня', words)
  }
  if (kind === 'hard') {
    const words = hardWords(study).map((h) => h.word)
    return words.length === 0 ? none('Трудные слова', 'Трудных слов сейчас нет.') : loop('hard', 'Трудные слова', words)
  }
  if (kind === 'phrase') {
    const words = shuffled(startedWords(study).filter(canBuild)).slice(0, 10)
    return words.length === 0
      ? none('Переведи предложение', 'Пока нет подходящих предложений. Нужны начатые слова, у которых есть пример с переводом, и в примере не меньше трёх слов.')
      : save(startPhrases(start('phrase', 'Переведи предложение'), words.map((w) => w.id), ctx))
  }

  const target = targetOf(query)
  if (target) {
    const found = await wordsOf(target, study)
    if (!found) return lost
    return found.words.length === 0 ? empty : cards('exam', found.title, found.words)
  }
  const ids = new Set((query.get('kolody') ?? '').split(',').filter(Boolean))
  const words = study.words.filter((w) => ids.has(w.deckId))
  return words.length === 0 ? empty : cards('exam', 'Перед экзаменом', words)
}

// ---------- Что предложить дальше ----------

export interface Offers {
  deck: Deck
  /** Тройка частей, которую пора повторить: 1 это части 1–3. */
  triple: number | null
  /** Колода пройдена, а теста после этого не было. */
  test: boolean
}

export function offersOf(v: DeckView): Offers {
  const passed = (p: PartInfo) =>
    v.words.every((w) => {
      if (w.paused) return true
      const m = v.progress.get(w.id)
      return (m?.part ?? 1) !== p.number || (m !== undefined && !isFresh(m))
    })
  const triples = Math.floor(v.parts.length / 3)
  const ready = Array.from({ length: triples }, (_, i) => i + 1).find(
    (n) => !v.deck.reviewed.includes(n) && v.parts.slice(n * 3 - 3, n * 3).every(passed),
  )
  return { deck: v.deck, triple: ready ?? null, test: v.words.length > v.deck.tested && v.parts.every(passed) }
}

/** Предложения по колодам, слова которых только что учили. */
export async function offersAfter(run: Run): Promise<Offers[]> {
  const words = await db.words.bulkGet(run.learned)
  const decks = await db.decks.bulkGet([...new Set(words.flatMap((w) => (w && !w.deleted ? [w.deckId] : [])))])
  const out: Offers[] = []
  for (const d of decks) if (d && !d.deleted) out.push(offersOf(await viewDeck(d)))
  return out.filter((o) => o.triple !== null || o.test)
}

/** Тест или общее повторение пройдены: больше их не предлагаем. */
export async function markPassed(run: Run): Promise<void> {
  const { query } = parse(run.address)
  const deck = await getAlive('deck', query.get('koloda') ?? '')
  if (!deck) return
  if (run.id === 'test') await db.decks.update(deck.id, { tested: (await deckWords(deck.id)).length, updatedAt: Date.now() })
  const triple = Number(query.get('troyka'))
  if (run.id === 'review' && triple && !deck.reviewed.includes(triple)) {
    await db.decks.update(deck.id, { reviewed: [...deck.reviewed, triple], updatedAt: Date.now() })
  }
}
