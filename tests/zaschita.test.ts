import { beforeAll, describe, expect, it } from 'vitest'
import { KINDS, wins, type Kind, type Version } from '../src/rules/merge.ts'
import { startPg, type Pg, type Role } from './server/pg.ts'

/** Проверка защиты из раздела 17.2: два человека, посторонний и файлы таблиц, которые уходят на сервер. */
let db: Pg
let anna: string
let boris: string

const DENIED = /permission denied|row-level security/

beforeAll(async () => {
  db = await startPg()
  anna = await db.addUser('anna@example.com', 'Анна')
  boris = await db.addUser('boris@example.com', 'Борис')
  for (const kind of KINDS) await put(anna, kind, 'a1', { text: `${kind} Анны` })
  await db.as('authenticated', anna, `insert into storage.objects (bucket_id, name) values ('pictures', $1)`, [`${anna}/w1-1`])
  await db.as('authenticated', anna, `insert into public.shares (code, deck_id, name, words, data) values ('ABCDEFGH2345', 'd1', 'Колода', 1, '{}')`)
}, 60_000)

const put = (uid: string, kind: string, id: string, data: object, v: Partial<Version> = {}) =>
  db.as('authenticated', uid,
    `insert into public.records (kind, id, life, updated_at, deleted, data) values ($1, $2, $3, $4, $5, $6)
     on conflict (user_id, kind, id) do update set life = excluded.life, updated_at = excluded.updated_at, deleted = excluded.deleted, data = excluded.data returning seq`,
    [kind, id, v.life ?? 0, v.updatedAt ?? 1000, v.deleted ?? 0, data])

const fails = (role: Role, uid: string | null, sql: string, params: unknown[] = []) => expect(db.as(role, uid, sql, params), sql).rejects.toThrow(DENIED)

