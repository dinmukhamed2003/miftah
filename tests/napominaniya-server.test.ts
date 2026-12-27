import 'fake-indexeddb/auto'
// @ts-expect-error у библиотеки нет описания типов
import ece from 'http_ece'
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { message, sender } from '../supabase/functions/_shared/push.ts'
import { remind } from '../supabase/functions/remind/handler.ts'
import { db } from '../src/db/schema.ts'
import { loadSettings, saveSetting } from '../src/db/settings.ts'
import { allDecks, createDeck, createFolder, moveDeck, seedTrialDeck, setPaused } from '../src/db/store.ts'
import { reminderFor, type Facts } from '../src/rules/reminders.ts'
import { exchange, pullSkipped } from '../src/server/sync.ts'
import { homeState } from '../src/study.ts'
import { today } from '../src/rules/day.ts'
import { FakeServer } from './server/fake.ts'

let server: FakeServer
let anna: string
let boris: string
let key: string
const P256 = 'B'.repeat(87)
const AUTH = 'a'.repeat(22)
const url = (n: string) => `https://web.push.apple.com/${n}`
const as = <T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) => server.db.as<T>(uid ? 'authenticated' : 'anon', uid, sql, params)
const root = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await server.db.pg.query<T>(sql, params)).rows
const add = (uid: string, name: string, tz = 'Asia/Bishkek') => as(uid, `insert into public.phones (endpoint, p256dh, auth, tz) values ($1, $2, $3, $4) returning id`, [url(name), P256, AUTH, tz])
const setting = (uid: string, value: object, at = 1) =>
  root(`insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'settings', 'reminders', $2, $3)
    on conflict (user_id, kind, id) do update set data = excluded.data, updated_at = greatest(excluded.updated_at, public.records.updated_at)`, [uid, at, JSON.stringify({ value })])
/** Кому пора в этот момент, по всемирному времени. */
const due = async (at: string) => (await root<{ kind: string; day: string }>(`select kind, day::text from private.due_reminders($1) order by kind`, [at])).map((r) => `${r.kind} ${r.day}`)
const old = () => root(`update public.phones set created_at = '2026-01-01'`)

beforeAll(async () => {
  server = await FakeServer.start()
  anna = await server.addUser('anna@example.com', 'dlinnyi-parol', 'Анна')
  boris = await server.addUser('boris@example.com', 'dlinnyi-parol', 'Борис')
  key = (await root<{ k: string }>(`select decrypted_secret as k from vault.decrypted_secrets`))[0]!.k
}, 60_000)
beforeEach(async () => {
  await root(`delete from public.phones`)
  await root(`delete from public.records`)
  await root(`delete from net.sent`)
  server.pushes = []
  server.pushReply = 'ok'
})

