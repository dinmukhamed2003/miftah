import { connect, expect, newPerson, serverOf, test, type Page } from './server.ts'
import { begin, begun, current, enter, finish, fits, read, signIn } from './pupil.ts'
import { today } from '../src/rules/day.ts'

/** Настоящей службы уведомлений в проверках нет: вместо неё заготовка, которая даёт телефону адрес. Остальное настоящее. */
test.use({
  // В тестовом Safari учебный сервер не видит запросов страницы, у которой есть service worker
  serviceWorkers: async ({ browserName }, use) => use(browserName === 'webkit' ? 'block' : 'allow'),
})

async function phone(page: Page, permission: NotificationPermission = 'default'): Promise<void> {
  await page.addInitScript((start) => {
    const KEY = 'proverka-adres'
    const make = (endpoint: string) => ({
      endpoint,
      options: { applicationServerKey: null },
      toJSON: () => ({ endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }),
      unsubscribe: async () => (localStorage.removeItem(KEY), true),
    })
    let now = (localStorage.getItem('proverka-razreshenie') as NotificationPermission | null) ?? start
    Object.defineProperty(Notification, 'permission', { get: () => now })
    Notification.requestPermission = async () => (localStorage.setItem('proverka-razreshenie', 'granted'), (now = 'granted'))
    PushManager.prototype.getSubscription = async () => (localStorage.getItem(KEY) ? make(localStorage.getItem(KEY)!) : null) as never
    PushManager.prototype.subscribe = async () => {
      localStorage.setItem(KEY, `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`)
      return make(localStorage.getItem(KEY)!) as never
    }
  }, permission)
}

test('включить, выбрать время, прислать пробное, выключить', async ({ page, server, browserName }) => {
  test.skip(browserName === 'webkit', 'в тестовом Safari на Windows нет приёма уведомлений')
  await phone(page)
  await enter(page)
  await expect(page.getByText('Сохранено')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.goto('#/nastroyki')
  const on = page.getByRole('button', { name: 'Включены' })
  const phones = async () => (await server.db.pg.query<{ tz: string; endpoint: string }>(`select tz, endpoint from public.phones where user_id = (select user_id from public.records where kind = 'decks' order by seq desc limit 1)`)).rows
  await expect(on).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Прислать пробное' })).toBeHidden()
  await on.click()
  await expect(on).toHaveAttribute('aria-pressed', 'true')
  expect(await phones()).toEqual([{ tz: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), endpoint: expect.stringContaining('fcm.googleapis.com') }])
  await fits(page)

  server.pushes = []
  await page.getByRole('button', { name: 'Прислать пробное' }).click()
  await expect(page.getByText('Отправили')).toBeVisible()
  expect(server.pushes.map((p) => p.body)).toEqual(['Пробное напоминание дошло. Остальные придут в выбранное время.'])

  await page.getByLabel('Утром').fill('06:30')
  await page.getByRole('button', { name: 'Воскресенье' }).click()
  await expect(page.getByRole('button', { name: 'Воскресенье' })).toHaveAttribute('aria-pressed', 'false')
  await page.goto('#/')
  await expect.poll(async () => (await server.db.pg.query<{ v: object }>(`select data -> 'value' as v from public.records where id = 'reminders' order by seq desc limit 1`)).rows[0]?.v).toEqual({ morning: '06:30', evening: '20:00', days: [1, 2, 3, 4, 5, 6] })

  // После нового запуска всё на месте
  await page.reload()
  await page.goto('#/nastroyki')
  await expect(on).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Утром')).toHaveValue('06:30')
  await page.getByRole('button', { name: 'Выключены' }).click()
  await expect(on).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(phones).toEqual([])

  // Вышел из аккаунта: на этом телефоне его напоминаний больше нет
  await on.click()
  await expect.poll(phones).toHaveLength(1)
  await page.getByRole('button', { name: 'Выйти' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Выйти' }).click()
  await expect(page.getByRole('button', { name: 'Продолжить в браузере' })).toBeVisible()
  expect(await phones()).toEqual([])
})

test('разрешение при первом запуске', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'в тестовом Safari на Windows нет приёма уведомлений')
  await phone(page)
  await page.goto('')
  const mail = await newPerson(serverOf(page.context()))
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await signIn(page, mail)
  await page.getByRole('button', { name: 'Дальше' }).click()
  await page.getByLabel('Вечером').fill('21:15')
  await fits(page)
  await page.getByRole('button', { name: 'Разрешить уведомления' }).click()
  await expect(page.getByText('Напоминания включены')).toBeVisible()
  await page.getByRole('button', { name: 'Начать' }).click()
  await page.getByRole('link', { name: 'Настройки' }).click()
  await expect(page.getByLabel('Вечером')).toHaveValue('21:15')
  await expect(page.getByRole('button', { name: 'Включены' })).toHaveAttribute('aria-pressed', 'true')
})

