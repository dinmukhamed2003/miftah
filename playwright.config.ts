import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Полный урок это полсотни нажатий, на загруженном компьютере выходит долго
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  use: { baseURL: 'http://localhost:4173/miftah/', locale: 'ru-RU', serviceWorkers: 'block' },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/miftah/', reuseExistingServer: true },
})
