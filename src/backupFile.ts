import { ask, toast } from './components/dialogs.tsx'
import { makeBackup } from './db/backup.ts'
import { saveSetting } from './db/settings.ts'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type Sent = 'done' | 'cancelled' | 'blocked'

async function send(file: File): Promise<Sent> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'done'
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      if (name === 'AbortError') return 'cancelled'
      if (name === 'NotAllowedError') return 'blocked'
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'done'
}

/** Собирает копию и отдаёт её телефону: на айфоне открывается «Поделиться», где есть «Сохранить в Файлы». */
export async function saveBackup(): Promise<void> {
  const file = new File([JSON.stringify(await makeBackup())], `miftah-kopiya-${today()}.json`, { type: 'application/json' })
  let result = await send(file)
  if (result === 'blocked') {
    // Копия собиралась долго, и телефон просит нажать ещё раз
    const yes = await ask('Копия готова', 'Осталось выбрать, куда её сохранить.', [{ label: 'Сохранить файл', value: true, kind: 'main' }])
    if (!yes) return
    result = await send(file)
  }
  if (result !== 'done') return
  await saveSetting('lastBackupAt', Date.now())
  toast('Копия сохранена')
}
