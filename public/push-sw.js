// Уведомления. Этот файл подключается к service worker, см. vite.config.ts. Вид записи: supabase/functions/_shared/push.ts
self.addEventListener('push', (event) => {
  let n = {}
  try {
    n = event.data.json().notification
  } catch {
    // Телефон требует показать хоть что-то на каждое уведомление
  }
  const url = n.navigate || self.registration.scope
  event.waitUntil(
    self.registration.showNotification(n.title || 'Мифтах', {
      body: n.body || 'Пора позаниматься',
      lang: 'ru',
      dir: 'ltr',
      icon: 'icon-192.png',
      // Вечернее занимает место утреннего, но со звуком
      tag: 'miftah',
      renotify: true,
      data: { url },
      navigate: url,
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || self.registration.scope
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = list.find((c) => c.url.startsWith(self.registration.scope))
      if (!open) return self.clients.openWindow(url)
      open.postMessage({ miftah: url.split('#/')[1] || '' })
      await open.focus()
    })(),
  )
})
