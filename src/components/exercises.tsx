import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Word } from '../db/schema.ts'
import { usePicture } from '../hooks.ts'
import type { WordType } from '../rules/columns.ts'
import type { Growth } from '../rules/ladder.ts'
import { checkWriting, shuffled } from '../rules/quiz.ts'
import type { Direction } from '../rules/run.ts'
import { sizeClass, WordFull } from './Card.tsx'
import { Grow } from './Grow.tsx'
import { Icon } from './Icon.tsx'
import { Ar, Example, Ru } from './ui.tsx'

/** Сначала onAnswer: ответ сразу сохраняется. Потом onNext: человек посмотрел и идёт дальше. */
interface Asked {
  word: Word
  /** Слово выросло от этого ответа. */
  growth: Growth | null
  onAnswer: (ok: boolean) => void
  onNext: () => void
}

const TYPE_NAMES: Record<WordType, string> = { ism: 'исм', fil: "фи'ль", harf: 'харф' }

/** Верно и неверно: значком и словом, а не только цветом. */
export const Verdict = ({ ok, children }: { ok: boolean; children?: ReactNode }) => (
  <p className={`verdict ${ok ? 'ok' : 'no'}`} role="status">
    <Icon name={ok ? 'check' : 'cross'} />
    <span>{children ?? (ok ? 'Верно' : 'Неверно')}</span>
  </p>
)

export const Meet = ({ word, onNext, onKnown }: { word: Word; onNext: () => void; onKnown: () => void }) => (
  <>
    <div className="ask">
      <div className="face plain">
        <div className="mid">
          <WordFull word={word} />
        </div>
      </div>
    </div>
    <div className="answers">
      <button className="btn" onClick={onKnown}>
        Уже знаю
      </button>
      <button className="btn main" onClick={onNext}>
        Дальше
      </button>
    </div>
  </>
)

/** Четыре ответа и «Дальше» под большим пальцем. Нет onNext: дальше ведёт время. */
export function Options({ options, right, picked, arabic, onPick, onNext }: {
  options: Word[]
  right: string
  picked: string | null
  arabic: boolean
  onPick: (id: string) => void
  onNext?: () => void
}) {
  return (
    <div className="options">
      {options.map((o) => {
        const state = picked === null ? '' : o.id === right ? 'yes' : o.id === picked ? 'no' : 'off'
        return (
          <button key={o.id} className={`option ${state}`} disabled={picked !== null} onClick={() => onPick(o.id)}>
            {arabic ? <Ar className="ar-word">{o.ar}</Ar> : <span><Ru>{o.ru}</Ru></span>}
            {state === 'yes' && <Icon name="check" />}
            {state === 'no' && <Icon name="cross" />}
          </button>
        )
      })}
      {onNext && (
        <button className="btn main next" style={{ visibility: picked === null ? 'hidden' : undefined }} onClick={onNext}>
          Дальше
        </button>
      )}
    </div>
  )
}

/** Сколько видна зелёная вспышка, если не нажимать «Дальше». */
const FLASH = 700

export function Choice({ word, growth, options, dir, onAnswer, onNext }: Asked & { options: Word[]; dir: Direction }) {
  const [picked, setPicked] = useState<string | null>(null)
  const arabicFirst = dir === 'ar-ru'
  const ok = picked === word.id
  // Верный ответ сам ведёт дальше, ошибку человек рассматривает сколько нужно
  useEffect(() => {
    if (!ok) return
    const t = setTimeout(onNext, FLASH)
    return () => clearTimeout(t)
  }, [ok])
  return (
    <>
      <div className="ask">
        <div className={`face plain ${picked === null ? '' : ok ? 'flash' : 'shake'}`}>
          <div className="mid">
            {arabicFirst ? (
              <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
                {word.ar}
              </p>
            ) : (
              <p className="meaning large"><Ru>{word.ru}</Ru></p>
            )}
            {picked !== null && <Verdict ok={ok} />}
            {picked !== null && growth && <Grow growth={growth} />}
          </div>
        </div>
      </div>
      <Options
        options={options} right={word.id} picked={picked} arabic={!arabicFirst} onNext={onNext}
        onPick={(id) => {
          setPicked(id)
          onAnswer(id === word.id)
        }}
      />
    </>
  )
}

