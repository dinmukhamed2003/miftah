import { randomText } from '../../supabase/functions/_shared/code.ts'
import { readAccount } from '../db/base.ts'
import { db, type Deck } from '../db/schema.ts'
import { addSharedDeck, deckWords, type SharedWord } from '../db/store.ts'
import type { WordType } from '../rules/columns.ts'
import { call } from './account.ts'
import { server } from './client.ts'
import { BUCKET } from './sync.ts'
import { NO_NET, Trouble } from './trouble.ts'

/** Снимок колоды: сами слова без прогресса, ⭐, отложенных отметок и своих предложений. */

export interface Share {
  code: string
  words: number
  created_at: string
}

export const linkOf = (code: string) => `${window.location.origin}${import.meta.env.BASE_URL}#/kod/${code}`

const TEXTS = ['ar', 'ru', 'plural', 'present', 'masdar', 'example', 'exampleRu'] as const

export async function sharesOf(deckId: string): Promise<Share[]> {
  const { data, error } = await (await server()).from('shares').select('code,words,created_at').eq('deck_id', deckId).order('created_at', { ascending: false })
  if (error) throw new Trouble(NO_NET)
  return data as Share[]
}

const filesOf = (code: string) => `share-${code}-`

async function dropFiles(code: string): Promise<void> {
  const { id } = readAccount()!
  const files = (await server()).storage.from(BUCKET)
  const { data } = await files.list(id, { search: filesOf(code), limit: 1000 })
  if (data && data.length > 0) await files.remove(data.map((f) => `${id}/${f.name}`))
}

export async function makeShare(deck: Deck): Promise<void> {
  const { id } = readAccount()!
  const c = await server()
  const code = randomText()
  const list = await deckWords(deck.id)
  const images = await db.pictures.bulkGet(list.filter((w) => w.hasImage).map((w) => w.id))
  const words: Record<string, unknown>[] = []
  try {
    for (const w of list) {
      const image = images.find((p) => p?.id === w.id && !p.deleted && p.data.byteLength > 0)
      const picture: string | undefined = image && `${id}/${filesOf(code)}${words.length}`
      if (image) {
        const { error } = await c.storage.from(BUCKET).upload(picture!, image.data, { contentType: image.mime })
        if (error) throw new Trouble(NO_NET)
      }
      words.push({ ...Object.fromEntries(TEXTS.map((k) => [k, w[k]])), type: w.type, place: w.place, ...(picture ? { picture } : {}) })
    }
    const { error } = await c.from('shares').insert({ code, deck_id: deck.id, name: deck.name, words: words.length, data: { words } })
    if (error) throw new Trouble(NO_NET)
  } catch (e) {
    await dropFiles(code).catch(() => null)
    throw e
  }
}

export async function stopShare(code: string): Promise<void> {
  const { error } = await (await server()).from('shares').delete().eq('code', code)
  if (error) throw new Trouble(NO_NET)
  await dropFiles(code).catch(() => null)
}

export interface Found {
  name: string
  words: (Omit<SharedWord, 'image'> & { link: string | null })[]
}

/** Снимок составлял чужой телефон: берём только то, что ожидаем, и нужного вида. */
export function readShare(reply: unknown): Found {
  const { name, data, pictures } = (reply ?? {}) as { name?: unknown; data?: { words?: unknown }; pictures?: Record<string, string> }
  const list = Array.isArray(data?.words) ? (data.words as Record<string, unknown>[]) : []
  const words = list.flatMap((w) => {
    const text = Object.fromEntries(TEXTS.map((k) => [k, typeof w?.[k] === 'string' ? (w[k] as string).slice(0, 2000) : ''])) as Record<(typeof TEXTS)[number], string>
    if (!text.ar || !text.ru) return []
    const type = (['ism', 'fil', 'harf'] as WordType[]).find((t) => t === w.type) ?? null
    const link = typeof w.picture === 'string' ? (pictures?.[w.picture] ?? null) : null
    return [{ ...text, type, place: Number.isInteger(w.place) ? (w.place as number) : null, link }]
  })
  if (typeof name !== 'string' || words.length === 0) throw new Trouble('В этой колоде нет слов.')
  return { name: name.slice(0, 80), words }
}

export const findShare = async (code: string): Promise<Found> => readShare(await call('account', { do: 'take', code }))

/** Скачивает картинки и кладёт колоду. Возвращает, сколько картинок не скачалось. */
export async function takeShare(found: Found): Promise<{ deckId: string; lost: number }> {
  let lost = 0
  const list: SharedWord[] = []
  for (const { link, ...w } of found.words) {
    let image: SharedWord['image'] = null
    if (link) {
      const r = await fetch(link).catch(() => null)
      const mime = r?.headers.get('content-type') ?? ''
      if (r?.ok && mime.startsWith('image/')) image = { data: await r.arrayBuffer(), mime }
      else lost++
    }
    list.push({ ...w, image })
  }
  return { deckId: await addSharedDeck(found.name, list), lost }
}
