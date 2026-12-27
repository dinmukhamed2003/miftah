import { connect, expect, test, type Page } from './server.ts'
import { enter, read } from './pupil.ts'

async function openExcel(page: Page, file: string) {
  await enter(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Добавить' }).click()
  await page.getByRole('link', { name: 'Загрузить из Excel' }).click()
  await page.getByLabel('Выбрать файл').setInputFiles(`e2e/fixtures/${file}`)
}

test('загрузка из Excel: колонки, ошибки, повторы, место в примере', async ({ page }) => {
  await openExcel(page, 'primer.xlsx')
  // «Книга» совпала полностью и пропускается, «дом, жилище» предлагается добавить
  await expect(page.getByText('Повторы: 2')).toBeVisible()
  await expect(page.getByText('С ошибками, не загрузятся: 1')).toBeVisible()
  await page.getByRole('button', { name: /С ошибками/ }).click()
  await expect(page.getByText('Строка 6: нет слова')).toBeVisible()
  await page.getByRole('group', { name: 'Что сделать с повтором' }).nth(1).getByRole('button', { name: 'Заменить' }).click()
  await page.getByRole('button', { name: 'Добавить 2 слова' }).click()
  await expect(page.getByText('Добавлено: 2 слова')).toBeVisible()
  await expect(page.getByText('Заменено: 1')).toBeVisible()
  await page.getByRole('button', { name: 'Отметить сейчас' }).click()
  await page.getByRole('button', { name: 'وَلَدٌ' }).click()
  await expect(page.getByText('Больше примеров нет')).toBeVisible()
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('link', { name: /БЯ 1/ }).click()
  // 1/2 раньше, чем 1/10
  await expect(page.locator('.item .t')).toHaveText(['1/2', '1/10'])
})

test('после загрузки список «отправить» читается целиком, а не по записи', async ({ page }) => {
  // Перебор по одной записи на большом списке запирал базу, и экраны оставались пустыми
  await page.addInitScript(() => {
    const w = window as unknown as { walks: number }
    w.walks = 0
    for (const p of [IDBObjectStore.prototype, IDBIndex.prototype]) {
      for (const name of ['openCursor', 'openKeyCursor'] as const) {
        const original = p[name] as (...a: unknown[]) => IDBRequest
        ;(p as unknown as Record<string, unknown>)[name] = function (this: unknown, ...a: unknown[]) {
          w.walks++
          return original.apply(this, a)
        }
      }
    }
  })
  await openExcel(page, 'primer.xlsx')
  await page.getByRole('button', { name: 'Добавить 3 слова' }).click()
  await expect(page.getByText(/Добавлено/)).toBeVisible()
  for (const to of ['kolody', 'progress', 'praktika', '']) await page.goto(`#/${to}`)
  await expect(page.getByText(process.env.BEZ_SVYAZI ? 'Ждёт интернета' : 'Сохранено')).toBeVisible({ timeout: 15_000 })
  expect(await page.evaluate(() => (window as unknown as { walks: number }).walks)).toBe(0)
})

test('Excel без заголовков: человек сам показывает колонки', async ({ page }) => {
  await openExcel(page, 'bez-zagolovkov.xlsx')
  await page.getByLabel(/Колонка 1/).selectOption('ar')
  await page.getByLabel(/Колонка 2/).selectOption('ru')
  await page.getByRole('button', { name: 'Дальше' }).click()
  await page.getByLabel(/В какую колоду/).selectOption({ label: 'Пробная колода' })
  await page.getByRole('button', { name: 'Добавить 2 слова' }).click()
  await expect(page.getByText('Добавлено: 2 слова')).toBeVisible()
})

test('скачать всё в Excel и загрузить обратно: ничего не потерялось', async ({ page, browser, server }) => {
  await openExcel(page, 'primer.xlsx')
  await page.getByRole('button', { name: /^Добавить \d/ }).click()
  await expect(page.getByText(/Добавлено/)).toBeVisible()
  type Row = Record<string, unknown> & { deleted: number; ar: string }
  const words = async (at = page) => {
    const decks = new Map((await read<{ id: string; name: string; deleted: number }>(at, 'decks')).map((d) => [d.id, d.name]))
    return (await read<Row>(at, 'words'))
      .filter((w) => !w.deleted)
      .map((w) => JSON.stringify([decks.get(w.deckId as string), w.order, w.ar, w.ru, w.type, w.plural, w.present, w.masdar, w.example, w.exampleRu]))
      .sort()
  }
  const before = await words()
  // «Поделиться» в проверке нет: файл скачивается
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  await page.goto('#/nastroyki')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Скачать всё в Excel' }).click()])
  expect(file.suggestedFilename()).toMatch(/^miftah-slova-\d{4}-\d\d-\d\d\.xlsx$/)
  const path = `test-results/vygruzka-${test.info().project.name}.xlsx`
  await file.saveAs(path)

  // Другой человек на другом телефоне: пробная колода у него своя, поэтому её слова пропустятся как повторы
  const context = await browser.newContext(test.info().project.use as object)
  await connect(context, server)
  const other = await context.newPage()
  await enter(other)
  await other.goto('#/excel')
  await other.getByLabel('Выбрать файл').setInputFiles(path)
  await other.getByRole('button', { name: /^Добавить \d/ }).click()
  await expect(other.getByText(/Добавлено/)).toBeVisible()
  expect(await words(other)).toEqual(before)
  await context.close()
})
