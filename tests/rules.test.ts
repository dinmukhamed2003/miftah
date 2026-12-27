import { describe, expect, it } from 'vitest'
import { applyHarakah, bareKey, HARAKAT, sameWithHarakat, softKey, splitArabic, type Harakah } from '../src/rules/arabic.ts'
import { autoPlace, findPlaces, tokenize } from '../src/rules/place.ts'
import { describeParts, splitIntoParts, type PartWord } from '../src/rules/parts.ts'
import { byName, wordsCount } from '../src/rules/names.ts'
import { detectColumns, parseType } from '../src/rules/columns.ts'
import { exportRows } from '../src/rules/exportRows.ts'
import { planImport, readRows } from '../src/rules/importPlan.ts'
import { TRIAL_WORDS } from '../src/db/trial.ts'

const deck = (n: number, startedParts: number[] = [], size = 10): PartWord[] =>
  Array.from({ length: n }, (_, i) => {
    const part = Math.floor(i / size) + 1
    return { id: `w${i}`, part, started: startedParts.includes(part) }
  })
const fresh = (n: number): PartWord[] => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, part: null, started: false }))
const sizes = (m: Map<string, number>) => {
  const out: number[] = []
  for (const p of m.values()) out[p - 1] = (out[p - 1] ?? 0) + 1
  return out
}

describe('Части колоды', () => {
  it('70 слов при 10 в день: 7 частей', () => expect(sizes(splitIntoParts(fresh(70), 10))).toEqual([10, 10, 10, 10, 10, 10, 10]))
  it('70 слов при 15 в день: 15, 15, 15, 15, 10', () => expect(sizes(splitIntoParts(fresh(70), 15))).toEqual([15, 15, 15, 15, 10]))
  it('10 слов при 10 в день: не делится', () => expect(sizes(splitIntoParts(fresh(10), 10))).toEqual([10]))
  it('10 → 15, начаты части 1 и 2: они прежние, остальные 15, 15, 15, 5', () => {
    const before = deck(70, [1, 2])
    const after = splitIntoParts(before, 15)
    expect(sizes(after)).toEqual([10, 10, 15, 15, 15, 5])
    for (const w of before.filter((w) => w.started)) expect(after.get(w.id)).toBe(w.part)
  })
  it('новые слова дополняют последнюю неначатую часть, потом создают новую', () => {
    const words: PartWord[] = [...deck(15, [1]), ...fresh(8).map((w) => ({ ...w, id: 'n' + w.id }))]
    expect(sizes(splitIntoParts(words, 10))).toEqual([10, 10, 3])
  })
  it('новые слова не попадают в начатую часть', () => {
    const words: PartWord[] = [...deck(7, [1]), ...fresh(2).map((w) => ({ ...w, id: 'n' + w.id }))]
    expect(sizes(splitIntoParts(words, 10))).toEqual([7, 2])
  })
  it('начата часть из середины: порядок слов сохраняется', () => {
    const after = splitIntoParts(deck(40, [3]), 15)
    expect(sizes(after)).toEqual([15, 5, 10, 10])
  })
  it('повторный расчёт ничего не меняет', () => {
    const once = splitIntoParts(deck(70, [1, 2]), 15)
    const words = deck(70, [1, 2]).map((w) => ({ ...w, part: once.get(w.id)! }))
    expect([...splitIntoParts(words, 15)]).toEqual([...once])
  })
  it('отметки частей', () => {
    const words = deck(30, [1]).map((w, i) => (i === 10 ? { ...w, started: true } : w))
    expect(describeParts(words).map((p) => p.state)).toEqual(['done', 'now', 'new'])
  })
})

describe('Порядок и числа', () => {
  it('1/1, 1/2, 1/10', () => {
    const list = ['1/10', '1/2', '1/1'].map((name) => ({ name }))
    expect(byName(list).map((x) => x.name)).toEqual(['1/1', '1/2', '1/10'])
  })
  it('склонение', () => expect([1, 2, 5, 11, 21, 112].map(wordsCount)).toEqual(['1 слово', '2 слова', '5 слов', '11 слов', '21 слово', '112 слов']))
})

