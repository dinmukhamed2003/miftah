import { expect, test } from '@playwright/test'
import { begun, finish } from './pupil.ts'

test.use({ serviceWorkers: 'allow' })

test('после первого открытия работает без связи', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'движок Safari в Playwright на Windows не умеет офлайн-режим service worker')
  await page.goto('')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить в браузере' }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
  await page.getByRole('link', { name: 'УЧИТЬ' }).click()
  await expect(page.locator('.face')).toContainText('كِتَابٌ')
  expect(await page.evaluate(() => document.fonts.check("40px 'Naskh'", 'كتاب'))).toBe(true)
  await begun(page)
  await finish(page)
  await expect(page.getByRole('heading', { name: 'Итог дня' })).toBeVisible()
})
