import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openDb, type Deck, type MiftahDb, type Word } from '../src/db/schema.ts'
import { exchange, markAll, NeedLogin } from '../src/server/sync.ts'
import { FakeServer } from './server/fake.ts'

/** Два телефона одного человека и сервер между ними. */
let server: FakeServer
let n = 0
interface Phone {
  db: MiftahDb
  sync: () => Promise<void>
}
let a: Phone
let b: Phone
let email = ''

async function phone(mail: string): Promise<Phone> {
  const db = openDb(`telefon-${n++}`)
  const c = server.client()
  const { data, error } = await c.auth.signInWithPassword({ email: mail, password: 'dlinnyi-parol' })
  if (error) throw error
  return { db, sync: () => exchange(db, c, data.user.id) }
}

let clock = 1_700_000_000_000
const later = () => (clock += 1000)
const deck = (id: string, more: Partial<Deck> = {}): Deck => ({ id, name: `Колода ${id}`, folderId: null, reviewed: [], tested: 0, updatedAt: later(), deleted: 0, ...more })
const word = (id: string, more: Partial<Word> = {}): Word => ({
  id, deckId: 'd', order: 1, ar: 'كِتَابٌ', ru: 'книга', type: 'ism', plural: 'كُتُبٌ', present: '', masdar: '', example: 'هٰذَا كِتَابٌ', exampleRu: 'Это книга',
  place: 1, hasImage: 0, starred: 0, paused: 0, updatedAt: later(), deleted: 0, ...more,
})
const answer = (id: string) => ({ id, wordId: 'w', day: '2026-12-27', at: later(), kind: 'write' as never, ok: 1 as const, updatedAt: later(), deleted: 0 as const })
const mark = (id: string, step: number) => ({ id, part: 1, step, due: null, startedAt: null, errors: 0, streak: 0, known: 0 as const, updatedAt: later(), deleted: 0 as const })
const edit = (p: Phone, id: string, more: Partial<Word>) => p.db.words.update(id, { ...more, updatedAt: later() })
const live = async (p: Phone) => (await p.db.words.toArray()).filter((w) => !w.deleted).map((w) => w.id).sort()
const unsent = (p: Phone) => p.db.outbox.count()

beforeAll(async () => {
  server = await FakeServer.start()
}, 60_000)
beforeEach(async () => {
  server.down = false
  email = `chelovek${n}@example.com`
  await server.addUser(email, 'dlinnyi-parol')
  a = await phone(email)
  b = await phone(email)
  await a.db.decks.add(deck('d'))
  await a.db.words.add(word('w'))
  await a.sync()
  await b.sync()
})

