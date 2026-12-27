import { reminderFor, type Facts, type ReminderKind } from '../../../src/rules/reminders.ts'
import type { Address, Send } from '../_shared/push.ts'
import { must, Refusal, type Admin } from '../_shared/rules.ts'

interface Due extends Address {
  id: string
  person: string
  kind: ReminderKind
  day: string
  sent: string | null
  since: string
}

/** Зовёт расписание базы. Кому пора, решает база, а что написать и писать ли вообще: правила приложения. */
export async function remind(admin: Admin, send: Send, key: string | null): Promise<Record<string, number>> {
  const { data, error } = await admin.rpc('claim_reminders', { p_key: key ?? '' })
  if (error) throw new Error(error.message)
  if (data === null) throw new Refusal(401, 'Ключ не подходит.')

  const known = new Map<string, Promise<Facts>>()
  const factsOf = (d: Due) => {
    const id = `${d.person} ${d.day}`
    if (!known.has(id)) known.set(id, (async () => must(await admin.rpc('reminder_facts', { p_user: d.person, p_day: d.day })) as Facts)())
    return known.get(id)!
  }
  const change = (d: Due, set: Record<string, string | null>) => admin.from('phones').update(set).eq('id', d.id)

  const one = async (d: Due): Promise<string> => {
    // Ошибка у одного человека не должна оставить без напоминания остальных
    const result = await (async () => {
      const what = reminderFor(d.kind, d.day, await factsOf(d), d.sent, d.since)
      return what ? send(d, what) : ('quiet' as const)
    })().catch((e: unknown) => {
      console.error(e)
      return 'fail' as const
    })
    if (result === 'ok') await change(d, { sent_day: d.day })
    if (result === 'gone') await admin.from('phones').delete().eq('id', d.id)
    // Не дошло: снимаем отметку, через 5 минут попробуем снова
    if (result === 'fail') await change(d, { [`${d.kind}_day`]: null })
    return result
  }
  const count: Record<string, number> = {}
  for (const r of await Promise.all((data as Due[]).map(one))) count[r] = (count[r] ?? 0) + 1
  return count
}
