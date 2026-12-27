import { expect, newPerson, PASSWORD, serverOf, type Page } from './server.ts'
import { phraseWords } from '../src/rules/phrase.ts'

/** «Ученик»: видит текущее задание так же, как приложение, и нажимает кнопки на экране. */

export interface Seen {
  k: number
  t: 'gap' | 'write' | 'card' | 'choice' | 'meet' | 'pairs' | 'build'
  id?: string
  ids?: string[]
  role?: string
  dir?: string
  words: SeenWord[]
}

interface SeenWord {
  id: string
  ar: string
  ru: string
  example: string
}

export const read = <T,>(page: Page, store: string): Promise<T[]> =>
  page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('miftah')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const all = open.result.transaction(name).objectStore(name).getAll()
          all.onsuccess = () => {
            open.result.close()
            resolve(all.result)
          }
        }
      }),
    store,
  ) as Promise<T[]>

export async function current(page: Page, kind = 'lesson'): Promise<Seen | null> {
  const row = (await read<{ id: string; run: { tasks: Seen[] } }>(page, 'runs')).find((r) => r.id === kind)
  const task = row?.run.tasks[0]
  if (!task) return null
  const words = await read<SeenWord>(page, 'words')
  return { ...task, words: (task.ids ?? [task.id!]).map((id) => words.find((w) => w.id === id)!) }
}

/** Занятие началось и записано. */
export const begun = (page: Page, kind = 'lesson') => expect.poll(async () => (await current(page, kind)) !== null, { intervals: [20, 50, 100] }).toBe(true)

const changed = async (page: Page, kind: string, k: number) =>
  expect.poll(async () => (await current(page, kind))?.k ?? 0, { intervals: [20, 50, 100] }).not.toBe(k)

/** Отвечает на одно задание. ok = false: нарочно ошибается. */
export async function reply(page: Page, seen: Seen, ok = true, kind = 'lesson'): Promise<void> {
  const next = page.getByRole('button', { name: 'Дальше' })
  const word = seen.words[0]!
  if (seen.t === 'meet') await next.click()
  else if (seen.t === 'pairs') {
    for (const w of seen.words) {
      await page.locator('.columns .option', { hasText: w.ru }).filter({ has: page.locator(`text="${w.ru}"`) }).first().click()
      await page.locator('.columns .option').filter({ has: page.locator(`text="${w.ar}"`) }).first().click()
    }
  } else if (seen.t === 'write') {
    const box = page.getByRole('textbox', { name: 'Напишите по-арабски' })
    await box.fill(ok ? word.ar.normalize('NFD').replace(/[\u064B-\u0652]/g, '').normalize('NFC') : 'ززز')
    await page.getByRole('button', { name: 'Проверить' }).click()
    await expect(page.locator('.verdict')).toContainText(ok ? 'Верно' : 'Неверно')
    await next.click()
  } else if (seen.t === 'build') {
    const list = phraseWords(word.example)
    await build(page, ok ? list : [...list].reverse())
    await page.getByRole('button', { name: 'Проверить' }).click()
    if (ok) await next.click()
    else await page.getByRole('button', { name: 'Это ошибка' }).click()
  } else if (await page.getByRole('button', { name: 'Показать перевод' }).isVisible()) {
    await page.getByRole('button', { name: 'Показать перевод' }).click()
    await page.getByRole('button', { name: ok ? 'Знаю' : 'Не знаю', exact: true }).click()
  } else {
    const text = seen.t === 'choice' && seen.dir === 'ar-ru' ? word.ru : word.ar
    const options = page.locator('.options .option')
    await expect(options).toHaveCount(4)
    const labels = await options.evaluateAll((list) => list.map((o) => o.textContent))
    const right = labels.indexOf(text)
    expect(right).toBeGreaterThanOrEqual(0)
    await options.nth(ok ? right : (right + 1) % 4).click()
    await expect(page.locator('.verdict')).toHaveText(ok ? 'Верно' : 'Неверно')
    // Верный ответ в «Выборе» сам ведёт дальше
    await next.click({ timeout: 500 }).catch(() => {})
  }
  await changed(page, kind, seen.k)
}

/** Собирает предложение нажатиями. */
export async function build(page: Page, words: string[]): Promise<void> {
  for (const w of words) await page.locator('.pool button:visible').filter({ has: page.locator(`text="${w}"`) }).first().click()
}

/** До конца занятия. Возвращает виды заданий по порядку. */
export async function finish(page: Page, kind = 'lesson', decide: (s: Seen) => boolean = () => true): Promise<string[]> {
  const kinds: string[] = []
  await begun(page, kind)
  for (let s = await current(page, kind); s; s = await current(page, kind)) {
    kinds.push(s.t + (s.dir ? `:${s.dir}` : ''))
    await reply(page, s, decide(s), kind)
  }
  return kinds
}

// ---------- Общее для всех проверок ----------

export async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.getByLabel('Почта').fill(email)
  await page.getByLabel('Пароль', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
}

/** Вопросы первого запуска: сколько слов в день и когда напоминать. */
export async function welcome(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Дальше' }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
}

/** Дальше без связи: BEZ_SVYAZI=1 прогоняет обычные проверки так, будто интернета нет. В тестовом Safari на Windows только молчит сервер. */
async function disconnect(page: Page): Promise<void> {
  await expect(page.getByText('Сохранено')).toBeVisible({ timeout: 15_000 })
  serverOf(page.context()).down = true
  if (page.context().browser()!.browserType().name() === 'webkit') return
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.context().setOffline(true)
}

/** Первый запуск нового человека: установку пропускаем, входим, оставляем 10 слов в день и обычное время напоминаний. */
export async function enter(page: Page): Promise<string> {
  serverOf(page.context()).down = false
  const email = await newPerson(serverOf(page.context()))
  await page.goto('')
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await signIn(page, email)
  await welcome(page)
  if (process.env.BEZ_SVYAZI) await disconnect(page)
  return email
}

export async function begin(page: Page): Promise<string[]> {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  // Без связи браузер сам пишет о каждом неудавшемся запросе
  page.on('console', (m) => m.type() === 'error' && !(process.env.BEZ_SVYAZI && /ERR_INTERNET_DISCONNECTED|access control checks|Failed to load resource/.test(m.text())) && problems.push(m.text()))
  await enter(page)
  await expect(page.getByRole('link', { name: 'УЧИТЬ' })).toBeVisible()
  return problems
}

export const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })

/** Ничего не вылезает вбок. */
export async function fits(page: Page): Promise<void> {
  const extra = await page.evaluate(() => {
    const w = document.documentElement.clientWidth
    return [...document.querySelectorAll('.app *')]
      .filter((e) => !e.closest('.leave, .face, .sr') && (e.getBoundingClientRect().right > w + 1 || e.getBoundingClientRect().left < -1))
      .map((e) => `${e.tagName}.${e.className}`)
  })
  expect(extra).toEqual([])
}
