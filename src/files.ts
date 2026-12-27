import { ask } from './components/dialogs.tsx'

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

/** Отдаёт файл телефону: на айфоне открывается «Поделиться», где есть «Сохранить в Файлы». true: файл отдан. */
export async function giveFile(file: File, title: string): Promise<boolean> {
  let result = await send(file)
  if (result === 'blocked') {
    // Файл собирался долго, и телефон просит нажать ещё раз
    if (!(await ask(title, 'Осталось выбрать, куда его сохранить.', [{ label: 'Сохранить файл', value: true, kind: 'main' }]))) return false
    result = await send(file)
  }
  return result === 'done'
}

/** Сегодняшнее число для имени файла. */
export const fileDay = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
