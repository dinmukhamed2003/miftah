import { expect, test, type Page } from '@playwright/test'

async function begin(page: Page) {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.goto('')
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
  await expect(page.getByRole('link', { name: 'УЧИТЬ' })).toBeVisible()
  return problems
}

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })

/** Ничего не вылезает вбок. */
async function fits(page: Page) {
  const extra = await page.evaluate(() => {
    const w = document.documentElement.clientWidth
    return [...document.querySelectorAll('.app *')]
      .filter((e) => !e.closest('.leave, .face') && (e.getBoundingClientRect().right > w + 1 || e.getBoundingClientRect().left < -1))
      .map((e) => `${e.tagName}.${e.className}`)
  })
  expect(extra).toEqual([])
}

test('первый запуск и просмотр пробной колоды', async ({ page }) => {
  const problems = await begin(page)
  await expect(page.getByText('0 повторить · 10 новых')).toBeVisible()
  await fits(page)
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  const show = page.getByRole('button', { name: 'Показать перевод' })
  // До переворота перевод не виден
  await expect(page.getByText('книга', { exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Подсказка' }).click()
  await expect(page.locator('.front .ar-text')).toHaveText('هٰذَا كِتَابٌ جَدِيدٌ')
  // «Не знаю» возвращает карточку в конец
  await show.click()
  await expect(page.getByText('книга', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Не знаю' }).click()
  await expect(page.getByText('0 из 10')).toBeVisible()
  for (let i = 0; i < 10; i++) {
    await show.click()
    await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  }
  await expect(page.getByText('Просмотрено: 10 слов')).toBeVisible()
  expect(problems).toEqual([])
})

test('добавить слово с панелью харакатов в новую колоду и папку', async ({ page }) => {
  const problems = await begin(page)
  await nav(page, 'Добавить').click()
  await page.getByRole('link', { name: 'Добавить слово' }).click()
  await page.getByLabel('Колода').selectOption('+new')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название колоды').fill('1/2')
  await dialog.getByLabel('Папка').selectOption('+new')
  await dialog.getByLabel('Название папки').fill('БЯ 2')
  await dialog.getByRole('button', { name: 'Создать колоду' }).click()
  await expect(dialog).toBeHidden()

  const word = page.getByRole('textbox', { name: 'Слово', exact: true })
  await word.click()
  const bar = page.getByRole('toolbar', { name: 'Харакаты' })
  await expect(bar).toBeVisible()
  const put = (name: string) => bar.getByRole('button', { name, exact: true }).click()
  await word.pressSequentially('ق')
  await put('Фатха')
  await word.pressSequentially('ل')
  await put('Касра')
  await put('Фатха')
  await word.pressSequentially('م')
  await put('Танвин дамма')
  await expect(word).toHaveValue('قَلَمٌ')
  await expect(word).toBeFocused()
  await expect(page.getByText('Похожее слово уже есть')).toBeVisible()

  await page.getByLabel('Перевод', { exact: true }).fill('перо')
  await expect(bar).toBeHidden()
  await page.getByRole('button', { name: 'Дополнительно' }).click()
  await page.getByRole('button', { name: 'исм' }).click()
  await page.getByRole('textbox', { name: 'Пример' }).first().fill('كَتَبَ بِالْقَلَمِ')
  await expect(page.getByRole('group', { name: 'Слова примера' }).getByRole('button', { pressed: true })).toHaveText('بِالْقَلَمِ')
  await fits(page)
  await page.getByRole('button', { name: 'Сохранить и добавить ещё' }).click()
  await expect(word).toHaveValue('')
  await expect(word).toBeFocused()
  await page.getByLabel('Перевод', { exact: true }).fill('дверь')
  await word.fill('بَابٌ')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()

  await expect(page.getByRole('heading', { name: 'Добавить' })).toBeVisible()
  await expect(bar).toBeHidden()
  await nav(page, 'Колоды').click()
  await page.getByRole('link', { name: /БЯ 2/ }).click()
  await page.getByRole('link', { name: /1\/2/ }).click()
  await expect(page.getByText('2 слова, папка «БЯ 2»')).toBeVisible()
  await page.reload()
  await expect(page.getByText('перо')).toBeVisible()
  expect(problems).toEqual([])
})

test('правка, поиск, удаление', async ({ page }) => {
  const problems = await begin(page)
  await page.getByRole('link', { name: 'Поиск' }).click()
  const box = page.getByRole('searchbox')
  await box.fill('مسجد')
  await page.getByRole('link', { name: /мечеть/ }).click()
  await page.getByLabel('Перевод', { exact: true }).fill('мечеть, масджид')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await box.fill('пошел')
  await expect(page.getByRole('link', { name: /пошёл/ })).toBeVisible()
  await box.fill('масджид')
  await page.getByRole('link', { name: /масджид/ }).click()
  await page.getByRole('button', { name: 'Удалить слово' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(page.getByText('Ничего не нашлось')).toBeVisible()
  expect(problems).toEqual([])
})

test('части колоды при смене числа слов в день', async ({ page }) => {
  await begin(page)
  await page.getByRole('link', { name: 'Настройки' }).click()
  await page.getByRole('button', { name: '5', exact: true }).click()
  await page.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByText('часть 1 из 2')).toBeVisible()
  await nav(page, 'Колоды').click()
  await page.getByRole('link', { name: /Пробная/ }).click()
  await page.getByRole('link', { name: /Часть 2/ }).click()
  await expect(page.getByText('0 из 5')).toBeVisible()
  await page.getByRole('button', { name: 'Назад' }).click()
  await page.getByRole('button', { name: 'Назад' }).click()
  await nav(page, 'Главная').click()
  await expect(page.getByText('часть 2 из 2')).toBeVisible()
})

test('копия и восстановление', async ({ page }) => {
  const problems = await begin(page)
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  await page.getByRole('link', { name: 'Настройки' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Сохранить копию' }).click()])
  const path = await file.path()
  await page.getByRole('button', { name: 'Назад' }).click()
  await nav(page, 'Колоды').click()
  await page.getByRole('link', { name: /Пробная/ }).click()
  await page.getByRole('button', { name: 'Действия с колодой' }).click()
  await page.getByRole('button', { name: 'Удалить колоду' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(page.getByText('Колод пока нет')).toBeVisible()
  await nav(page, 'Главная').click()
  await page.getByRole('link', { name: 'Настройки' }).click()
  await page.getByLabel('Восстановить из копии').setInputFiles(path)
  await expect(page.getByRole('dialog')).toContainText('10 слов, 1 колода')
  await page.getByRole('button', { name: 'Заменить копией' }).click()
  await expect(page.getByText('Слова восстановлены')).toBeVisible()
  await page.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByRole('link', { name: 'УЧИТЬ' })).toBeVisible()
  expect(problems).toEqual([])
})
