import { expect, test, type Page } from '@playwright/test'

async function openExcel(page: Page, file: string) {
  await page.goto('')
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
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

test('Excel без заголовков: человек сам показывает колонки', async ({ page }) => {
  await openExcel(page, 'bez-zagolovkov.xlsx')
  await page.getByLabel(/Колонка 1/).selectOption('ar')
  await page.getByLabel(/Колонка 2/).selectOption('ru')
  await page.getByRole('button', { name: 'Дальше' }).click()
  await page.getByLabel(/В какую колоду/).selectOption({ label: 'Пробная колода' })
  await page.getByRole('button', { name: 'Добавить 2 слова' }).click()
  await expect(page.getByText('Добавлено: 2 слова')).toBeVisible()
})
