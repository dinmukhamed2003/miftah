import { toast } from './components/dialogs.tsx'
import { makeBackup } from './db/backup.ts'
import { saveSetting } from './db/settings.ts'
import { fileDay, giveFile } from './files.ts'

/** Собирает копию и отдаёт её телефону. */
export async function saveBackup(): Promise<void> {
  const file = new File([JSON.stringify(await makeBackup())], `miftah-kopiya-${fileDay()}.json`, { type: 'application/json' })
  if (!(await giveFile(file, 'Копия готова'))) return
  await saveSetting('lastBackupAt', Date.now())
  toast('Копия сохранена')
}
