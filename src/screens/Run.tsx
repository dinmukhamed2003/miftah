import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Card } from '../components/Card.tsx'
import { Choice, Gap, Meet, Pairs, Write } from '../components/exercises.tsx'
import { ask, toast } from '../components/dialogs.tsx'
import { Icon } from '../components/Icon.tsx'
import { Phrase } from '../components/Phrase.tsx'
import { Screen } from '../components/ui.tsx'
import { addExtra, answer, pauseIn, saveRun, undo } from '../db/runs.ts'
import { db, type Word } from '../db/schema.ts'
import type { Settings } from '../db/settings.ts'
import { allWords, setStar } from '../db/store.ts'
import { today } from '../rules/day.ts'
import { growth as growthOf, type Growth } from '../rules/ladder.ts'
import { pickOptions, realExercise } from '../rules/quiz.ts'
import { remaining, type Move, type Run, type Task } from '../rules/run.ts'
import { back, go, snapshot } from '../router.ts'
import { HOME_LESSON, kindOf, markPassed, nextFresh, startRun, type Nothing } from '../study.ts'
import { NothingScreen, Summary } from './RunEnd.tsx'

/** Занятие, из которого вышли править слово: после правки продолжается без вопросов. */
let session: { address: string; key: string } | null = null

/** Урок, тест, общее повторение, экзамен и практика по словам. */
export function RunScreen({ address, settings }: { address: string; settings: Settings }) {
  const kind = kindOf(address)!
  const [phase, setPhase] = useState<'wait' | 'play' | Nothing>('wait')
  const asked = useRef(false)

  const play = (run: Run) => {
    session = { address, key: run.key }
    setPhase('play')
  }
  const start = async () => {
    setPhase('wait')
    const r = await startRun(address)
    if ('run' in r) play(r.run)
    else setPhase(r.nothing)
  }
  const open = async () => {
    const run = (await db.runs.get(kind))?.run
    if (run && session?.address === address && session.key === run.key) return setPhase('play')
    // «Ошибки дня» и «Трудные» собираются заново: исправленные слова туда уже не попадут
    if (!run || run.finished || kind === 'today' || kind === 'hard') return start()
    if (kind === 'lesson') {
      if (run.day !== today()) return start()
      if (address === HOME_LESSON || run.key === address) return play(run)
      const what = await ask<'old' | 'new'>('Есть незаконченный урок', `«${run.title}». Если начать другой, ответы сохранятся, а недоученные слова придут первыми.`, [
        { label: 'Продолжить его', value: 'old', kind: 'main' },
        { label: 'Начать другой', value: 'new' },
      ])
      if (what === 'old') return go(HOME_LESSON, true)
      return what === 'new' ? start() : back()
    }
    if (run.key !== address) return start()
    const what = await ask<'old' | 'new'>(run.title, `Пройдено ${run.done} из ${run.done + remaining(run)}.`, [
      { label: 'Продолжить', value: 'old', kind: 'main' },
      { label: 'Начать заново', value: 'new' },
    ])
    if (what === 'old') {
      // Начали вчера, а продолжают сегодня: ошибки должны попасть в сегодняшние
      if (run.day !== today()) await saveRun({ ...run, day: today() })
      return play(run)
    }
    return what === 'new' ? start() : back()
  }

  useEffect(() => {
    if (!asked.current) {
      asked.current = true
      void open()
    }
    return () => {
      if (!snapshot().startsWith('slovo/')) session = null
    }
  }, [])

  const row = useLiveQuery(() => db.runs.get(kind), [kind])
  const all = useLiveQuery(allWords)

  if (phase !== 'wait' && phase !== 'play') {
    const more = async () => {
      await addExtra(today())
      void start()
    }
    return <NothingScreen nothing={phase} perDay={settings.newPerDay} onMore={() => void more()} />
  }
  if (phase === 'wait' || !row || !all) return <Screen title="" backTo="">{null}</Screen>
  return <Player run={row.run} undone={row.undone} canUndo={row.undo !== null} all={all} settings={settings} onRestart={() => void start()} />
}

const LESSON_STAGE = { gap: 'Повторение', write: 'Повторение', meet: 'Знакомство', choice: 'Выбор из 4', pairs: 'Найти пары', card: 'Вспомните сами', build: '', drill: '', recall: '' } as const
const stageOf = (run: Run, t: Task | undefined) =>
  run.id !== 'lesson' ? run.title : !t ? 'Итог дня' : 'role' in t && (t.role === 'repeat' || t.role === 'again') ? 'Повторение' : LESSON_STAGE[t.t]

