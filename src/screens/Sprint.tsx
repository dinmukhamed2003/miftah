import { useEffect, useRef, useState } from 'react'
import { sizeClass } from '../components/Card.tsx'
import { Options, Verdict } from '../components/exercises.tsx'
import { toast } from '../components/dialogs.tsx'
import { Ru, Screen, Segments, WordItem } from '../components/ui.tsx'
import { answerSprint, saveRecord, startedWords } from '../db/practice.ts'
import { loadStudy, type Study } from '../db/runs.ts'
import type { Word } from '../db/schema.ts'
import type { Direction, Settings } from '../db/settings.ts'
import { today } from '../rules/day.ts'
import { plural } from '../rules/names.ts'
import { pickOptions, shuffled } from '../rules/quiz.ts'
import { go } from '../router.ts'

const SECONDS = 60
/** Сколько видно ответ: верный мелькает, на ошибку можно успеть посмотреть. */
const RIGHT_MS = 250
const WRONG_MS = 1200

interface Result {
  right: number
  wrong: Word[]
  record: boolean
}

export function SprintScreen({ settings }: { settings: Settings }) {
  const [dir, setDir] = useState<Direction>(settings.direction)
  const [round, setRound] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  // Один раз: перечитывать весь словарь после каждого ответа незачем
  const [study, setStudy] = useState<Study | null>(null)
  useEffect(() => void loadStudy().then(setStudy), [])
  if (!study) return <Screen title="Спринт" backTo="praktika">{null}</Screen>

  const words = startedWords(study)
  const start = () => {
    setResult(null)
    setRound(round + 1)
  }
  const best = settings.records[dir]

  if (round > 0 && !result) {
    return (
      <SprintPlay
        key={round} words={words} all={study.words} dir={dir}
        onEnd={async (right, wrong) => setResult({ right, wrong, record: await saveRecord(dir, right).catch(() => false) })}
      />
    )
  }
  if (result) {
    return (
      <Screen
        title="Спринт"
        backTo="praktika"
        foot={
          <>
            <button className="btn" onClick={() => go('praktika', true)}>
              К практике
            </button>
            <button className="btn main" onClick={start}>
              Ещё раз
            </button>
          </>
        }
      >
        <div className="result">
          <p className="percent">{result.right}</p>
          <p className="muted">{plural(result.right, 'верный ответ', 'верных ответа', 'верных ответов').replace(/^\d+ /, '')} за 60 секунд</p>
          <p className="meaning" style={{ marginTop: 14 }}>{result.record ? 'Новый личный рекорд!' : `Личный рекорд: ${best}`}</p>
        </div>
        {result.wrong.length > 0 && (
          <section className="block">
            <h2>Ошибки</h2>
            <ul className="list words">
              {result.wrong.map((w) => (
                <li key={w.id}>
                  <WordItem word={w} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </Screen>
    )
  }

  const enough = words.some((w) => pickOptions(w, study.words))
  return (
    <Screen
      title="Спринт"
      backTo="praktika"
      foot={
        enough && (
          <button className="btn main" onClick={start}>
            Начать
          </button>
        )
      }
    >
      {enough ? (
        <div className="fields">
          <p>У вас 60 секунд. Ответьте верно на как можно больше слов.</p>
          <div className="field">
            <span>Направление</span>
            <Segments
              label="Направление спринта"
              value={dir}
              options={[{ value: 'ar-ru', label: 'С арабского на русский' }, { value: 'ru-ar', label: 'С русского на арабский' }]}
              onChange={setDir}
            />
          </div>
          <p className="muted">{best > 0 ? `Личный рекорд: ${best}` : 'Рекорда пока нет.'}</p>
        </div>
      ) : (
        <p className="empty">Здесь только слова, которые вы уже начали. Сначала пройдите первый урок.</p>
      )}
    </Screen>
  )
}

function SprintPlay({ words, all, dir, onEnd }: { words: Word[]; all: Word[]; dir: Direction; onEnd: (right: number, wrong: Word[]) => void }) {
  /** Слова по кругу: пока не прошли все, ни одно не повторится. */
  const queue = useRef<Word[]>([])
  const seen = useRef(new Map<string, 'ok' | 'err'>())
  const deal = (last: string | null) => {
    for (;;) {
      if (queue.current.length === 0) {
        const next = shuffled(words)
        // Новый круг не начинается со слова, которое только что было
        if (next.length > 1 && next[0]!.id === last) next.push(next.shift()!)
        queue.current = next
      }
      const word = queue.current.shift()!
      const options = pickOptions(word, words) ?? pickOptions(word, all)
      if (options) return { word, options, n: Math.random() }
    }
  }
  const [question, setQuestion] = useState(() => deal(null))
  const [picked, setPicked] = useState<string | null>(null)
  const [right, setRight] = useState(0)
  const [wrong, setWrong] = useState<Word[]>([])
  const [left, setLeft] = useState(SECONDS * 1000)
  const { word, options } = question

  // Пока приложение свёрнуто, время не идёт: такой большой шаг не засчитываем
  useEffect(() => {
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const passed = now - last
      last = now
      setLeft((ms) => Math.max(0, ms - (document.hidden ? 0 : Math.min(passed, 1000))))
    }, 200)
    return () => clearInterval(timer)
  }, [])
  const over = left === 0
  useEffect(() => {
    if (over) onEnd(right, wrong)
  }, [over])

  useEffect(() => {
    if (picked === null) return
    const t = setTimeout(() => {
      setPicked(null)
      setQuestion(deal(word.id))
    }, picked === word.id ? RIGHT_MS : WRONG_MS)
    return () => clearTimeout(t)
  }, [picked])

  const pick = (id: string) => {
    if (picked !== null || over) return
    const ok = id === word.id
    setPicked(id)
    if (ok) setRight(right + 1)
    else if (!wrong.includes(word)) setWrong([...wrong, word])
    const before = seen.current.get(word.id)
    // За один спринт не больше одной ошибки и одного верного ответа на слово
    const counts = ok ? before === undefined : before !== 'err'
    if (!ok || !before) seen.current.set(word.id, ok ? 'ok' : 'err')
    answerSprint(word.id, ok, counts, today()).catch((e) => {
      console.error(e)
      toast('Не удалось сохранить ответ.')
    })
  }

  const arabicFirst = dir === 'ar-ru'
  const seconds = Math.ceil(left / 1000)
  return (
    <Screen bare title={`Спринт: верно ${right}`} backTo="praktika">
      <div className="cards">
        <div className="count">
          <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={SECONDS} aria-valuenow={seconds} aria-label="Осталось секунд">
            <i className="clock" style={{ width: `${(left / SECONDS / 1000) * 100}%` }} />
          </span>
          <span className="muted small">{seconds} с</span>
        </div>
        <div className="ask">
          <div key={question.n} className={`face plain ${picked === null ? '' : picked === word.id ? 'flash' : 'shake'}`}>
            <div className="mid">
              {arabicFirst ? (
                <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
                  {word.ar}
                </p>
              ) : (
                <p className="meaning large"><Ru>{word.ru}</Ru></p>
              )}
              {picked !== null && <Verdict ok={picked === word.id} />}
            </div>
          </div>
        </div>
        <Options options={options} right={word.id} picked={picked} arabic={!arabicFirst} onPick={pick} />
      </div>
    </Screen>
  )
}
