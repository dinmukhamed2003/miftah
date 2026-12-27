import { cleanCode, randomText } from '../_shared/code.ts'
import type { Send } from '../_shared/push.ts'
import { checkPassword, limit, must, Refusal, type Admin } from '../_shared/rules.ts'

export interface Caller {
  admin: Admin
  /** Кто просит. Берётся из проверенного пропуска, а не из запроса. */
  uid: string
  /** Подходит ли пароль к почте. */
  knows: (email: string, password: string) => Promise<boolean>
  send: Send
}

const BUCKET = 'pictures'

const me = async ({ admin, uid }: Caller) => {
  const row = must(await admin.from('profiles').select('is_owner, must_change_password').eq('id', uid).limit(1))[0]
  if (!row) throw new Refusal(401, 'Такого аккаунта уже нет.')
  return row as { is_owner: boolean; must_change_password: boolean }
}

async function owner(c: Caller): Promise<void> {
  if (!(await me(c)).is_owner) throw new Refusal(403, 'Это может только владелец.')
}

/** Смена своего пароля. После временного пароля старый не спрашиваем: человек только что с ним вошёл. */
async function password(c: Caller, body: Record<string, unknown>) {
  const next = checkPassword(body.next)
  if (!(await me(c)).must_change_password) {
    await limit(c.admin, `password:${c.uid}`, 10, 1000)
    const { data, error } = await c.admin.auth.admin.getUserById(c.uid)
    if (error) throw error
    if (typeof body.current !== 'string' || !(await c.knows(data.user.email!, body.current))) throw new Refusal(403, 'Нынешний пароль не подходит.')
  }
  const { error } = await c.admin.auth.admin.updateUserById(c.uid, { password: next })
  if (error) throw error.code === 'weak_password' ? new Refusal(400, 'Пароль слишком простой. Придумайте другой.') : error
  must(await c.admin.from('profiles').update({ must_change_password: false }).eq('id', c.uid).select('id'))
  return { ok: true }
}

/** Удаляет картинки, потом самого человека: записи, коды и имя база удаляет вместе с ним. */
async function remove(c: Caller, body: Record<string, unknown>) {
  if (body.sure !== true) throw new Refusal(400, 'Нужно подтверждение.')
  for (;;) {
    const files = must(await c.admin.storage.from(BUCKET).list(c.uid, { limit: 500 }))
    if (files.length === 0) break
    if (must(await c.admin.storage.from(BUCKET).remove(files.map((f) => `${c.uid}/${f.name}`))).length === 0) throw new Error('Картинки не удаляются')
  }
  const { error } = await c.admin.auth.admin.deleteUser(c.uid)
  if (error) throw error
  return { ok: true }
}

/** Снимок колоды по коду. Картинки отдаём ссылками на час. */
async function take(c: Caller, body: Record<string, unknown>) {
  await limit(c.admin, `take:${c.uid}`, 30, 1000)
  const code = cleanCode(body.code)
  const share = code && must(await c.admin.from('shares').select('user_id, name, words, data').eq('code', code).limit(1))[0]
  if (!share) throw new Refusal(404, 'Такого кода нет. Проверьте его: возможно, автор его отключил.')
  // Снимок составляет телефон автора. Чужие файлы в него подставить нельзя: берём только из папки самого автора
  const own = new RegExp(`^${share.user_id}/[\\w-]+$`)
  const listed = (Array.isArray(share.data?.words) ? share.data.words : []) as { picture?: unknown }[]
  const paths = listed.map((w) => w?.picture).filter((p): p is string => typeof p === 'string' && own.test(p))
  const links = paths.length > 0 ? must(await c.admin.storage.from(BUCKET).createSignedUrls(paths, 3600)) : []
  return {
    name: share.name,
    words: share.words,
    data: share.data,
    pictures: Object.fromEntries(links.filter((l) => l.path && l.signedUrl).map((l) => [l.path, l.signedUrl])),
  }
}

async function family(c: Caller) {
  await owner(c)
  const invite = must(await c.admin.from('invite').select('code').single())
  const people = must(await c.admin.from('profiles').select('id, name, is_owner').order('created_at'))
  return { code: invite.code, people: people.map((p) => ({ id: p.id, name: p.name, owner: p.is_owner })) }
}

async function newInvite(c: Caller) {
  await owner(c)
  const code = randomText()
  must(await c.admin.from('invite').update({ code, changed_at: new Date().toISOString() }).eq('one', true).select('code'))
  return { code }
}

/** Временный пароль: показываем владельцу один раз, нигде не храним. */
async function reset(c: Caller, body: Record<string, unknown>) {
  await owner(c)
  if (typeof body.id !== 'string' || body.id === c.uid) throw new Refusal(400, 'Свой пароль меняют в настройках.')
  const found = must(await c.admin.from('profiles').update({ must_change_password: true }).eq('id', body.id).select('name'))
  if (found.length === 0) throw new Refusal(404, 'Такого человека нет.')
  const temporary = randomText(10)
  const { error } = await c.admin.auth.admin.updateUserById(body.id, { password: temporary })
  if (error) throw error
  return { password: temporary }
}

/** «Прислать пробное»: только на телефон самого человека. */
async function test(c: Caller, body: Record<string, unknown>) {
  await limit(c.admin, `test:${c.uid}`, 20, 1000)
  const mine = typeof body.endpoint === 'string' && must(await c.admin.from('phones').select('id, endpoint, p256dh, auth').eq('endpoint', body.endpoint).eq('user_id', c.uid).limit(1))[0]
  const again = 'Этот телефон не получает напоминания. Выключите их и включите снова.'
  if (!mine) throw new Refusal(404, again)
  const result = await c.send(mine, { body: 'Пробное напоминание дошло. Остальные придут в выбранное время.', path: 'urok' })
  if (result === 'gone') {
    await c.admin.from('phones').delete().eq('id', mine.id)
    throw new Refusal(404, again)
  }
  if (result === 'fail') throw new Refusal(502, 'Служба уведомлений сейчас не отвечает. Попробуйте позже.')
  return { ok: true }
}

const ACTIONS = { password, remove, take, family, newInvite, reset, test }

export async function account(c: Caller, body: Record<string, unknown>): Promise<unknown> {
  const action = typeof body.do === 'string' && Object.hasOwn(ACTIONS, body.do) ? ACTIONS[body.do as keyof typeof ACTIONS] : null
  if (!action) throw new Refusal(400, 'Приложение устарело. Обновите его.')
  return action(c, body)
}
