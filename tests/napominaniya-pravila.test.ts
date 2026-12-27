import { describe, expect, it } from 'vitest'
import { missedDays, reminderFor, USUAL_TIMES, type Facts } from '../src/rules/reminders.ts'

const DAY = '2026-12-28' // понедельник
const YESTERDAY = '2026-12-27'
type W = Facts['words'][number]
const word = (more: Partial<W> = {}): W => ({ deckId: 'd1', part: 1, step: 0, due: null, startedAt: null, errors: 0, streak: 0, known: 0, ...more })
const many = (n: number, more: Partial<W> = {}) => Array.from({ length: n }, () => word(more))
const dueNow = { step: 2, due: DAY, startedAt: 1 }
const later = { step: 2, due: '2027-01-05', startedAt: 1 }
const facts = (more: Partial<Facts> = {}): Facts => ({
  settings: {}, folders: [], decks: [{ id: 'd1', name: 'БЯ 2 1/16', folderId: null }, { id: 'd2', name: 'БЯ 2 1/2', folderId: null }],
  words: many(70), answers: [], last: YESTERDAY, state: null, ...more,
})
const learned = (n: number, kind = 'new') => Array.from({ length: n }, (_, i) => ({ wordId: `${kind}${i}`, kind, ok: 1 as const }))
const morning = (f: Facts, sent: string | null = null, day = DAY) => reminderFor('morning', day, f, sent, YESTERDAY)?.body
const evening = (f: Facts, sent: string | null = null) => reminderFor('evening', DAY, f, sent, YESTERDAY)?.body

describe('Утреннее напоминание', () => {
  it('говорит, сколько нового и сколько повторить', () => {
    expect(morning(facts({ words: [...many(70), ...many(12, dueNow)] }))).toBe('Сегодня: 10 новых слов из «БЯ 2 1/16» и 12 на повторение')
    expect(morning(facts())).toBe('Сегодня: 10 новых слов из «БЯ 2 1/16»')
    expect(morning(facts({ words: many(2, dueNow) }))).toBe('Сегодня: 2 слова на повторение')
    expect(morning(facts({ words: many(1) }))).toBe('Сегодня: 1 новое слово из «БЯ 2 1/16»')
  })
  it('добавляет трудные', () => {
    expect(morning(facts({ words: [...many(70), ...many(3, { ...later, errors: 3 })] }))).toBe('Сегодня: 10 новых слов из «БЯ 2 1/16». Трудных: 3')
  })
  it('повторений накопилось слишком много: про новые не пишет', () => {
    expect(morning(facts({ words: [...many(70), ...many(95, dueNow)] }))).toBe('Сегодня: 80 слов на повторение')
  })
  it('учить и повторять нечего: не приходит', () => {
    expect(morning(facts({ words: many(20, later) }))).toBeUndefined()
    expect(morning(facts({ words: [] }))).toBeUndefined()
    expect(morning(facts({ answers: learned(10) }))).toBeUndefined()
  })
  it('колода берётся та же, что откроет «УЧИТЬ»', () => {
    const words = [...many(5), ...many(5, { deckId: 'd2' })]
    // Без выбора: первая по порядку, 1/2 раньше 1/16
    expect(morning(facts({ words }))).toContain('5 новых слов из «БЯ 2 1/2»')
    expect(morning(facts({ words, settings: { current: { kind: 'deck', id: 'd1' } } }))).toContain('из «БЯ 2 1/16»')
    const decks = [{ id: 'd1', name: 'Б', folderId: 'f' }, { id: 'd2', name: 'А', folderId: 'f' }]
    const folder = { decks, folders: [{ id: 'f', name: 'Папка' }], words: [...many(5), ...many(5, { ...later, deckId: 'd2' })] }
    expect(morning(facts({ ...folder, settings: { current: { kind: 'folder', id: 'f' } } }))).toContain('из «Б»')
    expect(morning(facts({ ...folder, settings: { current: { kind: 'folder', id: 'f' }, folderOrder: 'mix' } }))).toContain('из «Папка»')
  })
  it('выбранная колода закончилась', () => {
    const f = facts({ words: [...many(5, later), ...many(5, { deckId: 'd2' })], settings: { current: { kind: 'deck', id: 'd1' } } })
    expect(reminderFor('morning', DAY, f, null, YESTERDAY)).toEqual({ body: 'Выбранная колода закончилась. Выберите следующую.', path: 'kolody' })
  })
})

