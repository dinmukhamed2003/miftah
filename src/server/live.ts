import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { readAccount, writeAccount } from '../db/base.ts'
import { db } from '../db/schema.ts'
import { loadSettings } from '../db/settings.ts'
import { dropUntouchedTrial, seedTrialDeck } from '../db/store.ts'
import { snapshot } from '../router.ts'
import { kindOf } from '../study.ts'
import { HAD_WORDS, loadAccount } from './account.ts'
import { server } from './client.ts'
import { keepPhone } from './reminders.ts'
import { exchange, NeedLogin, pullSkipped } from './sync.ts'

/** Когда отправлять: при открытии, при появлении связи, после урока и вскоре после правок. */

/** wait: связи нет или ещё не пробовали. ok: последний обмен прошёл. login: сервер просит войти снова. */
export type Phase = 'wait' | 'busy' | 'ok' | 'login'

/** Первый полный обмен на этом телефоне прошёл. */
const FIRST = 'first'
const SOON = 4000
const RETRY = 60_000

let phase: Phase = 'wait'
const listeners = new Set<() => void>()
const set = (p: Phase) => {
  phase = p
  listeners.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const usePhase = (): Phase => useSyncExternalStore(subscribe, () => phase)

const firstDone = async (): Promise<boolean> => (await db.sync.get(FIRST)) !== undefined
/** Можно открывать: слова уже приехали с сервера или были на телефоне до аккаунта. */
export const canOpen = async (): Promise<boolean> => (await firstDone()) || (await db.sync.get(HAD_WORDS)) !== undefined

let running: Promise<void> | null = null
let again = false
let timer = 0

/** Две вкладки не должны обмениваться одновременно. */
const alone = (work: () => Promise<void>): Promise<void> => (navigator.locks ? navigator.locks.request('miftah-obmen', work) : work())

async function round(): Promise<void> {
  const me = readAccount()
  if (!me) return
  const c = await server()
  const { data, error } = await c.auth.getSession()
  if (!data.session) {
    // Пропуск устарел, а интернета нет: это не повод просить пароль
    if (error?.name === 'AuthRetryableFetchError') throw error
    throw new NeedLogin()
  }
  if (data.session.user.id !== me.id) throw new NeedLogin()
  const first = !(await firstDone())
  if (first) {
    const { data: seeded, error: e } = await c.from('records').select('id').eq('kind', 'settings').eq('id', 'seeded').limit(1)
    if (e) throw new Error(e.message)
    if (seeded.length > 0) await dropUntouchedTrial()
  }
  await pullSkipped(db, c)
  await exchange(db, c, me.id)
  if (first) {
    if (!(await loadSettings()).seeded) await seedTrialDeck()
    await db.sync.put({ key: FIRST, value: true })
  }
  // Имя могли сменить на другом телефоне
  const fresh = await loadAccount(me.id, me.email)
  if (readAccount()?.id === me.id) writeAccount(fresh)
  await keepPhone(c).catch(console.info)
}

export function syncNow(): Promise<void> {
  if (!readAccount()) return Promise.resolve()
  again = running !== null
  return (running ??= (async () => {
    clearTimeout(timer)
    set('busy')
    try {
      await alone(round)
      set('ok')
    } catch (e) {
      const login = e instanceof NeedLogin
      if (!login) console.info('Обмен отложен:', e)
      set(login ? 'login' : 'wait')
      if (!login) timer = window.setTimeout(() => void syncNow(), RETRY)
    } finally {
      running = null
    }
    if (again && phase === 'ok') await syncNow()
  })())
}

const inLesson = () => kindOf(snapshot().split(/[/?]/)[0] ?? '') !== undefined
/** Одним чтением. Перебор по записи после загрузки большого списка длится секунды, и всё это время база занята. */
const unsent = async () => (await db.outbox.toArray()).filter((o) => !o.refused).length
const sendIfAny = async () => {
  if ((await unsent()) > 0) await syncNow()
}

let started = false
export function startSync(): void {
  if (started || !readAccount()) return
  started = true
  void syncNow()
  window.addEventListener('online', () => void syncNow())
  document.addEventListener('visibilitychange', () => void (document.hidden ? sendIfAny() : syncNow()))
  // Посреди урока не отвлекаемся: отправим, когда он закончится
  window.addEventListener('hashchange', () => !inLesson() && void sendIfAny())
  liveQuery(unsent).subscribe((n) => {
    if (n === 0 || phase === 'login') return
    clearTimeout(timer)
    timer = window.setTimeout(() => !inLesson() && void syncNow(), phase === 'wait' ? RETRY : SOON)
  })
}