describe('Обмен между телефонами', () => {
  it('слово приходит целиком, с харакатами, и список отправки пустеет', async () => {
    expect(await b.db.words.get('w')).toEqual(await a.db.words.get('w'))
    expect(await b.db.decks.get('d')).toEqual(await a.db.decks.get('d'))
    expect([await unsent(a), await unsent(b)]).toEqual([0, 0])
  })
  it('без интернета изменения копятся и уходят потом', async () => {
    server.down = true
    await edit(a, 'w', { ru: 'книжка' })
    await expect(a.sync()).rejects.toThrow()
    expect(await unsent(a)).toBe(1)
    server.down = false
    await a.sync()
    await b.sync()
    expect((await b.db.words.get('w'))!.ru).toBe('книжка')
    expect(await unsent(a)).toBe(0)
  })
  it('изменили на двух: побеждает более позднее, кто бы ни отправил первым', async () => {
    await edit(a, 'w', { ru: 'раньше' })
    await edit(b, 'w', { ru: 'позже' })
    await b.sync()
    await a.sync()
    await b.sync()
    expect([(await a.db.words.get('w'))!.ru, (await b.db.words.get('w'))!.ru]).toEqual(['позже', 'позже'])
    await edit(a, 'w', { ru: 'раньше 2' })
    await edit(b, 'w', { ru: 'позже 2' })
    await a.sync()
    await b.sync()
    await a.sync()
    expect([(await a.db.words.get('w'))!.ru, (await b.db.words.get('w'))!.ru]).toEqual(['позже 2', 'позже 2'])
    expect([await unsent(a), await unsent(b)]).toEqual([0, 0])
  })
  it('журнал ответов объединяется', async () => {
    await a.db.answers.bulkAdd([answer('a1'), answer('a2')])
    await b.db.answers.bulkAdd([answer('b1')])
    await a.sync()
    await b.sync()
    await a.sync()
    for (const p of [a, b]) expect((await p.db.answers.toArray()).map((x) => x.id).sort()).toEqual(['a1', 'a2', 'b1'])
  })
  it('удалённое слово не воскресает, даже если его позже правили на другом телефоне', async () => {
    await a.db.words.update('w', { deleted: 1, updatedAt: later() })
    await edit(b, 'w', { ru: 'правка без интернета' })
    await a.sync()
    await b.sync()
    await a.sync()
    expect([await live(a), await live(b)]).toEqual([[], []])
    // И в обратном порядке
    await a.db.words.add(word('w2'))
    await a.sync()
    await b.sync()
    await a.db.words.update('w2', { deleted: 1, updatedAt: later() })
    await edit(b, 'w2', { ru: 'правка' })
    await b.sync()
    await a.sync()
    await b.sync()
    expect([await live(a), await live(b)]).toEqual([[], []])
  })
  it('колоду удалили, а на другом телефоне добавили в неё слово: новое слово не пропало', async () => {
    await a.db.words.update('w', { deleted: 1, updatedAt: later() })
    await a.db.decks.update('d', { deleted: 1, updatedAt: later() })
    await b.db.words.add(word('novoe'))
    await a.sync()
    await b.sync()
    await a.sync()
    await b.sync()
    for (const p of [a, b]) {
      expect(await live(p)).toEqual(['novoe'])
      expect((await p.db.decks.get('d'))!.deleted).toBe(0)
    }
  })
  it('правка во время отправки не теряется', async () => {
    await edit(a, 'w', { ru: 'первая' })
    const sending = a.sync()
    const wait = setInterval(() => server.log.some((l) => l.startsWith('POST /rest')) && clearInterval(wait), 1)
    await edit(a, 'w', { ru: 'вторая' })
    await sending
    await a.sync()
    await b.sync()
    expect((await b.db.words.get('w'))!.ru).toBe('вторая')
  })
  it('прогресс: побеждает более поздний ответ', async () => {
    await a.db.progress.put(mark('w', 1))
    await a.sync()
    await b.sync()
    await b.db.progress.update('w', { step: 2, updatedAt: later() })
    await a.db.progress.update('w', { step: 5, updatedAt: later() })
    await a.sync()
    await b.sync()
    expect((await b.db.progress.get('w'))!.step).toBe(5)
  })
  it('день, в который занимались, не заменяется пустым днём другого телефона', async () => {
    await a.db.days.put({ id: '2026-12-26', state: 'done', updatedAt: later(), deleted: 0 })
    await a.sync()
    await b.db.days.put({ id: '2026-12-26', state: 'free', updatedAt: 1, deleted: 0 })
    await b.sync()
    await a.sync()
    for (const p of [a, b]) expect((await p.db.days.get('2026-12-26'))!.state).toBe('done')
  })
  it('настройки человека общие, вид у каждого телефона свой, рекорд берётся лучший', async () => {
    await a.db.settings.bulkPut([{ key: 'newPerDay', value: 15, updatedAt: later() }, { key: 'theme', value: 'dark', updatedAt: later() }, { key: 'records', value: { 'ar-ru': 30, 'ru-ar': 2 }, updatedAt: later() }])
    await b.db.settings.put({ key: 'records', value: { 'ar-ru': 10, 'ru-ar': 9 }, updatedAt: later() })
    await a.sync()
    await b.sync()
    await a.sync()
    const of = async (p: Phone) => Object.fromEntries((await p.db.settings.toArray()).map((s) => [s.key, s.value]))
    expect(await of(b)).toEqual({ newPerDay: 15, records: { 'ar-ru': 30, 'ru-ar': 9 } })
    expect((await of(a)).records).toEqual({ 'ar-ru': 30, 'ru-ar': 9 })
    await b.sync()
    expect([await unsent(a), await unsent(b)]).toEqual([0, 0])
  })
  it('много записей: приходят все, страница за страницей', async () => {
    await a.db.words.bulkAdd(Array.from({ length: 1230 }, (_, i) => word(`m${i}`)))
    await a.sync()
    await b.sync()
    expect((await live(b)).length).toBe(1231)
    expect(await unsent(a)).toBe(0)
  })
  it('запись, которую сервер не принял, не держит остальные', async () => {
    await a.db.words.bulkAdd([word('ok1'), word('bad', { example: 'ا'.repeat(30_000) }), word('ok2')])
    await a.sync()
    await b.sync()
    expect(await live(b)).toEqual(['ok1', 'ok2', 'w'])
    expect(await a.db.outbox.toArray()).toMatchObject([{ id: 'bad', refused: 1 }])
    await edit(a, 'bad', { example: 'короче' })
    await a.sync()
    await b.sync()
    expect(await live(b)).toEqual(['bad', 'ok1', 'ok2', 'w'])
  })
  it('вход закрыт с сервера: просим войти, слова на месте', async () => {
    await edit(a, 'w', { ru: 'не отправлено' })
    await server.admin.auth.admin.updateUserById((await server.db.pg.query<{ id: string }>('select id from auth.users where email = $1', [email])).rows[0]!.id, { password: 'drugoi-parol' })
    await expect(a.sync()).rejects.toThrow(NeedLogin)
    expect((await a.db.words.get('w'))!.ru).toBe('не отправлено')
    expect(await unsent(a)).toBe(1)
  })
})