function Player({ run, undone, canUndo, all, settings, onRestart }: { run: Run; undone: number; canUndo: boolean; all: Word[]; settings: Settings; onRestart: () => void }) {
  const kind = run.id
  /** Задание, на которое уже ответили, но ответ ещё рассматривают. */
  const [held, setHeld] = useState<Task | null>(null)
  /** Последнее отвеченное задание: пока база не записала ответ, второй раз его не показываем. */
  const [spent, setSpent] = useState(0)
  /** Растёт, если ответ не сохранился: задание начинается заново. */
  const [round, setRound] = useState(0)
  const [leaving, setLeaving] = useState<{ word: Word; known: boolean; key: string } | null>(null)
  /** Слово выросло от последнего ответа. */
  const [growth, setGrowth] = useState<Growth | null>(null)
  /** Урок закончился прямо сейчас, а не открыт заново: тогда ключ поворачивается. */
  const played = useRef(false)

  const task = held ?? run.tasks[0]
  const byId = new Map(all.filter((w) => !w.paused).map((w) => [w.id, w]))
  const lost = held || !task ? [] : 'ids' in task ? task.ids.filter((id) => !byId.has(id)) : 'id' in task && !byId.has(task.id) ? [task.id] : []

  // Слово удалили посреди занятия: убираем его отовсюду
  useEffect(() => {
    if (task && lost[0]) void answer(kind, task.k, { a: 'drop', id: lost[0] })
  }, [task?.k, lost[0]])

  const send = async (t: Task, move: Move) => {
    try {
      const next = await answer(kind, t.k, move)
      if (next?.finished) await markPassed(next)
    } catch (e) {
      console.error(e)
      setHeld(null)
      setSpent(0)
      setRound((n) => n + 1)
      toast('Не удалось сохранить ответ. Попробуйте ещё раз.')
    }
  }
  /** Ответ сохраняется сразу, а на экране остаётся разбор до «Дальше». */
  const hold = (t: Task, ok: boolean) => {
    const grows = ok && 'role' in t && t.role === 'repeat' && 'id' in t && mark?.id === t.id
    setGrowth(grows ? growthOf(mark, run.day) : null)
    setHeld(t)
    setSpent(t.k)
    void send(t, { a: 'answer', ok })
  }
  const pass = (t: Task, move: Move) => {
    setSpent(t.k)
    void send(t, move)
  }
  // Сработало «Отменить»: занятие вернулось на шаг назад
  useEffect(() => {
    setHeld(null)
    setSpent(0)
    setLeaving(null)
  }, [undone])

  const id = task && 'id' in task ? task.id : ''
  const mark = useLiveQuery(() => db.progress.get(id), [id])
  useEffect(() => {
    if (task) played.current = true
  }, [task])

  const pause = async (w: Word) => {
    try {
      const next = held === null && task?.t === 'meet' ? await nextFresh(run) : null
      const after = await pauseIn(kind, w.id, next)
      setHeld(null)
      if (after?.finished) await markPassed(after)
      toast('Слово отложено. Вернуть его можно в «Колодах».')
    } catch (e) {
      console.error(e)
      toast('Не удалось отложить слово. Попробуйте ещё раз.')
    }
  }

  const total = run.done + remaining(run)
  const word = task && 'id' in task ? byId.get(task.id) : undefined
  const shown = word && (held !== null || task?.t === 'meet' || task?.t === 'card')

  const actions = (
    <>
      <button className="icon-btn" aria-label="Отменить последний ответ" disabled={!canUndo} onClick={() => void undo(kind)}>
        <Icon name="undo" />
      </button>
      {shown && (
        <>
          <button className="icon-btn" aria-label="Важное" aria-pressed={word.starred === 1} onClick={() => void setStar(word.id, word.starred ? 0 : 1)}>
            <Icon name="star" className={word.starred ? 'full' : ''} />
          </button>
          <button className="icon-btn" aria-label="Изменить слово" onClick={() => go(`slovo/${word.id}`)}>
            <Icon name="edit" />
          </button>
          <button className="icon-btn" aria-label="Отложить слово" onClick={() => void pause(word)}>
            <Icon name="pause" />
          </button>
        </>
      )}
    </>
  )

  if (!task) return <Summary fresh={played.current} run={run} title={stageOf(run, task)} actions={actions} all={byId} settings={settings} onRestart={onRestart} />

  const ready = lost.length === 0 && (held !== null || task.k !== spent)
  return (
    <Screen bare title={stageOf(run, task)} backTo="" actions={actions}>
      <div className="cards">
        <div className="count">
          <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={run.done} aria-label="Пройдено">
            <i style={{ width: `${total ? (run.done / total) * 100 : 0}%` }} />
          </span>
          <span className="muted small">
            {run.done} из {total}
          </span>
        </div>
        {'check' in task && task.check && <p className="muted small">Вы отметили это слово «Уже знаю». Проверим один раз.</p>}
        {ready && (
          <TaskView
            key={`${task.k}-${round}-${undone}`} task={task} word={word} byId={byId} direction={settings.direction} growth={growth}
            onHold={(ok) => hold(task, ok)} onNext={() => setHeld(null)} onPass={(m) => pass(task, m)}
            onPair={(id, ok) => void send(task, { a: 'pair', id, ok })}
            onKnown={async () => pass(task, { a: 'known', next: await nextFresh(run) })}
            onCard={(ok) => {
              if (word) setLeaving({ word, known: ok, key: `${task.k}-${undone}` })
              pass(task, { a: 'answer', ok })
            }}
          />
        )}
        {leaving && (
          <div key={leaving.key} className={`leave ${leaving.known ? '' : 'left'}`} aria-hidden="true" onAnimationEnd={() => setLeaving(null)}>
            <Card word={leaving.word} direction={settings.direction} open hint={false} />
          </div>
        )}
      </div>
    </Screen>
  )
}

