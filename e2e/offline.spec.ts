import { expect, test } from './server.ts'
import { begun, enter, finish } from './pupil.ts'

test.use({ serviceWorkers: 'allow' })

test('после первого открытия работает без связи', async ({ page, context, browserName, server }) => {
  test.skip(browserName === 'webkit', 'движок Safari в Playwright на Windows не умеет офлайн-режим service worker')
  await enter(page)
  await expect(page.getByText('Сохранено')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  server.down = true
  await page.reload()
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await expect(page.locator('.face')).toContainText('كِتَابٌ')
  expect(await page.evaluate(() => document.fonts.check("40px 'Naskh'", 'كتاب'))).toBe(true)
  await begun(page)
  await finish(page)
  await expect(page.getByRole('heading', { name: 'Итог дня' })).toBeVisible()
  await page.goto('#/')
  await expect(page.getByText('Ждёт интернета')).toBeVisible()
  server.down = false
  await context.setOffline(false)
  await expect(page.getByText('Сохранено')).toBeVisible()
})
