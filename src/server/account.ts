import { baseOf, FIRST_BASE, firstBaseTaken, forgetBase, giveBase, readAccount, writeAccount, type Account } from '../db/base.ts'
import { db } from '../db/schema.ts'
import { loadSettings } from '../db/settings.ts'
import { ownWordsCount } from '../db/store.ts'
import { dropSession, server } from './client.ts'
import { markAll } from './sync.ts'
import { NO_NET, Trouble } from './trouble.ts'

/** Отметка в базе: слова накопились до аккаунта, ждать сервер не нужно. */
export const HAD_WORDS = 'had-words'

/** Напоминания этого человека на телефоне больше не нужны: им может пользоваться другой. */
const quiet = () => import('./reminders.ts').then((r) => r.turnOff()).catch(console.error)

/** Просит серверную функцию. Отказ приходит с готовым текстом. */
export async function call<T>(name: 'join' | 'account', body: Record<string, unknown>): Promise<T> {
  const { data, error } = await (await server()).functions.invoke(name, { body })
  if (!error) return data as T
  if (error.name !== 'FunctionsHttpError') throw new Trouble(NO_NET)
  const reply = (await (error.context as Response).json().catch(() => null)) as { error?: string } | null
  if (typeof reply?.error === 'string') throw new Trouble(reply.error)
  throw new Trouble((error.context as Response).status === 401 ? 'Войдите в аккаунт снова.' : 'Сервер сейчас не отвечает. Попробуйте позже.')
}

export async function loadAccount(id: string, email: string): Promise<Account> {
  const { data, error } = await (await server()).from('profiles').select('name,is_owner,must_change_password').eq('id', id).limit(1)
  if (error) throw new Trouble(NO_NET)
  const p = data[0] as { name: string; is_owner: boolean; must_change_password: boolean } | undefined
  if (!p) throw new Trouble('Такого аккаунта больше нет.')
  return { id, email, name: p.name, owner: p.is_owner, mustChange: p.must_change_password }
}

export async function signIn(email: string, password: string): Promise<Account> {
  const { data, error } = await (await server()).auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) {
    if (error.code === 'invalid_credentials') throw new Trouble('Почта или пароль не подходят.')
    if (error.status === 429) throw new Trouble('Слишком много попыток. Подождите несколько минут.')
    throw new Trouble(NO_NET)
  }
  return loadAccount(data.user.id, data.user.email ?? email)
}

/** Слова на телефоне, которые копились до аккаунта и ещё ничьи. 0: спрашивать не о чем. */
export async function wordsToMove(a: Account): Promise<number> {
  return baseOf(a.id) || firstBaseTaken() || readAccount() ? 0 : ownWordsCount()
}

/** Открывает базу этого человека. move: забрать слова, которые уже есть на телефоне. */
export async function enter(a: Account, move: boolean): Promise<void> {
  if (!baseOf(a.id)) {
    const first = move && !firstBaseTaken() && !readAccount()
    if (first) {
      await markAll(db)
      if ((await loadSettings()).welcomed) await db.sync.put({ key: HAD_WORDS, value: true })
    }
    giveBase(a.id, first ? FIRST_BASE : `${FIRST_BASE}-${a.id}`)
  }
  writeAccount(a)
  restart()
}

/** Другой человек это другая база, поэтому приложение открывается заново. */
function restart(): void {
  window.location.hash = ''
  window.location.reload()
}

export async function signOut(): Promise<void> {
  await quiet()
  await dropSession()
  writeAccount(null)
  restart()
}

export async function rename(name: string): Promise<void> {
  const a = readAccount()!
  const { error } = await (await server()).from('profiles').update({ name }).eq('id', a.id)
  if (error) throw new Trouble(NO_NET)
  writeAccount({ ...a, name })
}

/** После смены пароля сервер закрывает все прежние входы, поэтому сразу входим снова. */
export async function changePassword(next: string, current?: string): Promise<void> {
  const a = readAccount()!
  await call('account', { do: 'password', next, current })
  writeAccount(await signIn(a.email, next))
}

/** Удаляет человека с сервера, потом его слова с телефона (в начале следующего запуска, он тут же и начинается). */
export async function removeAccount(): Promise<void> {
  const a = readAccount()!
  await call('account', { do: 'remove', sure: true })
  await quiet()
  await dropSession()
  forgetBase(a.id)
  writeAccount(null)
  restart()
}
