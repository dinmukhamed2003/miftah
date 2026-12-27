import type { SupabaseClient } from '@supabase/supabase-js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { readAccount } from '../db/base.ts'
import { db } from '../db/schema.ts'
import { isInstalled } from '../hooks.ts'
import { call } from './account.ts'
import { server } from './client.ts'
import { PUSH_KEY } from './config.ts'
import { NO_NET, Trouble } from './trouble.ts'

/** Напоминания включает каждый телефон для себя: разрешение он даёт сам. Время и дни общие, они лежат в настройках. */

/** Отметка в базе: этот телефон просили напоминать, и сервер его знает. */
const PHONE = 'phone'

/** install: сначала нужен значок на экране. old: телефон так не умеет. denied: уведомления запрещены в самом телефоне. */
export type ReminderState = 'account' | 'install' | 'old' | 'denied' | 'off' | 'on'

const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const isApple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export async function reminderState(): Promise<ReminderState> {
  // Первым делом база: иначе экран не заметит, что отметка изменилась
  const wanted = await db.sync.get(PHONE)
  if (!readAccount()) return 'account'
  if (!able()) return isApple() && !isInstalled() ? 'install' : 'old'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted' || !wanted) return 'off'
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off'
}

/** Проверяется заново, когда человек вернулся из настроек телефона. */
export function useReminderState(): ReminderState | undefined {
  const [seen, setSeen] = useState(0)
  useEffect(() => {
    const look = () => setSeen((n) => n + 1)
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  return useLiveQuery(reminderState, [seen])
}

const keyBytes = () => Uint8Array.from(atob(PUSH_KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** Подписка, сделанная со старым ключом, уже не действует: нужна новая. */
function fresh(s: PushSubscription): boolean {
  const key = s.options.applicationServerKey
  const ours = keyBytes()
  return !key || new Uint8Array(key).every((b, i) => b === ours[i])
}

async function subscribe(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const old = await reg.pushManager.getSubscription()
  if (old && fresh(old)) return old
  await old?.unsubscribe()
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() })
}

/** Сообщает серверу адрес и пояс телефона. false: адрес числится за другим человеком. */
async function tell(c: SupabaseClient, sub: PushSubscription): Promise<boolean> {
  const { endpoint, keys } = sub.toJSON()
  const known = await c.from('phones').select('id,tz').eq('endpoint', endpoint!).limit(1)
  if (known.error) throw new Error(known.error.message)
  const row = known.data[0] as { id: string; tz: string } | undefined
  if (row?.tz === zone()) return true
  const { error } = row
    ? await c.from('phones').update({ tz: zone() }).eq('id', row.id)
    : await c.from('phones').insert({ endpoint, p256dh: keys!.p256dh, auth: keys!.auth, tz: zone() })
  if (error?.code === '23505') return false
  if (error) throw new Error(error.message)
  return true
}

const ready = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, no) => setTimeout(() => no(new Trouble('Приложение ещё загружается. Попробуйте через минуту.')), 20_000)),
  ])

/** Вызывать только по нажатию: иначе телефон не покажет вопрос о разрешении. */
export async function turnOn(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') return
  const reg = await ready()
  const connect = () =>
    subscribe(reg).catch((e: unknown) => {
      console.error(e)
      throw new Trouble('Телефон не смог подключиться к службе уведомлений. Проверьте интернет и попробуйте ещё раз.')
    })
  let sub = await connect()
  try {
    const c = await server()
    if (!(await tell(c, sub))) {
      await sub.unsubscribe()
      sub = await connect()
      if (!(await tell(c, sub))) throw new Error('Адрес занят')
    }
  } catch (e) {
    console.error(e)
    throw new Trouble(NO_NET)
  }
  await db.sync.put({ key: PHONE, value: sub.endpoint })
}

/** Выключает на этом телефоне. Без связи сервер узнает об этом сам: служба уведомлений ответит, что адреса больше нет. */
export async function turnOff(): Promise<void> {
  await db.sync.delete(PHONE)
  if (!able()) return
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (!sub) return
  await sub.unsubscribe().catch(() => false)
  await (await server()).from('phones').delete().eq('endpoint', sub.endpoint).then(null, () => null)
}

export async function sendTest(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) throw new Trouble('Напоминания на этом телефоне выключены. Включите их снова.')
  await call('account', { do: 'test', endpoint: sub.endpoint })
}

let told = ''
/** Раз за запуск, а ещё после смены пояса: сервер должен знать, где телефон и какой у него адрес сейчас. */
export async function keepPhone(c: SupabaseClient): Promise<void> {
  const saved = (await db.sync.get(PHONE))?.value
  if (!saved || !able() || Notification.permission !== 'granted' || told === zone()) return
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return
  const sub = await subscribe(reg)
  if (!(await tell(c, sub))) return
  if (saved !== sub.endpoint) {
    await c.from('phones').delete().eq('endpoint', saved)
    await db.sync.put({ key: PHONE, value: sub.endpoint })
  }
  told = zone()
}