test('уведомления запрещены в телефоне: приложение объясняет, где включить', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'в тестовом Safari на Windows нет приёма уведомлений')
  await phone(page, 'denied')
  await enter(page)
  await page.goto('#/nastroyki')
  await expect(page.getByText('Уведомления для Мифтаха запрещены в телефоне')).toBeVisible()
  await fits(page)
})

test('на айфоне без значка на экране объясняет, что делать', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'это про айфон')
  // Так ведёт себя настоящий Safari: пока приложение не на экране «Домой», уведомлений нет
  await page.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'))
  await enter(page)
  await page.goto('#/nastroyki')
  await expect(page.getByText('только если Мифтах открыт со значка')).toBeVisible()
  await fits(page)
  await page.getByRole('link', { name: 'Как поставить значок' }).click()
  await expect(page.getByRole('heading', { name: 'Как установить' })).toBeVisible()
})

test('уведомление приходит, даже когда приложение закрыто, и ведёт в урок', async ({ playwright, browserName, server, baseURL }) => {
  test.skip(browserName === 'webkit', 'доставку умеет изображать только Chrome')
  // Облегчённый Chrome из обычных проверок запрещает уведомления всегда. Edge устроен так же, и он есть на любом Windows
  const browser = await playwright.chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ baseURL, locale: 'ru-RU' })
  await connect(context, server)
  await context.grantPermissions(['notifications'])
  const page = await context.newPage()
  await enter(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  const cdp = await context.newCDPSession(page)
  const ids: string[] = []
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => ids.push(...e.registrations.map((r) => r.registrationId)))
  await cdp.send('ServiceWorker.enable')
  await expect.poll(() => ids.length).toBeGreaterThan(0)
  const deliver = (data: string) => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(baseURL!).origin, registrationId: ids[0]!, data })
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data.url })))
  const url = `${baseURL}#/urok`
  await deliver(JSON.stringify({ web_push: 8030, notification: { title: 'Мифтах', body: 'Сегодня: 10 новых слов', navigate: url } }))
  await expect.poll(shown).toEqual([{ title: 'Мифтах', body: 'Сегодня: 10 новых слов', url }])
  await deliver('мусор')
  await expect.poll(shown).toEqual([{ title: 'Мифтах', body: 'Пора позаниматься', url: baseURL }])

  // Нажатие, когда приложение открыто
  const worker = context.serviceWorkers()[0]!
  const press = (to: string) =>
    worker.evaluate((u) => {
      const n = { close() {}, data: { url: u } }
      const e = new Event('notificationclick') as Event & { notification: unknown; waitUntil: (p: Promise<unknown>) => void }
      Object.assign(e, { notification: n, waitUntil: (p: Promise<unknown>) => void p.catch(() => null) })
      self.dispatchEvent(e)
    }, to)
  await press(url)
  await begun(page)
  await expect(page).toHaveURL(/#\/urok$/)
  // Начатое дело не прерывается
  await page.goto('#/slovo/novoe')
  await page.getByRole('textbox').first().fill('كَلْبٌ')
  await press(url)
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/#\/slovo\/novoe$/)
  await browser.close()
})

test('«Давайте вернёмся»: короткий урок из 5 слов или обычный', async ({ page }) => {
  const problems = await begin(page)
  await page.goto('#/vernemsya')
  await expect(page.getByRole('link', { name: 'Короткий: 5 новых слов' })).toBeVisible()
  await fits(page)
  // Семь слов ждут повторения: короткий урок берёт пять из них и ничего нового
  const ids = (await read<{ id: string }>(page, 'words')).slice(0, 7).map((w) => w.id)
  await page.evaluate(
    ([list, due]) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('miftah')
        open.onsuccess = () => {
          const tx = open.result.transaction(['progress', 'outbox'], 'readwrite')
          const store = tx.objectStore('progress')
          for (const id of list as string[]) {
            const get = store.get(id)
            get.onsuccess = () => store.put({ ...get.result, step: 2, due, startedAt: 1, updatedAt: Date.now() })
            // Как при настоящей записи: иначе вернётся то, что лежит на сервере
            tx.objectStore('outbox').put({ key: `progress|${id}`, kind: 'progress', id, mark: Math.random() })
          }
          tx.oncomplete = () => (open.result.close(), resolve())
        }
      }),
    [ids, today()] as const,
  )
  await page.reload()
  await page.getByRole('link', { name: 'Короткий: 5 слов на повторение' }).click()
  const kinds = await finish(page)
  expect(kinds).toHaveLength(5)
  await expect(page.getByText('На сегодня осталось: 2 повторить')).toBeVisible()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await begun(page)
  expect((await current(page))!.t).toBe('gap')
  expect(problems).toEqual([])
})
