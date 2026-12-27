import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { ask, toast } from '../components/dialogs.tsx'
import { Icon } from '../components/Icon.tsx'
import { Ar, Link, Screen } from '../components/ui.tsx'
import { addSentence, allSentences, deleteSentence, offerWord, updateSentence } from '../db/practice.ts'
import { loadStudy } from '../db/runs.ts'
import { db, type Sentence, type Word } from '../db/schema.ts'
import { back, go, snapshot } from '../router.ts'

/** «Своё предложение»: новое (id нет) или правка сохранённого. */
export function OwnScreen({ id }: { id: string | null }) {
  const [start, setStart] = useState<{ word: Word | null; sentence: Sentence | null } | null>(null)
  useEffect(() => {
    void (async () => {
      const sentence = id ? ((await db.sentences.get(id)) ?? null) : null
      const word = sentence ? ((await db.words.get(sentence.wordId)) ?? null) : id ? null : await offerWord(await loadStudy(), null)
      setStart({ word, sentence: sentence?.deleted ? null : sentence })
    })()
  }, [id])
  if (!start) return <Screen title="" backTo="praktika">{null}</Screen>
  if (id ? !start.sentence : !start.word) {
    return (
      <Screen title={id ? 'Не найдено' : 'Своё предложение'} backTo="praktika">
        <p className="empty">{id ? 'Такого предложения нет: возможно, его удалили.' : 'Здесь только слова, которые вы уже начали. Сначала пройдите первый урок.'}</p>
      </Screen>
    )
  }
  return <OwnForm first={start.word} sentence={start.sentence} />
}

function OwnForm({ first, sentence }: { first: Word | null; sentence: Sentence | null }) {
  const [word, setWord] = useState(first)
  const [text, setText] = useState(sentence?.text ?? '')
  const [busy, setBusy] = useState(false)
  const count = useLiveQuery(async () => (await allSentences()).length)
  const dirty = text.trim() !== (sentence?.text ?? '')

  const another = async () => {
    if (dirty && !(await ask('Взять другое слово?', 'То, что вы написали, пропадёт.', [{ label: 'Взять другое', value: true, kind: 'danger' }], 'Остаться'))) return
    setText('')
    setWord(await offerWord(await loadStudy(), word?.id ?? null))
  }
  const save = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    const here = snapshot()
    try {
      if (sentence) await updateSentence(sentence.id, text)
      else if (word) await addSentence(word.id, text)
      toast('Сохранено')
      if (snapshot() !== here) return
      if (sentence) return back('predlozheniya')
      setText('')
      setWord(await offerWord(await loadStudy(), word?.id ?? null))
    } catch (e) {
      console.error(e)
      toast('Не удалось сохранить. Попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }
  const leave = async () => {
    if (dirty && !(await ask('Уйти без сохранения?', 'То, что вы написали, пропадёт.', [{ label: 'Уйти', value: true, kind: 'danger' }], 'Остаться'))) return
    back('praktika')
  }
  const remove = async () => {
    if (!sentence) return
    if (!(await ask('Точно удалить?', 'Предложение вернуть нельзя.', [{ label: 'Удалить', value: true, kind: 'danger' }]))) return
    await deleteSentence(sentence.id)
    toast('Предложение удалено')
    back('predlozheniya')
  }

  return (
    <Screen
      title={sentence ? 'Изменить предложение' : 'Своё предложение'}
      backTo="praktika"
      onBack={() => void leave()}
      foot={
        <>
          {!sentence && (
            <button className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => void another()}>
              Другое слово
            </button>
          )}
          <button className="btn main" disabled={!text.trim() || busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
            Сохранить
          </button>
        </>
      }
    >
      <div className="fields writing">
        {word && (
          <p className="offer">
            <Ar className="ar-word">{word.ar}</Ar> <span>{word.ru}</span>
          </p>
        )}
        <label className="field">
          <span>Ваше предложение</span>
          <textarea
            aria-label="Ваше предложение" className="input ar" dir="rtl" lang="ar" rows={2} value={text} data-harakat=""
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
          />
          <small>Приложение предложение не проверяет. Покажите его учителю.</small>
        </label>
        {sentence ? (
          <button type="button" className="link" style={{ color: 'var(--bad)' }} onClick={() => void remove()}>
            Удалить предложение
          </button>
        ) : (
          !!count && (
            <Link to="predlozheniya" className="btn">
              Мои предложения: {count}
            </Link>
          )
        )}
      </div>
    </Screen>
  )
}

/** Вызывать прямо из нажатия: иначе айфон не даст скопировать. */
function copy(text: string, done: string): void {
  navigator.clipboard.writeText(text).then(
    () => toast(done),
    () => toast('Не удалось скопировать.'),
  )
}

export function SentencesScreen() {
  const data = useLiveQuery(async () => {
    const list = await allSentences()
    const words = await db.words.bulkGet(list.map((s) => s.wordId))
    return list.map((s, i) => ({ s, word: words[i] }))
  })
  if (!data) return <Screen title="Мои предложения" backTo="svoyo">{null}</Screen>
  return (
    <Screen
      title="Мои предложения"
      backTo="svoyo"
      foot={
        data.length > 0 && (
          <button className="btn main" onClick={() => copy(data.map((x) => x.s.text).join('\n'), 'Все предложения скопированы')}>
            <Icon name="copy" /> Скопировать все
          </button>
        )
      }
    >
      {data.length === 0 && <p className="empty">Предложений пока нет.</p>}
      <ul className="list">
        {data.map(({ s, word }) => (
          <li key={s.id} className="phrase">
            <button className="own" onClick={() => go(`svoyo/${s.id}`)}>
              <span lang="ar" dir="rtl" className="ar ar-text">
                {s.text}
              </span>
              {word && (
                <span className="muted small">
                  <Ar>{word.ar}</Ar> {word.ru}
                </span>
              )}
            </button>
            <button className="icon-btn" aria-label="Скопировать предложение" onClick={() => copy(s.text, 'Скопировано')}>
              <Icon name="copy" />
            </button>
          </li>
        ))}
      </ul>
    </Screen>
  )
}
