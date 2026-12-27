import { expect, test, type Page } from '@playwright/test'
import { phraseWords } from '../src/rules/phrase.ts'
import { begin, begun, build, current, finish, fits, nav, read, reply } from './pupil.ts'

interface Mark { id: string; step: number; due: string | null; errors: number; streak: number }
interface Row { id: string; ar: string; ru: string; paused: 0 | 1; starred: 0 | 1 }

/** Как будто слова пробной колоды уже начаты: одинаковые изменения всем или своё каждому. */
async function grown(page: Page, marks: Partial<Mark>[]): Promise<void> {
  await page.evaluate(
    (list) =>
      new Promise<void>((done) => {
        const open = indexedDB.open('miftah')
        open.onsuccess = () => {
          const t = open.result.transaction(['words', 'progress'], 'readwrite')
          t.objectStore('words').getAll().onsuccess = (e) => {
            const words = (e.target as IDBRequest<{ id: string; order: number }[]>).result.sort((a, b) => a.order - b.order)
            const store = t.objectStore('progress')
            words.forEach((w, i) => {
              store.get(w.id).onsuccess = (g) => store.put({ ...(g.target as IDBRequest).result, step: 1, due: '2099-01-01', startedAt: 1, ...list[i % list.length] })
            })
          }
          t.oncomplete = () => {
            open.result.close()
            done()
          }
        }
      }),
    marks,
  )
  await page.reload()
  await expect(page.getByRole('navigation')).toBeVisible()
}

const word = async (page: Page, ru: string) => (await read<Row>(page, 'words')).find((w) => w.ru === ru)!
const icon = (page: Page, name: string) => page.locator('.head').getByRole('button', { name })

test('Практика: пока ничего не начато, задания объясняют почему', async ({ page }) => {
  const problems = await begin(page)
  await nav(page, 'Практика').click()
  await expect(page.locator('.note')).toContainText('Сначала пройдите первый урок')
  for (const [name, text] of [['Спринт', 'Сначала пройдите первый урок'], ['Переведи предложение', 'Пока нет подходящих предложений'], ['Своё предложение', 'Сначала пройдите первый урок'], ['Ошибки дня', 'Сегодня ошибок нет']] as const) {
    await page.getByRole('link', { name }).click()
    await expect(page.getByText(text)).toBeVisible()
    await page.locator('.head').getByRole('button', { name: 'Назад' }).click()
    await expect(page.getByRole('heading', { name: 'Практика' })).toBeVisible()
  }
  expect(problems).toEqual([])
})

test('Спринт: 60 секунд, результат и личный рекорд', async ({ page }) => {
  await page.clock.install()
  const problems = await begin(page)
  await grown(page, [{}])
  const words = await read<Row>(page, 'words')
  await page.goto('#/sprint')
  await expect(page.getByText('Рекорда пока нет')).toBeVisible()
  const play = async (right: number, wrong: number) => {
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
    for (let i = 0; i < right + wrong; i++) {
      const ar = await page.locator('.face .ar').textContent()
      const ru = words.find((w) => w.ar === ar)!.ru
      const labels = await page.locator('.options .option').allTextContents()
      expect(labels).toHaveLength(4)
      const at = labels.indexOf(ru)
      await page.locator('.options .option').nth(i < right ? at : (at + 1) % 4).click()
      await expect(page.locator('.verdict')).toHaveText(i < right ? 'Верно' : 'Неверно')
      await page.clock.runFor(i < right ? 400 : 1300)
      await expect(page.locator('.verdict')).toHaveCount(0)
    }
    await page.clock.runFor(61_000)
    await expect(page.locator('.percent')).toHaveText(String(right))
    await page.clock.resume()
  }
  await page.getByRole('button', { name: 'Начать' }).click()
  await play(4, 1)
  await expect(page.getByText('Новый личный рекорд!')).toBeVisible()
  await expect(page.locator('.words li')).toHaveCount(1)
  await page.getByRole('button', { name: 'Ещё раз' }).click()
  await play(2, 0)
  await expect(page.getByText('Личный рекорд: 4')).toBeVisible()
  // Расписание прежнее
  expect((await read<Mark>(page, 'progress')).every((p) => p.step === 1 && p.due === '2099-01-01')).toBe(true)
  // Рекорд свой у каждого направления, ошибка видна в «Ошибках дня»
  await page.getByRole('button', { name: 'К практике' }).click()
  await expect(page.getByText('Осталось исправить: 1')).toBeVisible()
  await page.getByRole('link', { name: 'Спринт' }).click()
  await expect(page.getByText('Личный рекорд: 4')).toBeVisible()
  await page.getByText('С русского на арабский').click()
  await expect(page.getByText('Рекорда пока нет')).toBeVisible()
  expect(problems).toEqual([])
})