describe('Арабский текст', () => {
  it('арабские предлоги внутри перевода отделяются от русских слов', () => {
    expect(splitArabic('(к чему بـ) заботиться')).toEqual(['(к чему ', 'بـ', ') заботиться'])
    expect(splitArabic('в (فِي) и на (عَلَى الْمَكْتَبِ)')).toEqual(['в (', 'فِي', ') и на (', 'عَلَى الْمَكْتَبِ', ')'])
    expect(splitArabic('дом, жилище')).toEqual(['дом, жилище'])
  })
  it('без харакатов', () => {
    expect(bareKey('كِتَابٌ')).toBe('كتاب')
    expect(bareKey('هٰذَا كــتــاب')).toBe('هذا كتاب')
    expect(bareKey('عِلْمٌ')).toBe(bareKey('عَلَمٌ'))
  })
  it('мягкое сравнение', () => expect(softKey('مَدْرَسَةٌ')).toBe(softKey('مدرسه')))
  it('порядок шадды и хараката не важен', () => expect(sameWithHarakat('د\u0651\u064E', 'د\u064E\u0651')).toBe(true))
})

describe('Панель харакатов', () => {
  const press = (text: string, caret: number, ...names: Harakah[]) =>
    names.reduce((s, n) => applyHarakah(s.text, s.caret, n), { text, caret })
  const { fatha, kasra, shadda, sukun, dammatan } = HARAKAT

  it('ставит на букву перед курсором, курсор остаётся после неё', () =>
    expect(press('كتب', 1, 'fatha')).toEqual({ text: `ك${fatha}تب`, caret: 2 }))
  it('новый заменяет старый', () => expect(press('كتب', 1, 'fatha', 'kasra')).toEqual({ text: `ك${kasra}تب`, caret: 2 }))
  it('шадда вместе с другим, в любом порядке', () => {
    const want = { text: `د${shadda}${fatha}`, caret: 3 }
    expect(press('د', 1, 'shadda', 'fatha')).toEqual(want)
    expect(press('د', 1, 'fatha', 'shadda')).toEqual(want)
    expect(press('د', 1, 'fatha', 'shadda', 'kasra').text).toBe(`د${shadda}${kasra}`)
  })
  it('сукун и шадда не стоят вместе', () => {
    expect(press('د', 1, 'shadda', 'sukun').text).toBe(`د${sukun}`)
    expect(press('د', 1, 'sukun', 'shadda').text).toBe(`د${shadda}`)
  })
  it('повторное нажатие ничего не ломает', () => expect(press('ب', 1, 'dammatan', 'dammatan').text).toBe(`ب${dammatan}`))
  it('курсор между буквой и её харакатом', () => expect(press(`ك${fatha}ت`, 1, 'kasra')).toEqual({ text: `ك${kasra}ت`, caret: 2 }))
  it('нет буквы перед курсором: ничего не меняется', () => {
    expect(press('', 0, 'fatha')).toEqual({ text: '', caret: 0 })
    expect(press('كتب ', 4, 'fatha')).toEqual({ text: 'كتب ', caret: 4 })
    expect(press('كتب', 0, 'fatha')).toEqual({ text: 'كتب', caret: 0 })
  })
  it('надстрочный алиф сохраняется', () => expect(press('ه\u0670', 1, 'fatha').text).toBe(`ه${fatha}\u0670`))
})

describe('Место слова в примере', () => {
  const word = (example: string, ar: string) => {
    const i = autoPlace(example, { ar })
    return i === null ? null : tokenize(example)[i]
  }
  it('артикль и окончание', () => expect(word('قَرَأْتُ الْكِتَابَ', 'كِتَابٌ')).toBe('الْكِتَابَ'))
  it('слитные частицы', () => {
    expect(word('كَتَبَ بِالْقَلَمِ', 'قَلَمٌ')).toBe('بِالْقَلَمِ')
    expect(word('جَاءَ لِلدَّرْسِ', 'دَرْسٌ')).toBe('لِلدَّرْسِ')
    expect(word('ذَهَبَ وَالْوَلَدُ نَائِمٌ', 'وَلَدٌ')).toBe('وَالْوَلَدُ')
  })
  it('та марбута перед местоимением', () => expect(word('هٰذِهِ مَدْرَسَتُنَا', 'مَدْرَسَةٌ')).toBe('مَدْرَسَتُنَا'))
  it('глагол с предлогом', () => expect(word('الطِّفْلُ اِشْتَكَى مِنَ الأَلَمِ', 'اِشْتَكَى مِن')).toBe('اِشْتَكَى'))
  it('два подходящих места: спросить', () => {
    expect(findPlaces('الْكِتَابُ مَعَ الْكِتَابِ', { ar: 'كِتَابٌ' })).toHaveLength(2)
    expect(word('الْكِتَابُ مَعَ الْكِتَابِ', 'كِتَابٌ')).toBeNull()
  })
  it('не нашлось: спросить', () => expect(word('الْبَابُ مَفْتُوحٌ', 'كِتَابٌ')).toBeNull())
  it('во всей пробной колоде слово находится само', () => {
    expect(TRIAL_WORDS).toHaveLength(10)
    for (const w of TRIAL_WORDS) expect(autoPlace(w.example, w), w.ar).not.toBeNull()
  })
})

