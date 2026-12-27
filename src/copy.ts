import { toast } from './components/dialogs.tsx'

/** Вызывать прямо из нажатия: иначе айфон не даст скопировать. */
export function copyText(text: string, done = 'Скопировано'): void {
  // Старые браузеры и страницы без разрешения: человек выделит сам
  if (!navigator.clipboard) return toast('Не удалось скопировать')
  navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast('Не удалось скопировать'),
  )
}
