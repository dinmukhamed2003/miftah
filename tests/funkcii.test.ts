import { beforeAll, describe, expect, it } from 'vitest'
import { cleanCode, randomText, showCode } from '../supabase/functions/_shared/code.ts'
import { FakeServer } from './server/fake.ts'

/** Серверные функции: те же файлы, что уходят в Supabase, с настоящей базой внутри. */
let server: FakeServer
let owner: Awaited<ReturnType<typeof enter>>
let code: string

async function enter(email: string, password: string) {
  const c = server.client()
  const { data, error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw error
  const ask = async (body: object) => {
    const r = await c.functions.invoke('account', { body })
    if (!r.error) return r.data
    return { status: (r.error.context as Response).status, ...(await (r.error.context as Response).json()) }
  }
  return { c, ask, id: data.user.id }
}
const join = async (body: object, ip = '1.1.1.1') => {
  const r = await server.client().functions.invoke('join', { body, headers: { 'x-forwarded-for': ip } })
  return r.error ? { status: (r.error.context as Response).status, ...(await (r.error.context as Response).json()) } : r.data
}
const person = (n: string, more = {}) => ({ code, email: `${n}@example.com`, password: 'dlinnyi-parol', name: n, ...more })

beforeAll(async () => {
  server = await FakeServer.start()
  code = (await server.admin.from('invite').select('code').single()).data!.code
}, 60_000)

describe('Регистрация', () => {
  it('пока нет владельца, никто не войдёт первым', async () => {
    expect(await join(person('pervyi'))).toMatchObject({ status: 409 })
    await server.addUser('hozyain@example.com', 'parol-hozyaina', '')
    owner = await enter('hozyain@example.com', 'parol-hozyaina')
  })
  it('открытой регистрации нет, без кода не пускает', async () => {
    expect((await server.client().auth.signUp({ email: 'x@example.com', password: 'dlinnyi-parol' })).error?.code).toBe('signup_disabled')
    expect(await join(person('vor', { code: 'AAAABBBBCCCC' }), '2.2.2.2')).toMatchObject({ status: 403 })
    expect(await join(person('vor', { code: undefined }), '2.2.2.2')).toMatchObject({ status: 403 })
  })
  it('с кодом пускает, код можно набрать как угодно', async () => {
    expect(await join(person('zhena', { code: ` ${showCode(code).toLowerCase()} `, name: ' Жена ' }))).toEqual({ ok: true })
    const her = await enter('zhena@example.com', 'dlinnyi-parol')
    expect((await her.c.from('profiles').select('name, is_owner')).data).toEqual([{ name: 'Жена', is_owner: false }])
  })
  it('объясняет, что не так', async () => {
    expect(await join(person('zhena'))).toMatchObject({ status: 409, error: 'Аккаунт с такой почтой уже есть. Войдите в него.' })
    expect(await join(person('kto', { password: 'korotko' }))).toMatchObject({ status: 400 })
    expect(await join(person('kto', { email: 'не почта' }))).toMatchObject({ status: 400 })
    expect(await join(person('kto', { name: '  ' }))).toMatchObject({ status: 400 })
  })
  it('десять ошибок за час, и даже верный код с этого адреса не принимается', async () => {
    for (let i = 0; i < 10; i++) expect(await join(person('vor', { code: randomText() }), '3.3.3.3')).toMatchObject({ status: 403 })
    expect(await join(person('vor'), '3.3.3.3')).toMatchObject({ status: 429, error: 'Слишком много попыток. Попробуйте через час.' })
    expect(await join(person('brat'), '4.4.4.4')).toEqual({ ok: true })
  })
})

describe('Семья', () => {
  it('права владельца проверяет сервер', async () => {
    const brat = await enter('brat@example.com', 'dlinnyi-parol')
    for (const body of [{ do: 'family' }, { do: 'newInvite' }, { do: 'reset', id: owner.id }]) expect(await brat.ask(body)).toMatchObject({ status: 403 })
    expect((await server.client().functions.invoke('account', { body: { do: 'family' } })).error?.context.status).toBe(401)
  })
  it('видны только имена и код, новый код отменяет старый', async () => {
    const f = await owner.ask({ do: 'family' })
    expect(f.code).toBe(code)
    expect(f.people.map((p: object) => Object.keys(p).sort())).toEqual(Array(3).fill(['id', 'name', 'owner']))
    const old = code
    code = (await owner.ask({ do: 'newInvite' })).code
    expect(code).not.toBe(old)
    expect(await join(person('pozdno', { code: old }), '5.5.5.5')).toMatchObject({ status: 403 })
  })
  it('сброс пароля: старый не подходит, временный подходит, потом нужен свой', async () => {
    const before = await enter('zhena@example.com', 'dlinnyi-parol')
    const { password } = await owner.ask({ do: 'reset', id: before.id })
    expect(password).toMatch(/^[2-9A-Z]{10}$/)
    await expect(enter('zhena@example.com', 'dlinnyi-parol')).rejects.toThrow()
    // Прежний вход на её телефоне тоже закрыт
    expect((await before.c.from('profiles').select('name')).error).toBeTruthy()
    const her = await enter('zhena@example.com', password)
    expect((await her.c.from('profiles').select('must_change_password')).data).toEqual([{ must_change_password: true }])
    expect(await her.ask({ do: 'password', next: 'korotko' })).toMatchObject({ status: 400 })
    expect(await her.ask({ do: 'password', next: 'moi-novyi-parol' })).toEqual({ ok: true })
    const again = await enter('zhena@example.com', 'moi-novyi-parol')
    expect((await again.c.from('profiles').select('must_change_password')).data).toEqual([{ must_change_password: false }])
    // Дальше без нынешнего пароля сменить нельзя
    expect(await again.ask({ do: 'password', next: 'chuzhoi-parol' })).toMatchObject({ status: 403 })
    expect(await again.ask({ do: 'password', current: 'neverno', next: 'chuzhoi-parol' })).toMatchObject({ status: 403 })
    expect(await again.ask({ do: 'password', current: 'moi-novyi-parol', next: 'eshche-odin-parol' })).toEqual({ ok: true })
  })
  it('себе через «Семью» пароль не сбросить, неизвестного человека нет', async () => {
    expect(await owner.ask({ do: 'reset', id: owner.id })).toMatchObject({ status: 400 })
    expect(await owner.ask({ do: 'reset', id: '00000000-0000-4000-8000-000000000000' })).toMatchObject({ status: 404 })
    expect(await owner.ask({ do: 'constructor' })).toMatchObject({ status: 400 })
  })
})

describe('Колода по коду', () => {
  it('отдаёт снимок и картинки автора, чужие картинки подставить нельзя', async () => {
    const brat = await enter('brat@example.com', 'dlinnyi-parol')
    const png = new Uint8Array([1, 2, 3]).buffer
    const up = (c: typeof brat, name: string) => c.c.storage.from('pictures').upload(`${c.id}/${name}`, png, { contentType: 'image/png' })
    expect((await up(owner, 'w1-1')).error).toBeNull()
    expect((await up(brat, 'secret-1')).error).toBeNull()
    const words = [{ ar: 'كِتَابٌ', picture: `${owner.id}/w1-1` }, { ar: 'х', picture: `${brat.id}/secret-1` }, { ar: 'х', picture: `${owner.id}/../${brat.id}/secret-1` }]
    const share = randomText()
    expect((await owner.c.from('shares').insert({ code: share, deck_id: 'd', name: 'Книги', words: 3, data: { words } })).error).toBeNull()

    const got = await brat.ask({ do: 'take', code: `https://example.com/miftah/#/kod/${share}` })
    expect(got).toMatchObject({ name: 'Книги', words: 3 })
    expect(Object.keys(got.pictures)).toEqual([`${owner.id}/w1-1`])
    expect(new Uint8Array(await (await server.fetch(got.pictures[`${owner.id}/w1-1`])).arrayBuffer())).toEqual(new Uint8Array(png))
    expect((await server.client().functions.invoke('account', { body: { do: 'take', code: share } })).error?.context.status).toBe(401)

    await owner.c.from('shares').delete().eq('code', share)
    expect(await brat.ask({ do: 'take', code: share })).toMatchObject({ status: 404 })
  })
})

it('удаление аккаунта: пропали записи, картинки и вход, остальные целы', async () => {
  const brat = await enter('brat@example.com', 'dlinnyi-parol')
  await brat.c.from('records').insert({ kind: 'words', id: 'w', updated_at: 1, data: {} })
  expect(await brat.ask({ do: 'remove' })).toMatchObject({ status: 400 })
  expect(await brat.ask({ do: 'remove', sure: true })).toEqual({ ok: true })
  expect((await server.admin.from('records').select('id').eq('user_id', brat.id)).data).toEqual([])
  expect((await server.admin.storage.from('pictures').list(brat.id)).data).toEqual([])
  expect((await server.admin.storage.from('pictures').list(owner.id)).data).toHaveLength(1)
  await expect(enter('brat@example.com', 'dlinnyi-parol')).rejects.toThrow()
})

describe('Код', () => {
  it('понимает пробелы, чёрточки, русские буквы и ссылку, чужое отклоняет', () => {
    expect(cleanCode('abcd-efgh-2345')).toBe('ABCDEFGH2345')
    expect(cleanCode('АВСЕ НКМР 2345')).toBe('ABCEHKMP2345')
    expect(cleanCode('Держи: https://dinmukhamed2003.github.io/miftah/#/kod/ABCDEFGH2345 жду')).toBe('ABCDEFGH2345')
    for (const bad of ['', 'ABCD', 'ABCDEFGH2340', 'привет', null, 5]) expect(cleanCode(bad)).toBeNull()
    expect(showCode('ABCDEFGH2345')).toBe('ABCD-EFGH-2345')
    expect(new Set(Array.from({ length: 200 }, () => randomText())).size).toBe(200)
  })
})
