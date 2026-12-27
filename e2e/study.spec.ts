import { expect, test, type Page } from '@playwright/test'
import { begin, begun, current, finish, fits, nav, read, reply } from './pupil.ts'

interface Mark { id: string; step: number; due: string | null; errors: number; streak: number; startedAt: number | null }
const learn = (page: Page) => page.getByRole('link', { name: 'УЧИТЬ' }).click()
const undo = (page: Page) => page.getByRole('button', { name: 'Отменить последний ответ' })
const progress = async (page: Page, id: string) => (await read<Mark>(page, 'progress')).find((p) => p.id === id)!

/** Меняет прогресс прямо в базе: как будто прошло время. */
const setProgress = (page: Page, steps: number[]) =>
  page.evaluate(
    (list) =>
      new Promise<void>((done) => {
        const open = indexedDB.open('miftah')
        open.onsuccess = () => {
          const t = open.result.transaction(['progress', 'words'], 'readwrite')
          t.objectStore('words').getAll().onsuccess = (e) => {
            const words = (e.target as IDBRequest).result.sort((a: { order: number }, b: { order: number }) => a.order - b.order)
            const store = t.objectStore('progress')
            words.forEach((w: { id: string }, i: number) => {
              if (list[i]) store.get(w.id).onsuccess = (r) => store.put({ ...(r.target as IDBRequest).result, step: list[i], due: '2020-01-01', startedAt: 1 })
            })
          }
          t.oncomplete = () => {
            open.result.close()
            done()
          }
        }
      }),
    steps,
  )

test('первый урок целиком', async ({ page }) => {
  const problems = await begin(page)
  await learn(page)
  await begun(page)
  await fits(page)
  const kinds = await finish(page)
  expect(kinds.filter((k, i) => k !== kinds[i - 1])).toEqual(['meet', 'choice:ar-ru', 'choice:ru-ar', 'pairs', 'card'])
  await expect(page.getByRole('heading', { name: 'Итог дня' })).toBeVisible()
  await expect(page.locator('.facts')).toContainText('10')
  await expect(page.getByText('План на сегодня выполнен')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Пройти тест' })).toBeVisible()
  await fits(page)
  await page.getByRole('button', { name: 'На главную' }).click()
  await expect(page.getByText('Готово')).toBeVisible()
  await expect(page.getByText('Выучено: 10 слов')).toBeVisible()
  expect((await read<Mark>(page, 'progress')).every((p) => p.step === 1 && p.due !== null)).toBe(true)
  expect(problems).toEqual([])
})

test('урок прервали и закрыли приложение: продолжается с того же места', async ({ page }) => {
  const problems = await begin(page)
  await learn(page)
  await begun(page)
  for (let i = 0; i < 12; i++) await reply(page, (await current(page))!)
  const before = (await current(page))!
  await page.getByRole('button', { name: 'Назад' }).click()
  // Иначе перезагрузка обгоняет переход назад
  await expect(page.getByRole('link', { name: 'Продолжить урок' })).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: 'Продолжить урок' }).click()
  await expect(page.getByText('12 из 50')).toBeVisible()
  expect((await current(page))!.k).toBe(before.k)
  // Перезагрузка прямо посреди урока
  await page.reload()
  await expect(page.getByText('12 из 50')).toBeVisible()
  await reply(page, before)
  await expect(page.getByText('13 из 50')).toBeVisible()
  expect(problems).toEqual([])
})

test('второй день: пропуск, письмо, ошибка и «Отменить»', async ({ page }) => {
  const problems = await begin(page)
  await setProgress(page, [3, 3, 5, 5])
  await page.reload()
  await expect(page.getByText('4 повторить · 6 новых')).toBeVisible()
  await learn(page)
  await begun(page)
  const gap = (await current(page))!
  expect(gap.t).toBe('gap')
  await expect(page.locator('.gap')).toBeVisible()
  await fits(page)
  // Ошибка опускает на две ступени, «Отменить» возвращает как было
  const old = await progress(page, gap.id!)
  const labels = await page.locator('.option').allTextContents()
  await page.locator('.option').nth((labels.indexOf(gap.words[0]!.ar) + 1) % 4).click()
  await expect(page.locator('.verdict')).toHaveText('Неверно')
  await expect(page.locator('.hl')).toBeVisible()
  await expect.poll(async () => (await progress(page, gap.id!)).step).toBe(1)
  await undo(page).click()
  await expect(page.locator('.verdict')).toBeHidden()
  await expect(page.locator('.gap')).toBeVisible()
  const { step, due, errors, streak } = await progress(page, gap.id!)
  expect({ step, due, errors, streak }).toEqual({ step: old.step, due: old.due, errors: old.errors, streak: old.streak })
  await expect(undo(page)).toBeDisabled()
  await reply(page, (await current(page))!)
  expect((await progress(page, gap.id!)).step).toBe(4)

  // Письмо
  while ((await current(page))!.t !== 'write') await reply(page, (await current(page))!)
  const write = (await current(page))!
  await expect(page.getByRole('textbox')).toBeFocused()
  await page.getByRole('button', { name: 'Не помню' }).click()
  await expect(page.locator('.verdict')).toContainText('Неверно')
  await expect(page.locator('.big')).toHaveText(write.words[0]!.ar)
  await page.getByRole('button', { name: 'Дальше' }).click()
  await expect.poll(async () => (await progress(page, write.id!)).step).toBe(3)
  // Слово с ошибкой вернулось в этом же занятии, ступень больше не меняется
  const kinds: string[] = []
  for (let s = await current(page); s && s.t !== 'meet'; s = await current(page)) {
    kinds.push(s.id!)
    await reply(page, s)
  }
  expect(kinds).toContain(write.id)
  expect((await progress(page, write.id!)).step).toBe(3)
  await expect(page.getByRole('heading', { name: 'Знакомство' })).toBeVisible()
  expect(problems).toEqual([])
})

