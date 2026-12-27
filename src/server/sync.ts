import type { SupabaseClient } from '@supabase/supabase-js'
import { fromServer, outboxRow, SHARED_SETTINGS } from '../db/outbox.ts'
import type { MiftahDb, OutboxRow, Picture } from '../db/schema.ts'
import { KINDS, wins, type Kind, type Version } from '../rules/merge.ts'

/** Обмен телефона с сервером: сначала забрать новое, потом отправить своё. Телефон всегда главный источник для экрана. */

const PAGE = 500
export const BUCKET = 'pictures'
const CURSOR = 'cursor'
const PICTURE = 'picture|'

export interface ServerRow {
  kind: Kind
  id: string
  life: number
  updated_at: number
  deleted: 0 | 1
  data: Record<string, unknown>
  seq: number
}

type LocalRow = Version & Record<string, unknown>

/** Вход больше не действует: нужно войти заново. */
export class NeedLogin extends Error {}

const authProblem = (e: { code?: string; status?: number }) => e.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303'

// ---------- Вид записи на телефоне и на сервере ----------

function toServer(uid: string, kind: Kind, id: string, row: LocalRow, path?: string): Omit<ServerRow, 'seq'> & { user_id: string } {
  const { id: _, key: __, updatedAt, deleted = 0, life = 0, data: ___, ...rest } = row
  return { user_id: uid, kind, id, life, updated_at: updatedAt, deleted, data: deleted ? {} : path ? { ...rest, path } : rest }
}

const versionOf = (r: ServerRow): Version => ({ life: r.life, updatedAt: r.updated_at, deleted: r.deleted })
const same = (a: Version, b: Version) => (a.life ?? 0) === (b.life ?? 0) && a.updatedAt === b.updatedAt && a.deleted === b.deleted

function toLocal(r: ServerRow, old: LocalRow | undefined): LocalRow {
  const stamp = { updatedAt: r.updated_at, ...(r.life ? { life: r.life } : {}) }
  if (r.kind === 'settings') return { key: r.id, value: r.data.value, ...stamp } as unknown as LocalRow
  const base = r.deleted ? { ...old, ...(r.kind === 'sentences' ? { text: '' } : {}) } : r.data
  const { path: _, ...fields } = base as Record<string, unknown>
  const bytes = r.kind === 'pictures' ? { data: (!r.deleted && old?.data) || new ArrayBuffer(0) } : {}
  return { ...fields, ...bytes, id: r.id, ...stamp, deleted: r.deleted } as LocalRow
}

/** Личный рекорд спринта с двух телефонов: берём лучший. */
function bestRecords(remote: unknown, local: unknown): Record<string, number> | null {
  const [a, b] = [(remote ?? {}) as Record<string, number>, (local ?? {}) as Record<string, number>]
  const best = Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, Math.max(a[k] ?? 0, b[k] ?? 0)]))
  return Object.keys(best).some((k) => best[k]! > (a[k] ?? 0)) ? best : null
}

// ---------- Забрать новое ----------

/** Кладёт записи сервера в телефон вместе с номером последней: прервётся посередине, продолжит с того же места. */
export async function applyRows(db: MiftahDb, rows: ServerRow[]): Promise<void> {
  const cursor = rows.at(-1)!.seq
  await db.transaction('rw', [...KINDS.map((k) => db.table(k)), db.outbox, db.sync], async () => {
    fromServer()
    for (const kind of KINDS) {
      const list = rows.filter((r) => r.kind === kind && (kind !== 'settings' || SHARED_SETTINGS.has(r.id)))
      if (list.length === 0) continue
      const ids = list.map((r) => r.id)
      const [locals, unsent] = await Promise.all([db.table<LocalRow>(kind).bulkGet(ids), db.outbox.bulkGet(ids.map((id) => `${kind}|${id}`))])
      const put: LocalRow[] = []
      const sent: string[] = []
      const mine: OutboxRow[] = []
      const wanted: { key: string; value: unknown }[] = []
      list.forEach((r, i) => {
        const [old, waits] = [locals[i], unsent[i]]
        if (!old && r.deleted) return
        if (old) old.deleted ??= 0
        if (kind === 'settings' && r.id === 'records') {
          const best = bestRecords(r.data.value, old?.value)
          if (best) {
            put.push({ key: r.id, value: best, updatedAt: Date.now() } as unknown as LocalRow)
            mine.push(outboxRow(kind, r.id))
            return
          }
        } else if (old && waits && !wins(kind, versionOf(r), old)) return
        if (waits) sent.push(waits.key)
        if (old && same(versionOf(r), old)) return
        const next = toLocal(r, old)
        put.push(next)
        if (kind === 'pictures') wanted.push({ key: PICTURE + r.id, value: r.deleted ? null : r.data.path })
      })
      await db.table(kind).bulkPut(put)
      await db.outbox.bulkDelete(sent)
      await db.outbox.bulkPut(mine)
      await db.sync.bulkPut(wanted)
    }
    await db.sync.put({ key: CURSOR, value: cursor })
  })
}