describe('Защита списка телефонов', () => {
  it('чужой телефон не виден, не меняется и не удаляется', async () => {
    await add(anna, 'a')
    expect(await as(boris, `select * from public.phones`)).toEqual([])
    expect(await as(boris, `update public.phones set tz = 'UTC'`)).toEqual([])
    expect(await as(boris, `delete from public.phones`)).toEqual([])
    expect(await as(anna, `select endpoint from public.phones`)).toHaveLength(1)
    await expect(add(boris, 'a')).rejects.toThrow(/duplicate/)
  })
  it('посторонний не может ничего', async () => {
    for (const sql of [`select * from public.phones`, `delete from public.phones`, `select public.claim_reminders('x')`, `select public.reminder_facts('${anna}', '2026-01-01')`]) {
      await expect(as(null, sql), sql).rejects.toThrow(/permission denied/)
    }
  })
  it('вошедший не берёт чужие сведения и не правит служебные отметки', async () => {
    await add(anna, 'a')
    for (const sql of [
      `select public.claim_reminders('x')`, `select public.reminder_facts('${anna}', '2026-01-01')`, `select * from private.due_reminders()`, `select private.remind_tick()`,
      `update public.phones set sent_day = '2026-01-01'`, `update public.phones set user_id = '${boris}'`,
      `insert into public.phones (user_id, endpoint, p256dh, auth, tz) values ('${anna}', '${url('z')}', '${P256}', '${AUTH}', 'UTC')`,
    ]) await expect(as(boris, sql), sql).rejects.toThrow(/permission denied/)
  })
  it('адрес только у служб уведомлений, пояс только настоящий', async () => {
    const put = (endpoint: string, tz = 'UTC') => as(anna, `insert into public.phones (endpoint, p256dh, auth, tz) values ($1, $2, $3, $4)`, [endpoint, P256, AUTH, tz])
    for (const bad of ['http://web.push.apple.com/x', 'https://evil.example/x', 'https://web.push.apple.com.evil.example/x', 'https://evil.example/fcm.googleapis.com/x', 'https://a@evil.example/https://fcm.googleapis.com/x', 'https://localhost/x']) {
      await expect(put(bad), bad).rejects.toThrow(/check constraint/)
    }
    await expect(put(url('x'), 'Luna/Krater')).rejects.toThrow(/time zone/)
    for (const good of ['https://fcm.googleapis.com/fcm/send/a:b-C_1', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-db5p.notify.windows.com/w/?token=a%2b']) await put(good)
  })
})

describe('Кому пора', () => {
  it('по умолчанию 7:00 и 20:00 по часам телефона', async () => {
    await add(anna, 'a')
    await old()
    // Бишкек: на 6 часов впереди
    expect(await due('2026-12-28T00:59:00Z')).toEqual([])
    expect(await due('2026-12-28T01:00:00Z')).toEqual(['morning 2026-12-28'])
    expect(await due('2026-12-28T01:59:00Z')).toEqual(['morning 2026-12-28'])
    expect(await due('2026-12-28T02:00:00Z')).toEqual([])
    expect(await due('2026-12-28T14:05:00Z')).toEqual(['evening 2026-12-28'])
    await as(anna, `update public.phones set tz = 'Europe/Moscow'`)
    expect(await due('2026-12-28T01:00:00Z')).toEqual([])
    expect(await due('2026-12-28T04:00:00Z')).toEqual(['morning 2026-12-28'])
  })
  it('время и дни из настроек, испорченная настройка никому не мешает', async () => {
    await add(anna, 'a', 'UTC')
    await old()
    await setting(anna, { morning: '09:03', evening: '23:58', days: [1, 3] })
    expect(await due('2026-12-28T09:05:00Z')).toEqual(['morning 2026-12-28'])
    expect(await due('2026-12-29T09:05:00Z')).toEqual([])
    // Проверка идёт раз в 5 минут, полночь не мешает
    expect(await due('2026-12-29T00:00:00Z')).toEqual(['evening 2026-12-28'])
    for (const junk of [{ morning: '99:99', evening: 7, days: 'x' }, { morning: null, evening: {}, days: null }, []]) {
      await setting(anna, junk)
      expect(await due('2026-12-28T07:00:00Z')).toEqual(['morning 2026-12-28'])
    }
  })
  it('после полуночи это ещё прошлый учебный день', async () => {
    await add(anna, 'a', 'UTC')
    await old()
    await setting(anna, { morning: '07:00', evening: '00:30', days: [7] })
    expect(await due('2026-12-28T00:30:00Z')).toEqual(['evening 2026-12-27'])
  })
  it('только что включили или сменили время: прошедшее не догоняем', async () => {
    await add(anna, 'a', 'UTC')
    await root(`update public.phones set created_at = '2026-12-25T07:20:10Z'`)
    expect(await due('2026-12-25T07:25:00Z')).toEqual([])
    expect(await due('2026-12-26T07:00:00Z')).toEqual(['morning 2026-12-26'])
    await old()
    await setting(anna, { morning: '07:00' }, Date.parse('2026-12-25T07:20:00Z'))
    expect(await due('2026-12-25T07:25:00Z')).toEqual([])
    await setting(anna, { morning: '07:20' }, Date.parse('2026-12-25T07:20:30Z'))
    expect(await due('2026-12-25T07:20:59Z')).toEqual(['morning 2026-12-25'])
  })
})

/** Сделать так, чтобы утро наступило прямо сейчас. */
async function nowIsMorning(uid: string, more: object = {}) {
  const hm = (shift: number) => new Date(Date.now() + shift * 60_000).toISOString().slice(11, 16)
  await setting(uid, { morning: hm(0), evening: hm(-300), ...more })
  await old()
}
const words = async (uid: string, n: number) => {
  await root(`insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'decks', 'd', 1, '{"name":"Колода","folderId":null}')`, [uid])
  for (let i = 0; i < n; i++) {
    await root(`insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'words', $2, 1, '{"deckId":"d","paused":0,"ru":"тайна"}'), ($1, 'progress', $2, 1, '{"part":1,"step":0,"due":null,"startedAt":null,"errors":0,"streak":0,"known":0}')`, [uid, `w${i}`])
  }
}
const run = (k = key) => remind(server.admin, server.send, k)
const yesterday = () => root(`update public.phones set created_at = now() - interval '1 day'`)

describe('Рассылка', () => {
  it('расписание зовёт функцию, только когда кому-то пора', async () => {
    await add(anna, 'a', 'UTC')
    await setting(anna, { morning: new Date(Date.now() + 3 * 3600_000).toISOString().slice(11, 16), evening: new Date(Date.now() + 4 * 3600_000).toISOString().slice(11, 16) })
    await root(`select private.remind_tick()`)
    expect(await root(`select * from net.sent`)).toEqual([])
    await nowIsMorning(anna)
    await root(`select private.remind_tick()`)
    expect(await root(`select url, headers ->> 'x-remind-key' as k from net.sent`)).toEqual([{ url: 'https://cdmxmcyorhqkhmeysqxm.supabase.co/functions/v1/remind', k: key }])
    expect((await root(`select schedule from cron.job order by jobname`)).map((j) => j.schedule)).toEqual(['*/5 * * * *', '17 0 * * *'])
  })
  it('без ключа отказ', async () => {
    await expect(run('чужой')).rejects.toMatchObject({ status: 401 })
    await expect(remind(server.admin, server.send, null)).rejects.toMatchObject({ status: 401 })
  })
  it('каждому своё, второй раз не отправляет', async () => {
    await add(anna, 'a1', 'UTC')
    await add(anna, 'a2', 'UTC')
    await add(boris, 'b', 'UTC')
    await words(anna, 12)
    await words(boris, 3)
    for (const who of [anna, boris]) await nowIsMorning(who)
    await yesterday()
    expect(await Promise.all([run(), run()]).then((r) => r.map((x) => x.ok ?? 0).sort())).toEqual([0, 3])
    expect(server.pushes.map((p) => `${p.to.endpoint.slice(-2)} ${p.body}`).sort()).toEqual([
      '/b Сегодня: 3 новых слова из «Колода»', 'a1 Сегодня: 10 новых слов из «Колода»', 'a2 Сегодня: 10 новых слов из «Колода»',
    ])
    expect(await run()).toEqual({})
    expect(await root(`select count(*)::int as n from public.phones where sent_day is not null`)).toEqual([{ n: 3 }])
  })
  it('нечего учить: молчит', async () => {
    await add(anna, 'a', 'UTC')
    await nowIsMorning(anna)
    expect(await run()).toEqual({ quiet: 1 })
    expect(await run()).toEqual({})
  })
  it('телефон больше не принимает: запись убирается', async () => {
    await add(anna, 'a', 'UTC')
    await words(anna, 1)
    await nowIsMorning(anna)
    server.pushReply = 'gone'
    expect(await run()).toEqual({ gone: 1 })
    expect(await root(`select * from public.phones`)).toEqual([])
  })
  it('служба не ответила: через 5 минут пробует снова', async () => {
    await add(anna, 'a', 'UTC')
    await words(anna, 1)
    await nowIsMorning(anna)
    server.pushReply = 'fail'
    expect(await run()).toEqual({ fail: 1 })
    server.pushReply = 'ok'
    expect(await run()).toEqual({ ok: 1 })
  })
  it('испорченные данные одного человека не мешают другому', async () => {
    await add(anna, 'a', 'UTC')
    await add(boris, 'b', 'UTC')
    await words(anna, 1)
    await words(boris, 1)
    await root(`update public.records set data = '{"name": 5}' where user_id = $1 and kind = 'decks'`, [anna])
    await root(`insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'decks', 'd2', 1, '{"name": null}')`, [anna])
    await root(`insert into public.records (user_id, kind, id, updated_at, data) values ($1, 'settings', 'newPerDay', 1, '{"value": {"x": 1}}')`, [anna])
    for (const who of [anna, boris]) await nowIsMorning(who, who === anna ? { days: [1, 2, 3, 4, 5, 6, 7] } : {})
    await run()
    expect(server.pushes.filter((p) => p.to.endpoint === url('b'))).toHaveLength(1)
  })
})

describe('Пробное напоминание', () => {
  const ask = async (email: string, body: object) => {
    const c = server.client()
    await c.auth.signInWithPassword({ email, password: 'dlinnyi-parol' })
    const r = await c.functions.invoke('account', { body })
    return r.error ? { status: (r.error.context as Response).status } : r.data
  }
  it('приходит на свой телефон, на чужой нельзя', async () => {
    await add(anna, 'a')
    expect(await ask('boris@example.com', { do: 'test', endpoint: url('a') })).toEqual({ status: 404 })
    expect(server.pushes).toEqual([])
    expect(await ask('anna@example.com', { do: 'test', endpoint: url('a') })).toEqual({ ok: true })
    expect(server.pushes).toHaveLength(1)
    server.pushReply = 'gone'
    expect(await ask('anna@example.com', { do: 'test', endpoint: url('a') })).toEqual({ status: 404 })
    expect(await root(`select * from public.phones`)).toEqual([])
  })
})

describe('Напоминание обещает то же, что показывает Главная', () => {
  it('после разных выборов и занятий', async () => {
    const c = server.client()
    await c.auth.signInWithPassword({ email: 'anna@example.com', password: 'dlinnyi-parol' })
    await seedTrialDeck()
    const trial = (await allDecks())[0]!
    const folder = await createFolder('Папка')
    const second = await createDeck('Колода 2', folder)
    const ids = (await db.words.toArray()).map((w) => w.id)
    const compare = async () => {
      await exchange(db, c, anna)
      const { data } = await server.admin.rpc('reminder_facts', { p_user: anna, p_day: today() })
      const text = reminderFor('morning', today(), data as Facts, null, today())?.body ?? ''
      const { plan, freshHere, goal } = await homeState(await loadSettings())
      const fresh = Math.min(plan.fresh, freshHere)
      if (plan.done) return expect(text).toBe('')
      if (plan.repeats + fresh === 0) return expect(text).toContain('закончилась')
      expect(Number(text.match(/(\d+) нов/)?.[1] ?? 0), text).toBe(fresh)
      expect(Number(text.match(/(\d+) (?:слов[оа]? )?на повторение/)?.[1] ?? 0), text).toBe(plan.repeats)
      if (text.includes('«')) expect(text).toContain(`«${goal!.view.deck.name}»`)
    }
    await compare()
    for (const id of ids.slice(0, 4)) await db.words.update(id, { deckId: second, updatedAt: Date.now() })
    await moveDeck(trial.id, null)
    for (const current of [{ kind: 'folder' as const, id: folder }, { kind: 'deck' as const, id: second }, { kind: 'part' as const, id: trial.id, part: 1 }, { kind: 'deck' as const, id: 'net' }]) {
      await saveSetting('current', current)
      await compare()
    }
    await saveSetting('current', { kind: 'deck', id: second })
    await setPaused(ids[0]!, 1)
    await compare()
    // Два слова выучены раньше и ждут повторения, одно начато и не закончено
    for (const id of ids.slice(1, 3)) await db.progress.update(id, { step: 2, due: today(), startedAt: 1, updatedAt: Date.now() })
    await db.progress.update(ids[5]!, { startedAt: 1, updatedAt: Date.now() })
    await compare()
    await db.progress.update(ids[3]!, { step: 1, due: '2099-01-01', startedAt: 1, updatedAt: Date.now() })
    await db.progress.update(ids[5]!, { step: 1, due: '2099-01-01', updatedAt: Date.now() })
    await compare()
    for (const id of ids.slice(1, 3)) await db.progress.update(id, { due: '2099-01-01', updatedAt: Date.now() })
    await compare()
    for (const id of ids) await db.progress.update(id, { step: 1, due: '2099-01-01', startedAt: 1, updatedAt: Date.now() })
    await compare()
  })
})

describe('Телефон обновился позже', () => {
  it('забирает время напоминаний, которое прежняя версия пропустила', async () => {
    const c = server.client()
    await c.auth.signInWithPassword({ email: 'anna@example.com', password: 'dlinnyi-parol' })
    await db.settings.delete('reminders')
    await setting(anna, { morning: '05:10', evening: '20:00', days: [1] }, 5)
    await pullSkipped(db, c)
    expect((await loadSettings()).reminders).toEqual({ morning: '05:10', evening: '20:00', days: [1] })
    // Второй раз не спрашивает и свой выбор не затирает
    await saveSetting('reminders', { morning: '08:00', evening: '20:00', days: [1] })
    await pullSkipped(db, c)
    expect((await loadSettings()).reminders.morning).toBe('08:00')
  })
})

describe('Уведомление зашифровано по правилам', () => {
  it('телефон расшифрует, служба узнает отправителя', async () => {
    const phone = createECDH('prime256v1')
    const p256dh = phone.generateKeys('base64url')
    const auth = randomBytes(16).toString('base64url')
    const mine = createECDH('prime256v1')
    mine.generateKeys()
    let got: { url: string; init: RequestInit } | null = null
    const reply = (status: number) => (async (u: string, init: RequestInit) => ((got = { url: u, init }), new Response('', { status }))) as unknown as typeof fetch
    const what = { body: 'Сегодня: 10 новых слов', path: 'urok' }
    expect(p256dh).toMatch(/^[\w-]{87}$/)
    expect(await sender(mine.getPrivateKey('base64url'), reply(201))({ endpoint: url('a'), p256dh, auth }, what)).toBe('ok')
    const h = got!.init.headers as Record<string, string>
    expect(h).toMatchObject({ TTL: '14400', Topic: 'miftah', Urgency: 'high', 'Content-Encoding': 'aes128gcm' })
    const open = ece.decrypt(Buffer.from(got!.init.body as Uint8Array), { version: 'aes128gcm', privateKey: phone, dh: p256dh, authSecret: auth })
    expect(JSON.parse(open.toString())).toEqual(JSON.parse(message(what)))
    expect(JSON.parse(message(what)).notification.navigate).toBe('https://dinmukhamed2003.github.io/miftah/#/urok')
    // Подпись: её проверяет служба уведомлений
    const [head, body, sign] = h.Authorization!.match(/t=([^,]+)/)![1]!.split('.')
    const pub = mine.getPublicKey()
    const jwk = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } })
    expect(verify('sha256', Buffer.from(`${head}.${body}`), { key: jwk, dsaEncoding: 'ieee-p1363' }, Buffer.from(sign!, 'base64url'))).toBe(true)
    expect(JSON.parse(Buffer.from(body!, 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://dinmukhamed2003.github.io/miftah/' })
    for (const [status, result] of [[410, 'gone'], [404, 'gone'], [500, 'fail'], [403, 'fail']] as const) {
      expect(await sender(mine.getPrivateKey('base64url'), reply(status))({ endpoint: url('a'), p256dh, auth }, what)).toBe(result)
    }
  })
})