test('письмо: другое слово с тем же переводом и мягкая проверка', async ({ page }) => {
  await begin(page)
  await page.goto('#/slovo/novoe')
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('مَدْرَسَةٌ')
  await page.getByLabel('Перевод', { exact: true }).fill('дом, жилище')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Сохранено')).toBeVisible()
  await setProgress(page, [0, 0, 5])
  await page.reload()
  await page.goto('#/')
  await learn(page)
  await begun(page)
  const box = page.getByRole('textbox')
  const check = page.getByRole('button', { name: 'Проверить' })
  await box.fill('مدرسه')
  await check.click()
  await expect(page.getByText('Верно, но сейчас учим другое слово')).toBeVisible()
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('')
  await box.fill('بيت')
  await box.press('Enter')
  await expect(page.locator('.verdict')).toHaveText('Верно')
})

test('«Уже знаю» и правка слова прямо из урока', async ({ page }) => {
  await begin(page)
  await learn(page)
  await begun(page)
  const first = (await current(page))!
  await page.getByRole('button', { name: 'Уже знаю' }).click()
  await expect(page.getByText('0 из 45')).toBeVisible()
  await expect(page.locator('.face .meaning')).toHaveText('ручка')
  await page.getByRole('button', { name: 'Изменить слово' }).click()
  await page.getByLabel('Перевод', { exact: true }).fill('ручка, перо')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.locator('.face .meaning')).toHaveText('ручка, перо')
  await expect(page.getByText('0 из 45')).toBeVisible()
  // Удалили слово во время урока: урок идёт дальше без него
  await page.getByRole('button', { name: 'Изменить слово' }).click()
  await page.getByRole('button', { name: 'Удалить слово' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(page.locator('.face .meaning')).toHaveText('дом')
  await expect(page.getByText('0 из 40')).toBeVisible()
  await finish(page)
  await expect(page.getByRole('heading', { name: 'Итог дня' })).toBeVisible()
  expect(await progress(page, first.id!)).toMatchObject({ known: 1, step: 0 })
})

test('в паре «Отменить» возвращает пару на место', async ({ page }) => {
  await begin(page)
  await learn(page)
  await begun(page)
  while ((await current(page))!.t !== 'pairs') await reply(page, (await current(page))!)
  const pairs = (await current(page))!
  const [a, b] = pairs.words
  const tap = (text: string) => page.locator('.columns .option').filter({ has: page.locator(`text="${text}"`) }).first().click()
  await tap(a!.ru)
  await tap(b!.ar)
  await expect(page.locator('.option.no')).toHaveCount(2)
  await tap(a!.ru)
  await tap(a!.ar)
  await expect(page.locator('.option.done')).toHaveCount(2)
  await expect.poll(async () => (await current(page))!.ids).toHaveLength(4)
  await undo(page).click()
  await expect(page.locator('.option.done')).toHaveCount(0)
  await expect(page.locator('.columns .option')).toHaveCount(10)
  await reply(page, (await current(page))!)
})

test('тест: процент, список ошибок, «Повторить ошибки»', async ({ page }) => {
  const problems = await begin(page)
  await nav(page, 'Колоды').click()
  await page.getByRole('link', { name: /Пробная/ }).click()
  await page.getByRole('button', { name: 'Тест по колоде' }).click()
  await begun(page, 'test')
  let misses = 0
  await finish(page, 'test', (s) => s.t === 'pairs' || misses++ >= 2)
  await expect(page.locator('.percent')).toHaveText('80%')
  await expect(page.getByText('Верно 8 из 10')).toBeVisible()
  await expect(page.locator('.words > li')).toHaveCount(2)
  await fits(page)
  await page.getByRole('button', { name: 'Повторить ошибки' }).click()
  await begun(page, 'mistakes')
  expect(await finish(page, 'mistakes')).toHaveLength(2)
  await expect(page.getByText('Все слова отмечены «Знаю»: 2')).toBeVisible()
  // Тест не меняет расписание
  expect((await read<Mark>(page, 'progress')).every((p) => p.step === 0 && p.due === null)).toBe(true)
  expect(problems).toEqual([])
})

test('план выполнен: «Ещё 5 слов», потом следующая колода', async ({ page }) => {
  await begin(page)
  await page.getByRole('link', { name: 'Настройки' }).click()
  await page.getByRole('button', { name: 'Своё' }).click()
  await page.getByLabel('Своё число слов в день').fill('3')
  await page.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByText('0 повторить · 3 новых')).toBeVisible()
  await learn(page)
  await begun(page)
  await finish(page)
  await page.getByRole('button', { name: 'Ещё 5 слов' }).click()
  await expect(page.getByText('0 из 25')).toBeVisible()
  await finish(page)
  await page.getByRole('button', { name: 'На главную' }).click()
  await expect(page.getByText('Выучено: 8 слов')).toBeVisible()
  await page.getByRole('button', { name: 'Ещё 5 слов' }).click()
  await begun(page)
  await finish(page)
  await page.getByRole('button', { name: 'На главную' }).click()
  await expect(page.getByText('Готово')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ещё 5 слов' })).toBeHidden()
})
