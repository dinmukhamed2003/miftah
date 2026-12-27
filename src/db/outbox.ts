import { Dexie, type DBCore, type DBCoreMutateRequest, type DBCoreTransaction } from 'dexie'
import { KINDS, type Kind } from '../rules/merge.ts'
import type { MiftahDb, OutboxRow } from './schema.ts'

const TRACKED = new Set<string>(KINDS)

/** Настройки самого человека. Тема, размер букв и напоминание о копии у каждого телефона свои. */
export const SHARED_SETTINGS = new Set(['newPerDay', 'folderOrder', 'direction', 'records', 'current', 'extra', 'reminders', 'welcomed', 'seeded', 'firstUseAt'])

let count = 0
export const newMark = () => `${Date.now()}.${count++}`
export const outboxRow = (kind: Kind, id: string): OutboxRow => ({ key: `${kind}|${id}`, kind, id, mark: newMark() })

/** Записи, пришедшие с сервера, отправлять обратно не нужно. */
const quiet = new WeakSet<object>()
export const fromServer = () => quiet.add(Dexie.currentTransaction!.idbtrans)

const idOf = (row: { id?: string; key?: string }) => row.id ?? row.key!

/**
 * Каждое изменение само попадает в список «отправить на сервер», в той же записи базы.
 * Поэтому забыть отметить правку в коде экранов нельзя.
 */
export function trackChanges(db: MiftahDb): void {
  db.use({
    stack: 'dbcore',
    name: 'outbox',
    create: (core: DBCore): DBCore => ({
      ...core,
      transaction: (stores, mode, options) =>
        core.transaction(mode === 'readwrite' && stores.some((s) => TRACKED.has(s)) && !stores.includes('outbox') ? [...stores, 'outbox'] : stores, mode, options),
      table: (name) => {
        const table = core.table(name)
        if (!TRACKED.has(name)) return table
        return {
          ...table,
          mutate: async (req: DBCoreMutateRequest) => {
            const result = await table.mutate(req)
            // Пока база переходит на новую версию, списка отправки ещё нет. При входе в аккаунт отметится всё
            if (quiet.has(req.trans as DBCoreTransaction) || (req.trans as IDBTransaction).mode === 'versionchange') return result
            const ids = req.type === 'add' || req.type === 'put' ? req.values.map(idOf) : req.type === 'delete' ? (req.keys as string[]) : []
            const rows = ids.filter((id) => name !== 'settings' || SHARED_SETTINGS.has(id)).map((id) => outboxRow(name as Kind, id))
            if (rows.length > 0) await core.table('outbox').mutate({ type: 'put', trans: req.trans, values: rows })
            return result
          },
        }
      },
    }),
  })
}