const SKIPPED = 'skipped'
/** Настройки, о которых прежняя версия приложения не знала. Если они пришли раньше обновления, она их пропустила. */
const NEW_SETTINGS = ['reminders']

/** Один раз после обновления забирает пропущенное. */
export async function pullSkipped(db: MiftahDb, c: SupabaseClient): Promise<void> {
  if (((await db.sync.get(SKIPPED))?.value as string | undefined) === NEW_SETTINGS.join()) return
  for (const key of NEW_SETTINGS) {
    const { data, error } = await c.from('records').select('data,updated_at,deleted').eq('kind', 'settings').eq('id', key).limit(1)
    if (error) throw new Error(error.message)
    const row = data[0] as Pick<ServerRow, 'data' | 'updated_at' | 'deleted'> | undefined
    await db.transaction('rw', [db.settings, db.outbox], async () => {
      fromServer()
      if (row && !row.deleted && !(await db.settings.get(key))) await db.settings.put({ key, value: row.data.value, updatedAt: row.updated_at })
    })
  }
  await db.sync.put({ key: SKIPPED, value: NEW_SETTINGS.join() })
}

async function pull(db: MiftahDb, c: SupabaseClient): Promise<void> {
  for (;;) {
    const after = ((await db.sync.get(CURSOR))?.value as number | undefined) ?? 0
    const { data, error, status } = await c.from('records').select('kind,id,life,updated_at,deleted,data,seq').gt('seq', after).order('seq').limit(PAGE)
    if (error) throw authProblem({ ...error, status }) ? new NeedLogin() : new Error(error.message)
    if (data.length > 0) await applyRows(db, data as ServerRow[])
    if (data.length < PAGE) break
  }
  await reviveDecks(db)
  await loadPictures(db, c)
}

/**
 * На одном телефоне колоду удалили, а на другом без интернета успели добавить в неё слово.
 * Новое слово не теряем: колода возвращается, но только с ним.
 */
async function reviveDecks(db: MiftahDb): Promise<void> {
  await db.transaction('rw', [db.words, db.decks], async () => {
    const gone = new Map((await db.decks.toArray()).filter((d) => d.deleted).map((d) => [d.id, d]))
    if (gone.size === 0) return
    const alive = new Set((await db.words.where('deckId').anyOf([...gone.keys()]).toArray()).filter((w) => !w.deleted).map((w) => w.deckId))
    const now = Date.now()
    await db.decks.bulkPut([...alive].map((id) => ({ ...gone.get(id)!, deleted: 0 as const, life: now, updatedAt: now })))
  })
}

async function loadPictures(db: MiftahDb, c: SupabaseClient): Promise<void> {
  for (const { key, value } of await db.sync.where('key').startsWith(PICTURE).toArray()) {
    const id = key.slice(PICTURE.length)
    let bytes: ArrayBuffer | null = null
    if (typeof value === 'string') {
      const { data, error } = await c.storage.from(BUCKET).download(value)
      // Не скачалась сейчас: попробуем в следующий раз. Слова из-за картинки не ждут
      if (error) continue
      bytes = await data.arrayBuffer()
    }
    await db.transaction('rw', [db.pictures, db.sync, db.outbox], async () => {
      fromServer()
      const still = (await db.sync.get(key))?.value === value
      if (!still) return
      if (bytes && !(await db.outbox.get(`pictures|${id}`))) await db.pictures.update(id, { data: bytes })
      await db.sync.delete(key)
    })
  }
}

// ---------- Отправить своё ----------