describe('Вечернее напоминание', () => {
  it('план не выполнен: сколько осталось', () => {
    expect(evening(facts({ last: DAY, answers: learned(4) }))).toBe('Осталось 6 слов из 10, это минут 5')
    expect(evening(facts({ last: DAY, words: many(3, dueNow), answers: learned(5, 'repeat').concat(learned(10)) }))).toBe('Осталось 3 слова из 18, это одна минута')
    expect(evening(facts())).toBe('Осталось 10 слов, это минут 8')
    expect(evening(facts({ words: [...many(70), ...many(40, dueNow)] }))).toBe('Осталось 50 слов, это минут 20')
  })
  it('план выполнен: не приходит, даже если нажали «Ещё 5 слов»', () => {
    expect(evening(facts({ last: DAY, answers: learned(10) }))).toBeUndefined()
    expect(evening(facts({ last: DAY, answers: learned(10), state: 'done', settings: { extra: { day: DAY, count: 5 } } }))).toBeUndefined()
  })
})

describe('После перерыва', () => {
  it('3 пропущенных дня: вместо утреннего «вернёмся»', () => {
    expect(morning(facts({ last: '2026-12-25' }))).toContain('Сегодня')
    expect(reminderFor('morning', DAY, facts({ last: '2026-12-24' }), null, YESTERDAY)).toEqual({ body: 'Давайте вернёмся с 5 слов', path: 'vernemsya' })
    expect(evening(facts({ last: '2026-12-24' }))).toContain('Осталось')
  })
  it('после 7 дней не чаще раза в 3 дня, вечером тишина', () => {
    const f = facts({ last: '2026-12-20' })
    expect(evening(f)).toBeUndefined()
    expect(morning(f, '2026-12-26')).toBeUndefined()
    expect(morning(f, '2026-12-25')).toBe('Давайте вернёмся с 5 слов')
    expect(morning(f)).toBe('Давайте вернёмся с 5 слов')
  })
  it('за 30 дней тишины приходит не больше двух в день и раз в 3 дня после недели', () => {
    let sent: string | null = null
    const log: string[] = []
    for (let i = 1; i <= 30; i++) {
      const day = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)
      for (const kind of ['morning', 'evening'] as const) {
        const r = reminderFor(kind, day, facts({ last: '2026-12-01' }), sent, '2026-12-01')
        if (r) log.push(`${i}${kind[0]}`)
        if (r) sent = day
      }
    }
    expect(log.join(' ')).toBe('1m 1e 2m 2e 3m 3e 4m 4e 5m 5e 6m 6e 7m 7e 10m 13m 16m 19m 22m 25m 28m')
  })
  it('дни, на которые не просили напоминаний, не считаются пропущенными', () => {
    expect(missedDays('2026-12-20', DAY, USUAL_TIMES.days)).toBe(7)
    expect(missedDays('2026-12-25', DAY, [1, 5])).toBe(0)
    expect(morning(facts({ last: '2026-12-20', settings: { reminders: { days: [1, 7] } } }))).toContain('Сегодня')
  })
  it('ещё ни разу не занимался: считаем со дня, когда включил', () => {
    expect(reminderFor('morning', DAY, facts({ last: null }), null, YESTERDAY)?.body).toContain('Сегодня')
    expect(reminderFor('morning', DAY, facts({ last: null }), null, '2026-12-20')?.body).toContain('вернёмся')
  })
})