test('Переведи предложение: совпало, не совпало, «Засчитать»', async ({ page }) => {
  const problems = await begin(page)
  await grown(page, [{}])
  await page.goto('#/praktika')
  await page.getByRole('link', { name: 'Переведи предложение' }).click()
  await begun(page, 'phrase')
  const check = page.getByRole('button', { name: 'Проверить' })

  let s = (await current(page, 'phrase'))!
  let list = phraseWords(s.words[0]!.example)
  await expect(check).toBeDisabled()
  await build(page, list)
  // Нажатое слово возвращается вниз
  await page.locator('.built button').first().click()
  await expect(check).toBeDisabled()
  await build(page, [list[0]!])
  await check.click()
  await expect(page.locator('.sample')).toContainText('Отличается от образца')
  await page.getByRole('button', { name: 'Засчитать' }).click()
  await expect.poll(async () => (await current(page, 'phrase'))!.k).not.toBe(s.k)

  s = (await current(page, 'phrase'))!
  list = phraseWords(s.words[0]!.example)
  await build(page, list)
  await check.click()
  await expect(page.locator('.verdict')).toHaveText('Верно')
  await fits(page)
  await page.getByRole('button', { name: 'Дальше' }).click()
  await expect.poll(async () => (await current(page, 'phrase'))!.k).not.toBe(s.k)

  let wrong = 1
  const kinds = await finish(page, 'phrase', () => wrong-- <= 0)
  expect(new Set(kinds)).toEqual(new Set(['build']))
  await expect(page.locator('.words li')).toHaveCount(1)
  expect(problems).toEqual([])
})