interface TaskProps {
  task: Task
  word: Word | undefined
  byId: Map<string, Word>
  direction: Settings['direction']
  growth: Growth | null
  onHold: (ok: boolean) => void
  onNext: () => void
  onPass: (m: Move) => void
  onPair: (id: string, ok: boolean) => void
  onKnown: () => void
  onCard: (ok: boolean) => void
}

function TaskView(p: TaskProps) {
  const { task, word } = p
  // Варианты выбираются один раз на задание: правка ⭐ их не перемешивает
  const [options] = useState(() => (word && (task.t === 'choice' || task.t === 'gap') ? pickOptions(word, [...p.byId.values()]) : null))

  if (task.t === 'pairs') return <Pairs words={task.ids.flatMap((id) => p.byId.get(id) ?? [])} onPair={p.onPair} />
  if (!word || task.t === 'drill' || task.t === 'recall') return null
  if (task.t === 'meet') return <Meet word={word} onNext={() => p.onPass({ a: 'met' })} onKnown={p.onKnown} />

  if (task.t === 'build') return <Phrase word={word} onAnswer={p.onHold} onNext={p.onNext} onDecide={(ok) => p.onPass({ a: 'answer', ok })} />

  const asked = { word, growth: p.growth, onAnswer: p.onHold, onNext: p.onNext }
  switch (realExercise(task.t, word.example !== '' && word.place !== null, options !== null)) {
    case 'choice': return <Choice {...asked} options={options!} dir={task.t === 'choice' ? task.dir : 'ar-ru'} />
    case 'gap': return <Gap {...asked} options={options!} />
    case 'write': return <Write {...asked} all={[...p.byId.values()]} />
    // Карточка вместо упражнения идёт в его направлении, остальные по настройке
    default: return <CardTask word={word} direction={task.t === 'choice' ? task.dir : task.t === 'gap' ? 'ar-ru' : p.direction} onAnswer={p.onCard} />
  }
}

function CardTask({ word, direction, onAnswer }: { word: Word; direction: Settings['direction']; onAnswer: (ok: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [hint, setHint] = useState(false)
  return (
    <>
      <div className="deal">
        <Card word={word} direction={direction} open={open} hint={hint} onOpen={() => setOpen(true)} onHint={() => setHint(true)} />
      </div>
      <div className="answers">
        {open ? (
          <>
            <button className="btn no" onClick={() => onAnswer(false)}>
              <Icon name="cross" /> Не знаю
            </button>
            <button className="btn yes" onClick={() => onAnswer(true)}>
              <Icon name="check" /> Знаю
            </button>
          </>
        ) : (
          <button className="btn main show" onClick={() => setOpen(true)}>
            Показать перевод
          </button>
        )}
      </div>
    </>
  )
}