describe('Картинки', () => {
  const pic = (id: string, ...bytes: number[]) => ({ id, data: new Uint8Array(bytes).buffer, mime: 'image/jpeg', updatedAt: later(), deleted: 0 as const })
  const files = async () => (await server.db.pg.query<{ name: string }>(`select name from storage.objects order by name`)).rows.map((r) => r.name.split('/')[1])
  const bytes = async (p: Phone) => [...new Uint8Array((await p.db.pictures.get('w'))!.data)]
  it('картинка приходит, заменяется и удаляется, лишних файлов не остаётся', async () => {
    const before = (await files()).length
    await a.db.pictures.put(pic('w', 1, 2, 3))
    await a.sync()
    await b.sync()
    expect(await bytes(b)).toEqual([1, 2, 3])
    await b.db.pictures.put(pic('w', 9))
    await b.sync()
    await a.sync()
    expect(await bytes(a)).toEqual([9])
    expect((await files()).length).toBe(before + 1)
    await a.db.pictures.update('w', { deleted: 1, data: new ArrayBuffer(0), updatedAt: later() })
    await a.sync()
    await b.sync()
    expect((await b.db.pictures.get('w'))!.deleted).toBe(1)
    expect(await bytes(b)).toEqual([])
    expect((await files()).length).toBe(before)
  })
})

it('перенос: слова, накопленные до аккаунта, уходят на сервер целиком', async () => {
  const mail = `perenos${n}@example.com`
  await server.addUser(mail, 'dlinnyi-parol')
  const old = await phone(mail)
  await old.db.decks.add(deck('d'))
  await old.db.words.bulkAdd([word('w'), word('w2', { deleted: 1 })])
  await old.db.progress.add(mark('w', 4))
  await old.db.settings.bulkAdd([{ key: 'welcomed', value: true, updatedAt: 1 }, { key: 'theme', value: 'dark', updatedAt: 1 }])
  await old.db.outbox.clear()
  await markAll(old.db)
  await old.sync()
  const fresh = await phone(mail)
  await fresh.sync()
  expect(await live(fresh)).toEqual(['w'])
  expect((await fresh.db.progress.get('w'))!.step).toBe(4)
  expect((await fresh.db.settings.toArray()).map((s) => s.key)).toEqual(['welcomed'])
})