export function Gap({ word, growth, options, onAnswer, onNext }: Asked & { options: Word[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  const ok = picked === word.id
  return (
    <>
      <div className="ask">
        <div className={`face plain ${picked === null ? '' : ok ? 'flash' : 'shake'}`}>
          <div className="mid">
            <Example word={word} mode={picked === null ? 'gap' : 'mark'} />
            <p className={word.exampleRu ? '' : 'meaning'}><Ru>{word.exampleRu || word.ru}</Ru></p>
            {picked !== null && (
              <>
                <Verdict ok={ok} />
                {growth && <Grow growth={growth} />}
                <p>
                  <Ar className="ar-word">{word.ar}</Ar> <span className="muted"><Ru>{word.ru}</Ru></span>
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      <Options
        options={options} right={word.id} picked={picked} arabic onNext={onNext}
        onPick={(id) => {
          setPicked(id)
          onAnswer(id === word.id)
        }}
      />
    </>
  )
}

export function Write({ word, growth, all, onAnswer, onNext }: Asked & { all: Word[] }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<'exact' | 'soft' | 'wrong' | null>(null)
  const [other, setOther] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const picture = usePicture(word.hasImage ? word.id : null)

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    // Поле уходит с экрана вместе с курсором, iOS об этом не сообщает
    return () => void document.dispatchEvent(new Event('focusout'))
  }, [])

  const finish = (r: 'exact' | 'soft' | 'wrong') => {
    setResult(r)
    setOther('')
    onAnswer(r !== 'wrong')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (result) return onNext()
    if (!text.trim()) return input.current?.focus()
    const r = checkWriting(text, word, all)
    if (r !== 'other') return finish(r)
    // Другое слово с тем же переводом: это не ошибка, просим ещё раз
    setOther(text.trim())
    setText('')
    input.current?.focus()
  }

  return (
    <form className="write" onSubmit={submit}>
      <div className="ask">
        <div className={`face plain ${result === null ? '' : result === 'wrong' ? 'shake' : 'flash'}`}>
          <div className="mid">
            {picture && <img className="photo" src={picture} alt="" />}
            <p className="meaning large"><Ru>{word.ru}</Ru></p>
            {word.type && !result && <p className="muted">{TYPE_NAMES[word.type]}</p>}
            {other && (
              <p className="note" role="status">
                Верно, но сейчас учим другое слово. Вы написали <Ar>{other}</Ar>
              </p>
            )}
            {result && (
              <>
                <Verdict ok={result !== 'wrong'}>
                  {result === 'soft' ? 'Верно. Правильно пишется так:' : result === 'wrong' ? 'Неверно. Правильно так:' : 'Верно'}
                </Verdict>
                <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
                  {word.ar}
                </p>
                {growth && <Grow growth={growth} />}
                {result === 'wrong' && text.trim() && (
                  <p className="muted">
                    Вы написали: <Ar className="ar-text">{text}</Ar>
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <input
        ref={input} className="input ar" lang="ar" dir="rtl" aria-label="Напишите по-арабски" placeholder="اكتب هنا"
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint={result ? 'next' : 'done'}
        value={text} hidden={result !== null}
        onChange={(e) => setText(e.target.value)}
      />
      {/* Клавиатура не закрывается, когда нажимают на кнопки */}
      <div className="answers" onMouseDown={(e) => e.preventDefault()}>
        {result ? (
          // Свой key: иначе React превратит нажатую «Не помню» в эту кнопку, и то же нажатие проскочит разбор
          <button key="next" className="btn main show">
            Дальше
          </button>
        ) : (
          <>
            <button key="forgot" type="button" className="btn" onClick={() => finish('wrong')}>
              Не помню
            </button>
            <button key="check" className="btn main" disabled={!text.trim()}>
              Проверить
            </button>
          </>
        )}
      </div>
    </form>
  )
}

type Side = 'ru' | 'ar'

export function Pairs({ words, onPair }: { words: Word[]; onPair: (id: string, ok: boolean) => void }) {
  // Порядок и состав выбираются один раз: найденные пары остаются на местах
  const [left] = useState(() => shuffled(words))
  const [right] = useState(() => shuffled(words))
  const [chosen, setChosen] = useState<{ side: Side; id: string } | null>(null)
  const [found, setFound] = useState<string[]>([])
  const [miss, setMiss] = useState<{ ru: string; ar: string; n: number } | null>(null)

  const tap = (side: Side, id: string) => {
    setMiss(null)
    if (!chosen || chosen.side === side) return setChosen(chosen?.id === id ? null : { side, id })
    setChosen(null)
    if (chosen.id === id) {
      setFound([...found, id])
      onPair(id, true)
    } else {
      setMiss({ ru: side === 'ru' ? id : chosen.id, ar: side === 'ar' ? id : chosen.id, n: (miss?.n ?? 0) + 1 })
      // Ошибка засчитывается слову, которое выбрали первым
      onPair(chosen.id, false)
    }
  }
  const button = (side: Side, w: Word) => {
    const done = found.includes(w.id)
    const wrong = miss?.[side] === w.id
    return (
      <button
        key={w.id} className={`option ${done ? 'yes done' : wrong ? 'no shake' : ''}`} disabled={done}
        aria-pressed={chosen?.side === side && chosen.id === w.id} onClick={() => tap(side, w.id)}
      >
        {side === 'ru' ? <span><Ru>{w.ru}</Ru></span> : <Ar className="ar-word">{w.ar}</Ar>}
        {done && side === 'ru' && <Icon name="check" />}
        {wrong && side === 'ru' && <Icon name="cross" />}
      </button>
    )
  }
  return (
    <div className="pairs">
      <p className="muted">Нажмите на перевод и на его слово.</p>
      <div className="columns">
        <div>{left.map((w) => button('ru', w))}</div>
        <div>{right.map((w) => button('ar', w))}</div>
      </div>
      <p className="sr" role="status">
        {miss ? 'Неверно' : found.length > 0 ? 'Верно' : ''}
      </p>
    </div>
  )
}