describe('Второй человек не достаёт до данных первого', () => {
  it.each(KINDS)('%s: ни прочитать, ни изменить, ни удалить', async (kind) => {
    expect(await db.as('authenticated', boris, `select * from public.records where kind = $1`, [kind])).toEqual([])
    expect(await db.as('authenticated', boris, `update public.records set data = '{"x":1}' where kind = $1`, [kind])).toEqual([])
    expect(await db.as('authenticated', boris, `delete from public.records where user_id = $1 and kind = $2`, [anna, kind])).toEqual([])
    const [row] = await db.as<{ data: { text: string } }>('authenticated', anna, `select data from public.records where kind = $1`, [kind])
    expect(row!.data.text).toBe(`${kind} Анны`)
  })
  it('нельзя записать от чужого имени и нельзя подарить свою запись', async () => {
    await fails('authenticated', boris, `insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'words', 'b1', 1, '{}')`, [anna])
    await fails('authenticated', boris, `insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'words', 'a1', 9e12, '{}') on conflict (user_id, kind, id) do update set data = '{}'`, [anna])
    await put(boris, 'words', 'b1', { text: 'слово Бориса' })
    await fails('authenticated', boris, `update public.records set user_id = $1, data = '{"n":5}' where id = 'b1'`, [anna])
  })
  it('картинки: чужая папка закрыта', async () => {
    const his = `${anna}/w1-1`
    expect(await db.as('authenticated', boris, `select * from storage.objects`)).toEqual([])
    expect(await db.as('authenticated', boris, `update storage.objects set name = $1`, [`${boris}/x`])).toEqual([])
    expect(await db.as('authenticated', boris, `delete from storage.objects where name = $1`, [his])).toEqual([])
    await fails('authenticated', boris, `insert into storage.objects (bucket_id, name) values ('pictures', $1)`, [`${anna}/evil`])
    await fails('authenticated', boris, `insert into storage.objects (bucket_id, name) values ('pictures', 'evil')`)
    expect(await db.as('authenticated', anna, `select name from storage.objects`)).toEqual([{ name: his }])
    expect((await db.pg.query(`select public from storage.buckets where id = 'pictures'`)).rows).toEqual([{ public: false }])
  })
  it('список чужих кодов не виден, чужой код не отключить, снимок не изменить', async () => {
    expect(await db.as('authenticated', boris, `select * from public.shares`)).toEqual([])
    expect(await db.as('authenticated', boris, `delete from public.shares where code = 'ABCDEFGH2345'`)).toEqual([])
    await fails('authenticated', boris, `insert into public.shares (code, user_id, deck_id, name, words, data) values ('ABCDEFGH2346', $1, 'd', 'К', 1, '{}')`, [anna])
    await fails('authenticated', anna, `update public.shares set name = 'Другая'`)
    expect(await db.as('authenticated', anna, `select code from public.shares`)).toEqual([{ code: 'ABCDEFGH2345' }])
  })
  it('имена и права: виден только свой профиль, владельцем себя не сделать', async () => {
    expect(await db.as('authenticated', boris, `select name, is_owner from public.profiles`)).toEqual([{ name: 'Борис', is_owner: false }])
    expect(await db.as('authenticated', anna, `select name, is_owner from public.profiles`)).toEqual([{ name: 'Анна', is_owner: true }])
    await fails('authenticated', boris, `update public.profiles set is_owner = true where id = $1`, [boris])
    await fails('authenticated', boris, `update public.profiles set must_change_password = false`)
    await fails('authenticated', boris, `insert into public.profiles (id) values ($1)`, [boris])
    await fails('authenticated', boris, `delete from public.profiles`)
    expect(await db.as('authenticated', boris, `update public.profiles set name = 'Взлом' where id = $1`, [anna])).toEqual([])
    expect(await db.as('authenticated', boris, `update public.profiles set name = 'Боря' where id = $1`, [boris])).toHaveLength(1)
  })
  it('код приглашения и счёт попыток видит только сервер', async () => {
    for (const uid of [anna, boris]) {
      for (const table of ['invite', 'attempts']) await fails('authenticated', uid, `select * from public.${table}`)
      await fails('authenticated', uid, `select public.attempt_allowed('x', 1, 1)`)
      await fails('authenticated', uid, `select private.on_record()`)
    }
    expect((await db.as<{ code: string }>('service_role', null, `select code from public.invite`))[0]!.code).toMatch(/^[2-9A-HJ-NP-Z]{12}$/)
  })
})

describe('Незарегистрированный не может ничего', () => {
  const tables = ['records', 'profiles', 'shares', 'invite', 'phones', 'attempts']
  it.each(tables)('%s', async (t) => {
    await fails('anon', null, `select * from public.${t}`)
    await fails('anon', null, `delete from public.${t}`)
    await fails('anon', null, `insert into public.${t} default values`)
  })
  it('картинки', async () => {
    expect(await db.as('anon', null, `select * from storage.objects`)).toEqual([])
    expect(await db.as('anon', null, `delete from storage.objects`)).toEqual([])
    await fails('anon', null, `insert into storage.objects (bucket_id, name) values ('pictures', $1)`, [`${anna}/x`])
  })
  it('пропуск без имени человека не открывает ничего', async () => {
    for (const t of ['records', 'profiles', 'shares']) expect(await db.as('authenticated', null, `select * from public.${t}`)).toEqual([])
  })
  it('на каждой таблице включена защита строк, лишних прав у anon нет', async () => {
    const all = await db.pg.query<{ relname: string; relrowsecurity: boolean; open: boolean }>(
      `select relname, relrowsecurity, has_table_privilege('anon', oid, 'select, insert, update, delete, truncate, references, trigger') as open
       from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm', 'p') order by 1`)
    expect(all.rows).toEqual([...tables].sort().map((relname) => ({ relname, relrowsecurity: true, open: false })))
  })
})

