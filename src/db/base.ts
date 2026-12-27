import Dexie from 'dexie'

/** У каждого человека на этом телефоне своя база: слова разных людей не смешиваются. */

export interface Account {
  id: string
  email: string
  name: string
  owner: boolean
  /** Вошли с временным паролем: нужно придумать свой. */
  mustChange: boolean
}

const ACCOUNT = 'miftah.account'
const BASES = 'miftah.bases'
const DOOMED = 'miftah.udalit'
/** База, в которой слова копились до появления аккаунтов. */
export const FIRST_BASE = 'miftah'
const NOBODY = 'miftah-nikto'

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage)

function read<T>(key: string): T | null {
  try {
    return JSON.parse(store()?.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

export const readAccount = () => read<Account>(ACCOUNT)
export const writeAccount = (a: Account | null) => (a ? store()?.setItem(ACCOUNT, JSON.stringify(a)) : store()?.removeItem(ACCOUNT))

const bases = () => read<Record<string, string>>(BASES) ?? {}
export const baseOf = (uid: string): string | undefined => bases()[uid]
/** Первая база уже чья-то. */
export const firstBaseTaken = () => Object.values(bases()).includes(FIRST_BASE)
export const giveBase = (uid: string, name: string) => store()?.setItem(BASES, JSON.stringify({ ...bases(), [uid]: name }))
/** Аккаунт удалён. Пока база открыта, стирать её нельзя, поэтому это делает следующий запуск, до открытия. */
export function forgetBase(uid: string) {
  const { [uid]: name, ...rest } = bases()
  store()?.setItem(BASES, JSON.stringify(rest))
  if (name) store()?.setItem(DOOMED, JSON.stringify([...(read<string[]>(DOOMED) ?? []), name]))
}
export async function dropForgotten(): Promise<void> {
  for (const name of read<string[]>(DOOMED) ?? []) await Dexie.delete(name)
  store()?.removeItem(DOOMED)
}

/** Какую базу открыть. Если никто не вошёл, чужие слова не показываем. */
export function baseName(): string {
  const a = readAccount()
  if (a) return baseOf(a.id) ?? `${FIRST_BASE}-${a.id}`
  return firstBaseTaken() ? NOBODY : FIRST_BASE
}