describe('Excel', () => {
  const head = ['Перевод', 'Слово', 'Колода', 'Заметка']
  it('узнаёт колонки в любом порядке', () => {
    const c = detectColumns([head, ['дом', 'بَيْتٌ', '1/2', 'x']])
    expect(c.mapping).toEqual(['ru', 'ar', 'deck', null])
    expect(c.hasHeader).toBe(true)
    expect(c.unknown).toEqual([3])
  })
  it('файл без заголовков', () => {
    const c = detectColumns([['بَيْتٌ', 'дом'], ['بَابٌ', 'дверь']])
    expect(c.hasHeader).toBe(false)
    expect(c.unknown).toEqual([0, 1])
  })
  it('тип слова', () => expect(['исм', "фи'ль", 'Фиъль', 'харф', '?'].map(parseType)).toEqual(['ism', 'fil', 'fil', 'harf', null]))
  it('ошибки, повторы и готовые строки', () => {
    const rows = readRows(
      [['Слово', 'Перевод'], ['بَيْتٌ', 'дом'], ['عِلْمٌ', 'знание'], ['عَلَمٌ', 'флаг'], ['', 'дверь'], ['بَيْتٌ', 'Дом'], [null, null], ['dom', 'дом']],
      ['ar', 'ru'],
      true,
    )
    const plan = planImport(rows, [{ id: '1', ar: 'عِلْمٌ', ru: 'наука', deckName: 'А' }])
    expect(plan.ready.map((r) => r.line)).toEqual([2])
    expect(plan.errors.map((e) => e.line)).toEqual([5, 8])
    expect(plan.duplicates.map((d) => [d.row.line, d.exact, d.suggested])).toEqual([[3, true, 'add'], [4, false, 'add'], [6, true, 'skip']])
  })
  it('харакаты не меняются', () => {
    const src = 'اِشْتَكَى مِنَ الدُّبِّ'
    expect(readRows([[src, 'x']], ['ar', 'ru'], false)[0]!.ar).toBe(src)
  })
})

describe('«Скачать всё в Excel»', () => {
  const word = (deckId: string, order: number, more = {}) => ({ deckId, order, ar: `كَلِمَةٌ${order}`, ru: 'слово', type: null, plural: '', present: '', masdar: '', example: '', exampleRu: '', ...more })
  const folders = [{ id: 'f2', name: 'БЯ 2' }, { id: 'f1', name: 'БЯ 1' }]
  const decks = [{ id: 'd0', name: 'Разное', folderId: null }, { id: 'd10', name: '1/10', folderId: 'f1' }, { id: 'd2', name: '1/2', folderId: 'f1' }]
  const words = [
    word('d0', 1),
    word('d10', 2),
    word('d10', 1, { type: 'fil', ar: 'كَتَبَ', ru: 'писал, «написал»', present: 'يَكْتُبُ', masdar: 'كِتَابَةٌ', example: 'كَتَبَ الطَّالِبُ', exampleRu: 'Студент написал; <да> & "нет"' }),
    word('d2', 1, { type: 'ism', plural: 'كُتُبٌ' }),
    word('d2', 2, { type: 'harf' }),
  ]
  const rows = exportRows(folders, decks, words)

  it('порядок как в приложении: папки, колоды, места слов', () =>
    expect(rows.slice(1).map((r) => `${r[0]}|${r[1]}|${r[2]}`)).toEqual(['БЯ 1|1/2|كَلِمَةٌ1', 'БЯ 1|1/2|كَلِمَةٌ2', 'БЯ 1|1/10|كَتَبَ', 'БЯ 1|1/10|كَلِمَةٌ2', '|Разное|كَلِمَةٌ1']))
  it('приложение загружает свой же файл без вопросов и потерь', () => {
    const c = detectColumns(rows)
    expect(c.unknown).toEqual([])
    const back = readRows(rows, c.mapping, c.hasHeader)
    expect(back[2]).toEqual({ line: 4, folder: 'БЯ 1', deck: '1/10', ar: 'كَتَبَ', ru: 'писал, «написал»', type: 'fil', plural: '', present: 'يَكْتُبُ', masdar: 'كِتَابَةٌ', example: 'كَتَبَ الطَّالِبُ', exampleRu: 'Студент написал; <да> & "нет"' })
    expect(back.map((r) => r.type)).toEqual(['ism', 'harf', 'fil', null, null])
  })
})
