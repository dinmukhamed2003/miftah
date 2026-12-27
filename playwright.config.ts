import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Полный урок это полсотни нажатий, на загруженном компьютере выходит долго
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  use: { baseURL: 'http://localhost:4173/miftah/', locale: 'ru-RU', serviceWorkers: process.env.BEZ_SVYAZI ? 'allow' : 'block' },
  projects: [
    // В тестовом Safari учебный сервер не видит запросов страницы, у которой есть service worker
    { name: 'iphone', use: { ...devices['iPhone 15'], serviceWorkers: 'block' } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/miftah/', reuseExistingServer: true },
})
