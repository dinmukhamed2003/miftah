import { useEffect, useRef, useState } from 'react'
import type { Word } from '../db/schema.ts'
import { phraseWords, sameOrder, scrambled } from '../rules/phrase.ts'
import { Verdict } from './exercises.tsx'
import { Icon } from './Icon.tsx'
import { Example, Ru } from './ui.tsx'

/** «Переведи предложение»: нажатиями собрать арабское предложение из перемешанных слов. */
export function Phrase({ word, onAnswer, onNext, onDecide }: {
  word: Word
  /** Совпало с образцом: ответ сохраняется, а человек читает разбор до «Дальше». */
  onAnswer: (ok: boolean) => void
  onNext: () => void
  /** Не совпало: решает человек. */
  onDecide: (ok: boolean) => void
}) {
  const [right] = useState(() => phraseWords(word.example))
  const [chips] = useState(() => scrambled(right))
  const [picked, setPicked] = useState<number[]>([])
  const [result, setResult] = useState<'same' | 'differs' | null>(null)

  // Длинное предложение на маленьком экране: последние слова всегда видны
  const face = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (picked.length > 0) face.current?.scrollTo(0, face.current.scrollHeight)
  }, [picked])

  const check = () => {
    const same = sameOrder(picked.map((i) => chips[i]!), right)
    setResult(same ? 'same' : 'differs')
    if (same) onAnswer(true)
  }

  return (
    <>
      <div className="ask">
        <div ref={face} className={`face plain ${result === 'same' ? 'flash' : ''}`}>
          <div className="mid">
            <p className="meaning"><Ru>{word.exampleRu}</Ru></p>
            {result !== 'same' && (
              <div className="tokens built" dir="rtl" lang="ar" role="group" aria-label="Ваше предложение">
                {picked.map((i) => (
                  <button key={i} className="ar" disabled={result !== null} onClick={() => setPicked(picked.filter((x) => x !== i))}>
                    {chips[i]}
                  </button>
                ))}
                {picked.length === 0 && <span className="muted small">Нажимайте на слова снизу</span>}
              </div>
            )}
            {result === 'same' && <Verdict ok />}
            {result && (
              <div className="sample" role={result === 'differs' ? 'status' : undefined}>
                {result === 'differs' && <p className="muted small">Отличается от образца:</p>}
                <Example word={word} mode="mark" />
              </div>
            )}
            {result === 'differs' && <p className="muted small">В арабском порядок слов бывает разным. Если ваш вариант тоже верный, засчитайте его.</p>}
          </div>
        </div>
      </div>
      {result === null && (
        <div className="tokens pool" dir="rtl" lang="ar" role="group" aria-label="Слова">
          {chips.map((t, i) => (
            // Нажатое слово оставляет пустое место: остальные не прыгают под пальцем
            <button key={i} className="ar" style={{ visibility: picked.includes(i) ? 'hidden' : undefined }} onClick={() => setPicked([...picked, i])}>
              {t}
            </button>
          ))}
        </div>
      )}
      <div className="answers">
        {result === null && (
          <button key="check" className="btn main show" disabled={picked.length < chips.length} onClick={check}>
            Проверить
          </button>
        )}
        {result === 'same' && (
          <button key="next" className="btn main show" onClick={onNext}>
            Дальше
          </button>
        )}
        {result === 'differs' && (
          <>
            <button key="no" className="btn no" onClick={() => onDecide(false)}>
              <Icon name="cross" /> Это ошибка
            </button>
            <button key="yes" className="btn yes" onClick={() => onDecide(true)}>
              <Icon name="check" /> Засчитать
            </button>
          </>
        )}
      </div>
    </>
  )
}