/** Сначала колоды, потом слова. А удалённые колоды последними: иначе другой телефон увидит слова без колоды. */
const ORDER: Kind[] = ['folders', 'decks', 'words', 'progress', 'pictures', 'sentences', 'answers', 'days', 'settings']

async function sendPicture(c: SupabaseClient, uid: string, p: Picture): Promise<string | null> {
  if (p.deleted) return null
  const path = `${uid}/${p.id}-${p.updatedAt}`
  const { error } = await c.storage.from(BUCKET).upload(path, p.data, { contentType: p.mime, upsert: true })
  if (error) throw new Error(error.message)
  return path
}

/** Прежние файлы картинки больше не нужны. Не удалились: не страшно, их уберёт следующая замена. */
async function dropOldFiles(c: SupabaseClient, uid: string, id: string, keep: string | null): Promise<void> {
  const { data } = await c.storage.from(BUCKET).list(uid, { search: `${id}-` })
  const old = (data ?? []).map((f) => `${uid}/${f.name}`).filter((p) => p !== keep)
  if (old.length > 0) await c.storage.from(BUCKET).remove(old)
}

async function push(db: MiftahDb, c: SupabaseClient, uid: string): Promise<void> {
  const waiting = (await db.outbox.toArray()).filter((o) => !o.refused)
  const rows: { out: OutboxRow; row: ReturnType<typeof toServer> }[] = []
  let trouble: Error | null = null
  for (const kind of ORDER) {
    const outs = waiting.filter((o) => o.kind === kind)
    const locals = await db.table<LocalRow>(kind).bulkGet(outs.map((o) => o.id))
    for (const [i, out] of outs.entries()) {
      const row = locals[i]
      if (!row) {
        await db.outbox.delete(out.key)
        continue
      }
      let path: string | null = null
      if (kind === 'pictures') {
        try {
          path = await sendPicture(c, uid, row as unknown as Picture)
        } catch (e) {
          trouble = e as Error
          continue
        }
      }
      rows.push({ out, row: toServer(uid, kind, out.id, row, path ?? undefined) })
    }
  }
  const last = (r: (typeof rows)[number]) => (r.row.deleted && (r.out.kind === 'decks' || r.out.kind === 'folders') ? 1 : 0)
  rows.sort((a, b) => last(a) - last(b))

  const send = async (batch: typeof rows): Promise<void> => {
    const { error, status } = await c.from('records').upsert(batch.map((b) => b.row), { onConflict: 'user_id,kind,id' })
    if (error) {
      if (authProblem({ ...error, status })) throw new NeedLogin()
      // Сервер отверг пачку: ищем виноватую запись, чтобы она не держала остальные
      if (status !== 400) throw new Error(error.message)
      if (batch.length === 1) {
        console.error(error, batch[0]!.out.key)
        await db.outbox.update(batch[0]!.out.key, { refused: 1 })
        return
      }
      const half = batch.length >> 1
      await send(batch.slice(0, half))
      return send(batch.slice(half))
    }
    await db.transaction('rw', db.outbox, async () => {
      const now = await db.outbox.bulkGet(batch.map((b) => b.out.key))
      // Запись, которую успели изменить во время отправки, остаётся в списке
      await db.outbox.bulkDelete(batch.filter((b, i) => now[i]?.mark === b.out.mark).map((b) => b.out.key))
    })
    for (const b of batch) if (b.out.kind === 'pictures') await dropOldFiles(c, uid, b.out.id, (b.row.data.path as string) ?? null)
  }
  for (let i = 0; i < rows.length; i += PAGE) await send(rows.slice(i, i + PAGE))
  if (trouble) throw trouble
}

/** Один полный обмен. Бросает ошибку, если интернета нет: тогда всё останется в списке до следующего раза. */
export async function exchange(db: MiftahDb, c: SupabaseClient, uid: string): Promise<void> {
  await pull(db, c)
  await push(db, c, uid)
}

/** Первый вход на телефоне, где уже есть слова: отправить нужно всё. */
export async function markAll(db: MiftahDb): Promise<void> {
  await db.transaction('rw', [...KINDS.map((k) => db.table(k)), db.outbox], async () => {
    for (const kind of KINDS) {
      const keys = (await db.table(kind).toCollection().primaryKeys()) as string[]
      await db.outbox.bulkPut(keys.filter((k) => kind !== 'settings' || SHARED_SETTINGS.has(k)).map((k) => outboxRow(kind, k)))
    }
  })
}
