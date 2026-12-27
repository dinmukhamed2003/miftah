import { generateRequestDetails } from 'web-push'
import { PUSH_KEY, SITE } from '../../../src/server/config.ts'
import type { Reminder } from '../../../src/rules/reminders.ts'

/** Куда слать: адрес и ключи телефона из таблицы phones. */
export interface Address {
  endpoint: string
  p256dh: string
  auth: string
}

/** gone: телефон больше не принимает, запись пора убрать. fail: не получилось сейчас. */
export type Send = (to: Address, what: Reminder) => Promise<'ok' | 'gone' | 'fail'>

const TITLE = 'Мифтах'
/** Телефон без связи: через 4 часа напоминание уже ни к чему. */
const TTL = 4 * 3600

/** Вид записи, который новые айфоны показывают сами, а остальные телефоны разбирает public/push-sw.js. */
export const message = ({ body, path }: Reminder): string =>
  JSON.stringify({ web_push: 8030, notification: { title: TITLE, body, lang: 'ru', dir: 'ltr', tag: 'miftah', navigate: `${SITE}#/${path}` } })

export const sender =
  (privateKey: string, post: typeof fetch = fetch): Send =>
  async (to, what) => {
    const q = generateRequestDetails({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, message(what), {
      vapidDetails: { subject: SITE, publicKey: PUSH_KEY, privateKey },
      TTL,
      urgency: 'high',
      // Недоставленное утреннее заменяется вечерним
      topic: 'miftah',
    })
    const { 'Content-Length': _, ...headers } = q.headers as Record<string, string>
    const r = await post(to.endpoint, {
      method: 'POST',
      headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])),
      body: new Uint8Array(q.body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch((e: unknown) => {
      console.error('Служба уведомлений недоступна', e)
      return null
    })
    if (!r) return 'fail'
    const text = await r.text()
    if (r.ok) return 'ok'
    if (r.status === 404 || r.status === 410) return 'gone'
    console.error('Служба уведомлений отказала', new URL(to.endpoint).host, r.status, text.slice(0, 200))
    return 'fail'
  }
