// Рисует значок приложения: золотой ключ на тёмно-зелёном фоне. Запуск: npm run icons
import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'

const GREEN = '#0e3b2c'
const GOLD = '#e0b04a'

// Ключ в квадрате 100×100: головка из двух квадратов (восьмиконечная), стержень, две бородки
const key = `
  <g transform="rotate(45 50 50)" fill="${GOLD}">
    <rect x="35.5" y="8" width="29" height="29" rx="2"/>
    <rect x="35.5" y="8" width="29" height="29" rx="2" transform="rotate(45 50 22.5)"/>
    <rect x="45.5" y="36" width="9" height="54.5" rx="2"/>
    <rect x="52" y="68" width="16" height="8.5" rx="1.5"/>
    <rect x="52" y="82" width="12" height="8.5" rx="1.5"/>
    <circle cx="50" cy="22.5" r="8.2" fill="${GREEN}"/>
  </g>`

const svg = (scale, radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${radius}" fill="${GREEN}"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">${key}</g>
</svg>`

writeFileSync('public/favicon.svg', svg(0.9, 20))

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [file, size, scale] of [
  ['icon-192.png', 192, 0.86],
  ['icon-512.png', 512, 0.86],
  ['icon-maskable-512.png', 512, 0.68],
  ['apple-touch-icon.png', 180, 0.82],
]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg(scale, 0)}`)
  await page.screenshot({ path: `public/${file}` })
}
await browser.close()
