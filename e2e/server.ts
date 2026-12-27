import { test as base, type BrowserContext } from '@playwright/test'
import { SERVER_URL } from '../src/server/config.ts'
import { FakeServer } from '../tests/server/fake.ts'

export { expect, type Page } from '@playwright/test'

/** Все проверки идут на готовой сборке, но вместо настоящего сервера отвечает учебный: tests/server/fake.ts. */

const servers = new WeakMap<BrowserContext, FakeServer>()
export const serverOf = (context: BrowserContext) => servers.get(context)!

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' }

/** Направляет запросы телефона на учебный сервер. */
export async function connect(context: BrowserContext, server: FakeServer): Promise<void> {
  servers.set(context, server)
  await context.route(`${SERVER_URL}/**`, async (route) => {
    const q = route.request()
    if (server.down) return route.abort('internetdisconnected')
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const r = await server.handle({ method: q.method(), url: q.url(), headers: await q.allHeaders(), body: q.postDataBuffer() })
    await route
      .fulfill({ status: r.status, headers: { ...CORS, 'content-type': r.type ?? 'application/json' }, body: r.body instanceof Uint8Array ? Buffer.from(r.body) : r.status === 204 ? '' : JSON.stringify(r.body) })
      // Страницу закрыли, не дождавшись ответа
      .catch(() => null)
  })
}

export const test = base.extend<{ server: FakeServer }, { fake: FakeServer }>({
  fake: [
    async ({}, use) => {
      const s = await FakeServer.start()
      await s.addUser('hozyain@example.com', PASSWORD, 'Хозяин')
      await use(s)
    },
    { scope: 'worker' },
  ],
  server: async ({ fake }, use) => {
    fake.down = false
    await use(fake)
  },
  context: async ({ context, server }, use) => {
    await connect(context, server)
    await use(context)
  },
})

export const PASSWORD = 'dlinnyi-parol'
let n = 0

/** Новый человек, у которого ещё ничего нет. */
export async function newPerson(server: FakeServer, name = 'Ученик'): Promise<string> {
  const email = `uchenik-${Date.now()}-${n++}@example.com`
  await server.addUser(email, PASSWORD, name)
  return email
}
