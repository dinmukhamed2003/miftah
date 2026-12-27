import { allDecks, deckWords, getAlive, progressOf } from './db/store.ts'
import type { Deck, Folder, Progress, Word } from './db/schema.ts'
import type { Settings, Target } from './db/settings.ts'
import { byName } from './rules/names.ts'
import { describeParts, type PartInfo } from './rules/parts.ts'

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
    words.map((w) => ({ id: w.id, part: progress.get(w.id)?.part ?? null, started: isStarted(progress.get(w.id)) })),
  )
  return { deck, words, progress, parts, started: parts.reduce((n, p) => n + p.started, 0) }
}

export const isStarted = (p: Progress | undefined) => (p?.startedAt ?? null) !== null

/** Часть, которую учим сейчас: первая, где есть неначатые слова. */
export const activePart = (parts: PartInfo[]): PartInfo | null => parts.find((p) => p.state !== 'done') ?? parts[0] ?? null

export interface Goal {
  target: Target
  title: string
  folder: Folder | null
  /** Для папки: колода, до которой дошли. */
  view: DeckView | null
  part: PartInfo | null
}

/** Что откроет кнопка «УЧИТЬ». Если выбранное удалили, берётся первая колода со словами. */
export async function currentGoal(s: Settings): Promise<Goal | null> {
  const t = s.current
  if (t?.kind === 'folder') {
    const folder = await getAlive('folder', t.id)
    if (folder) {
      const decks = byName((await allDecks()).filter((d) => d.folderId === folder.id))
      const views = (await Promise.all(decks.map(viewDeck))).filter((v) => v.words.length > 0)
      const view = views.find((v) => v.started < v.words.length) ?? views[0] ?? null
      if (view) return { target: t, title: folder.name, folder, view, part: activePart(view.parts) }
    }
  } else if (t) {
    const deck = await getAlive('deck', t.id)
    if (deck) {
      const view = await viewDeck(deck)
      if (view.words.length > 0) {
        const chosen = t.kind === 'part' ? view.parts.find((p) => p.number === t.part) : undefined
        return { target: t, title: deck.name, folder: null, view, part: chosen ?? activePart(view.parts) }
      }
    }
  }
  for (const deck of byName(await allDecks())) {
    const view = await viewDeck(deck)
    if (view.words.length > 0) return { target: { kind: 'deck', id: deck.id }, title: deck.name, folder: null, view, part: activePart(view.parts) }
  }
  return null
}

/** Адрес просмотра карточек. */
export const cardsUrl = (t: Target) => `karty?${t.kind === 'folder' ? 'papka' : 'koloda'}=${t.id}${t.kind === 'part' ? `&chast=${t.part}` : ''}`

/** Слова для просмотра, по порядку. */
export async function wordsToView(query: URLSearchParams, mix: boolean): Promise<{ title: string; words: Word[]; target: Target } | null> {
  const folderId = query.get('papka')
  if (folderId) {
    const folder = await getAlive('folder', folderId)
    if (!folder) return null
    const words: Word[] = []
    for (const d of byName((await allDecks()).filter((d) => d.folderId === folderId))) words.push(...(await deckWords(d.id)))
    if (mix) shuffle(words)
    return { title: folder.name, words, target: { kind: 'folder', id: folderId } }
  }
  const deck = await getAlive('deck', query.get('koloda') ?? '')
  if (!deck) return null
  const view = await viewDeck(deck)
  const part = Number(query.get('chast')) || null
  if (part === null) return { title: deck.name, words: view.words, target: { kind: 'deck', id: deck.id } }
  return {
    title: view.parts.length > 1 ? `${deck.name}, часть ${part}` : deck.name,
    words: view.words.filter((w) => (view.progress.get(w.id)?.part ?? 1) === part),
    target: { kind: 'part', id: deck.id, part },
  }
}

function shuffle<T>(list: T[]): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j]!, list[i]!]
  }
}