describe('Кто прав, если изменили на двух телефонах', () => {
  const read = async (kind: Kind, id: string) =>
    (await db.as<{ data: { n: number }; deleted: number; seq: string }>('authenticated', boris, `select data, deleted, seq from public.records where kind = $1 and id = $2`, [kind, id]))[0]!

  it('побеждает более позднее изменение, опоздавшее не портит', async () => {
    await put(boris, 'words', 'm1', { n: 1 }, { updatedAt: 100 })
    await put(boris, 'words', 'm1', { n: 2 }, { updatedAt: 300 })
    const before = await read('words', 'm1')
    expect(await put(boris, 'words', 'm1', { n: 3 }, { updatedAt: 200 })).toEqual([])
    expect(await read('words', 'm1')).toEqual(before)
  })
  it('удалённое слово не воскресает, даже если его правили позже', async () => {
    await put(boris, 'words', 'm2', { n: 1 }, { updatedAt: 100 })
    await put(boris, 'words', 'm2', {}, { updatedAt: 200, deleted: 1 })
    await put(boris, 'words', 'm2', { n: 2 }, { updatedAt: 300 })
    expect((await read('words', 'm2')).deleted).toBe(1)
    // Но возвращается, если человек сам восстановил копию
    await put(boris, 'words', 'm2', { n: 3 }, { updatedAt: 250, life: 250 })
    expect(await read('words', 'm2')).toMatchObject({ deleted: 0, data: { n: 3 } })
  })
  it('дата из будущего не побеждает навсегда', async () => {
    await put(boris, 'words', 'm3', { n: 1 }, { updatedAt: Date.now() + 1e10 })
    await put(boris, 'words', 'm3', { n: 2 }, { updatedAt: Date.now() + 61_000 + 2000 })
    expect((await read('words', 'm3')).data.n).toBe(2)
  })
  it('у каждого изменения свой номер, и он растёт', async () => {
    await put(boris, 'answers', 'q1', { n: 1 })
    const a = Number((await read('answers', 'q1')).seq)
    await put(boris, 'answers', 'q2', { n: 1 })
    expect(Number((await read('answers', 'q2')).seq)).toBeGreaterThan(a)
  })
  it('телефон и сервер решают одинаково', async () => {
    const versions: Version[] = [0, 7].flatMap((life) => [0, 1].flatMap((deleted) => [100, 200].map((updatedAt) => ({ life, deleted: deleted as 0 | 1, updatedAt }))))
    let n = 0
    for (const kind of ['words', 'days', 'settings'] as const) {
      for (const old of versions) {
        for (const next of versions) {
          const id = `v${n++}`
          await put(boris, kind, id, { n: 1 }, old)
          const taken = (await put(boris, kind, id, { n: 2 }, next)).length === 1
          expect(taken, `${kind} ${JSON.stringify({ old, next })}`).toBe(wins(kind, next, old))
        }
      }
    }
  })
})

describe('Счёт попыток', () => {
  const tryIt = async (key: string, limit = 3, total = 5) => (await db.as<{ ok: boolean }>('service_role', null, `select public.attempt_allowed($1, $2, $3) as ok`, [key, limit, total]))[0]!.ok
  it('после предела на один адрес отказ, другой адрес может, пока не вышел общий предел', async () => {
    expect([await tryIt('join:1'), await tryIt('join:1'), await tryIt('join:1'), await tryIt('join:1')]).toEqual([true, true, true, false])
    expect([await tryIt('join:2'), await tryIt('join:2'), await tryIt('join:3')]).toEqual([true, true, false])
    expect(await tryIt('take:1')).toBe(true)
    await db.pg.query(`update public.attempts set at = now() - interval '61 minutes'`)
    expect(await tryIt('join:1')).toBe(true)
  })
})

it('удалили человека: его записи, коды и имя исчезли, чужие на месте', async () => {
  const uid = await db.addUser('gost@example.com', 'Гость')
  await put(uid, 'words', 'g1', {})
  await db.pg.query(`delete from auth.users where id = $1`, [uid])
  for (const [t, c] of [['records', 'user_id'], ['profiles', 'id']]) expect((await db.pg.query(`select 1 from public.${t} where ${c} = $1`, [uid])).rows).toEqual([])
  expect((await db.as('authenticated', anna, `select 1 from public.records`)).length).toBe(KINDS.length)
})
