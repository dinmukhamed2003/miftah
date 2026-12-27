import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

const base = '/miftah/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      // Новая версия ждёт, пока человек сам нажмёт «Обновить»
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: base,
        name: 'Мифтах аль-Лисан',
        short_name: 'Мифтах',
        description: 'Заучивание арабских слов с переводом на русский',
        lang: 'ru',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#0e3b2c',
        theme_color: '#0e3b2c',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        cleanupOutdatedCaches: true,
        // Приём уведомлений. Сам файл хранит service worker, второй раз запоминать его не нужно
        importScripts: ['push-sw.js'],
        globIgnores: ['push-sw.js'],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
})
