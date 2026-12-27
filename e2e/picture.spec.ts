import { expect, test } from '@playwright/test'

test('картинка сохраняется и видна только после переворота', async ({ page }) => {
  await page.goto('')
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
  await page.goto('#/slovo/novoe')
  await page.getByLabel('Колода').selectOption('+new')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название колоды').fill('С картинкой')
  await dialog.getByRole('button', { name: 'Создать колоду' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('مِفْتَاحٌ')
  await page.getByLabel('Перевод', { exact: true }).fill('ключ')
  await page.getByRole('button', { name: 'Дополнительно' }).click()
  await page.getByLabel('Выбрать картинку').setInputFiles('public/icon-512.png')
  await expect(page.getByAltText('Картинка к слову')).toBeVisible()
  // Уходим в тот же миг: слово всё равно сохраняется, и экран не перескакивает назад
  await page.getByRole('button', { name: 'Сохранить', exact: true }).evaluate((b: HTMLButtonElement) => {
    b.click()
    location.hash = '#/kolody'
  })
  await expect(page.getByText('Сохранено')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Колоды' })).toBeVisible()
  await page.getByRole('link', { name: /С картинкой/ }).click()
  await page.getByRole('link', { name: 'Учить перед экзаменом' }).click()
  await expect(page.getByRole('button', { name: 'Показать перевод' })).toBeVisible()
  await expect(page.locator('.back .photo')).toBeHidden()
  await page.getByRole('button', { name: 'Показать перевод' }).click()
  await expect(page.locator('.back .photo')).toBeVisible()
  expect(await page.locator('.back .photo').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(512)
})