test('Своё предложение: сохранить, изменить, удалить, не потерять написанное', async ({ page }) => {
  const problems = await begin(page)
  await grown(page, [{}])
  await page.goto('#/praktika')
  await page.getByRole('link', { name: 'Своё предложение' }).click()
  await expect(page.getByText('Приложение предложение не проверяет')).toBeVisible()
  const box = page.getByRole('textbox')
  const save = page.getByRole('button', { name: 'Сохранить' })
  await expect(save).toBeDisabled()
  await box.fill('هٰذَا بَيْتٌ')
  // Уйти, не сохранив: спросит
  await page.locator('.head').getByRole('button', { name: 'Назад' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Остаться' }).click()
  await expect(box).toHaveValue('هٰذَا بَيْتٌ')
  const offered = await page.locator('.offer').textContent()
  await save.click()
  // После сохранения предлагает следующее слово
  await expect(page.locator('.offer')).not.toHaveText(offered!)
  await expect(box).toHaveValue('')
  await fits(page)

  await page.getByRole('link', { name: 'Мои предложения: 1' }).click()
  await page.locator('.own').click()
  await box.fill('هٰذَا بَيْتٌ كَبِيرٌ')
  await save.click()
  await expect(page.locator('.own .ar-text')).toHaveText('هٰذَا بَيْتٌ كَبِيرٌ')
  await fits(page)
  await page.locator('.own').click()
  await page.getByRole('button', { name: 'Удалить предложение' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(page.getByText('Предложений пока нет')).toBeVisible()
  expect(problems).toEqual([])
})

test('Свои предложения копируются', async ({ page, browserName, context }) => {
  test.skip(browserName !== 'chromium', 'Буфер обмена можно прочитать только в Chromium')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await begin(page)
  await grown(page, [{}])
  await page.goto('#/svoyo')
  for (const text of ['أَنَا', 'أَنْتَ']) {
    await page.getByRole('textbox').fill(text)
    await page.getByRole('button', { name: 'Сохранить' }).click()
    await expect(page.getByRole('textbox')).toHaveValue('')
  }
  await page.getByRole('link', { name: 'Мои предложения: 2' }).click()
  await page.getByRole('button', { name: 'Скопировать предложение' }).first().click()
  await expect(page.getByText('Скопировано', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('أَنْتَ')
  await page.getByRole('button', { name: 'Скопировать все' }).click()
  await expect(page.getByText('Все предложения скопированы')).toBeVisible()
  // Windows хранит перенос строки как \r\n
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '')).toBe('أَنْتَ\nأَنَا')
})

test('Ошибки дня: повторять, пока не отвечу верно', async ({ page }) => {
  const problems = await begin(page)
  await grown(page, [{ step: 1, due: '2020-01-01' }, { step: 2 }])
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await begun(page)
  const missed = (await current(page))!
  let first = true
  await finish(page, 'lesson', () => !first || (first = false))
  await page.goto('#/oshibki-dnya')
  await expect(page.locator('.words li')).toHaveCount(1)
  await expect(page.locator('.words')).toContainText(missed.words[0]!.ru)
  await page.getByRole('button', { name: 'Повторить ошибки: 1' }).click()
  await begun(page, 'today')
  const s = (await current(page, 'today'))!
  await reply(page, s, false, 'today')
  await expect(page.getByText('0 из 1')).toBeVisible()
  await reply(page, (await current(page, 'today'))!, true, 'today')
  await expect(page.getByText('На все слова отвечено верно: 1')).toBeVisible()
  await page.goto('#/oshibki-dnya')
  await expect(page.locator('.words')).toContainText('исправлено')
  await expect(page.getByRole('button', { name: 'Повторить ошибки' })).toHaveCount(0)
  expect(problems).toEqual([])
})

test('Трудные: видны с Главной, «Повторить трудные»', async ({ page }) => {
  const problems = await begin(page)
  await expect(page.getByRole('link', { name: 'Трудные слова' })).toHaveCount(0)
  await grown(page, [{ errors: 3, streak: 2 }, {}, {}, {}, {}])
  await page.getByRole('link', { name: 'Трудные слова: 2' }).click()
  await expect(page.locator('.words')).toContainText('3 ошибки, верно подряд: 2 из 3')
  await page.getByRole('button', { name: 'Повторить трудные' }).click()
  expect(await finish(page, 'hard')).toHaveLength(2)
  await page.goto('')
  await expect(page.getByText('Готово')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Трудные слова' })).toHaveCount(0)
  expect(problems).toEqual([])
})

test('Отложить слово на карточке и вернуть', async ({ page }) => {
  const problems = await begin(page)
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await begun(page)
  const s = (await current(page))!
  const ru = s.words[0]!.ru
  await icon(page, 'Отложить слово').click()
  await expect(page.getByText('Слово отложено')).toBeVisible()
  await expect.poll(async () => (await current(page))!.k).not.toBe(s.k)
  expect((await word(page, ru)).paused).toBe(1)
  await fits(page)
  const learned = await finish(page)
  expect(learned.filter((k) => k.startsWith('meet'))).toHaveLength(9)
  await page.goto('#/kolody')
  await page.getByRole('link', { name: 'Отложенные слова: 1' }).click()
  await expect(page.locator('.words')).toContainText(ru)
  await fits(page)
  await page.getByRole('button', { name: 'Вернуть' }).click()
  await expect(page.getByText('Отложенных слов нет')).toBeVisible()
  expect((await word(page, ru)).paused).toBe(0)
  await page.goto('')
  await expect(page.getByText('0 повторить · 1 новое')).toBeVisible()
  expect(problems).toEqual([])
})

test('Отложить слово, когда виден разбор ответа', async ({ page }) => {
  await begin(page)
  await grown(page, [{ step: 2, due: '2020-01-01' }, {}, {}, {}, {}])
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await begun(page)
  const s = (await current(page))!
  await page.locator('.options .option').filter({ has: page.locator(`text="${s.words[0]!.ar}"`) }).first().click().catch(() => {})
  await expect(page.getByText('Слово выросло').or(page.locator('.verdict'))).not.toHaveCount(0)
  await icon(page, 'Отложить слово').click()
  await expect.poll(async () => (await word(page, s.words[0]!.ru)).paused).toBe(1)
  await expect.poll(async () => (await current(page))?.id).not.toBe(s.id)
  await finish(page)
  await expect(page.getByText('План на сегодня выполнен')).toBeVisible()
})

test('Важные: учить только их', async ({ page }) => {
  const problems = await begin(page)
  await page.goto('#/vazhnye')
  await expect(page.getByText('Здесь будут слова, отмеченные звёздочкой')).toBeVisible()
  await page.goto('')
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await begun(page)
  const ru = (await current(page))!.words[0]!.ru
  await icon(page, 'Важное').click()
  await expect.poll(async () => (await word(page, ru)).starred).toBe(1)
  await page.goto('#/kolody')
  await page.getByRole('link', { name: 'Важные слова: 1' }).click()
  await expect(page.locator('.words')).toContainText(ru)
  await page.getByRole('button', { name: 'Учить только важные' }).click()
  // Урок уже начат в другом месте: приложение спрашивает, что делать
  await page.getByRole('dialog').getByRole('button', { name: 'Начать другой' }).click()
  await begun(page)
  await expect.poll(async () => (await read<{ id: string; run: { learn: string[] } }>(page, 'runs')).find((r) => r.id === 'lesson')!.run.learn.length).toBe(1)
  await finish(page)
  expect(problems).toEqual([])
})

test('Прогресс: числа, график, выбор дня', async ({ page }) => {
  const problems = await begin(page)
  await nav(page, 'Прогресс').click()
  await expect(page.getByText('График появится после первого урока')).toBeVisible()
  await page.goto('')
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await finish(page)
  await page.goto('')
  await expect(page.getByText('1 день подряд')).toBeVisible()
  await nav(page, 'Прогресс').click()
  await expect(page.locator('.facts').first()).toContainText('100%')
  await expect(page.locator('.stack .facts')).toContainText('10')
  await expect(page.getByText('Выучено слов: 0 из 10')).toBeVisible()
  const slider = page.getByRole('slider')
  await expect(slider).toHaveAttribute('aria-valuetext', 'сегодня: 10 новых слов, 0 повторений')
  await fits(page)
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.5, box.y + 60)
  await expect(slider).toHaveAttribute('aria-valuetext', /: 0 новых слов, 0 повторений$/)
  await slider.press('End')
  await expect(page.locator('.readout')).toContainText('10 новых слов')
  await page.getByText('Показать числами').click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  expect(problems).toEqual([])
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`Рост слова и ключ, движение: ${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await begin(page)
    await grown(page, [{ step: 4, due: '2020-01-01' }, {}, {}, {}, {}, {}, {}, {}, {}, {}])
    await page.getByRole('link', { name: 'УЧИТЬ' }).click()
    await begun(page)
    const s = (await current(page))!
    if (s.t === 'write') {
      await page.getByRole('textbox').fill(s.words[0]!.ar)
      await page.getByRole('button', { name: 'Проверить' }).click()
    } else await page.locator('.options .option').filter({ has: page.locator(`text="${s.words[0]!.ar}"`) }).first().click()
    await expect(page.locator('.grow')).toContainText('Слово выросло')
    await expect(page.locator('.plant')).toContainText('🌳')
    const ms = (sel: string) => page.locator(sel).evaluate((e) => parseFloat(getComputedStyle(e).animationName === 'none' ? '0' : getComputedStyle(e).animationDuration) * 1000)
    const grow = await ms('.plant .now')
    await page.getByRole('button', { name: 'Дальше' }).click()
    await expect(page.getByText('План на сегодня выполнен')).toBeVisible()
    const key = await ms('.lock .key')
    if (motion === 'reduce') expect([grow, key].every((n) => n < 1)).toBe(true)
    else expect([grow, key].every((n) => n >= 200 && n <= 300)).toBe(true)
  })
}
