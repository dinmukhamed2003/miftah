import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { Ar, Example, Screen } from '../components/ui.tsx'
import type { Word } from '../db/schema.ts'
import { saveSetting, type Direction, type Settings } from '../db/settings.ts'
import { getAlive, setStar } from '../db/store.ts'
import { usePicture } from '../hooks.ts'
import { bareKey } from '../rules/arabic.ts'
import { wordsCount } from '../rules/names.ts'
import { back, go } from '../router.ts'
import { wordsToView } from '../study.ts'

/**
 * Просмотр карточек. На этапе 1 прогресс не меняется:
 * «Не знаю» возвращает карточку в конец, пока все не будут отмечены «Знаю».
 */
interface Viewing {
  address: string
  title: string
  total: number
  queue: string[]
  /** Растёт с каждым ответом: новая карточка каждый раз закрыта. */
  turn: number
}

/** Живёт вне экрана: можно уйти править слово и вернуться на то же место. */
let viewing: Viewing | null = null

export function CardsScreen({ address, query, settings }: { address: string; query: URLSearchParams; settings: Settings }) {
  const [state, setState] = useState<Viewing | null | 'lost'>(viewing?.address === address && viewing.queue.length > 0 ? viewing : null)
  const [open, setOpen] = useState(false)
  const [hint, setHint] = useState(false)
  const [leaving, setLeaving] = useState<{ word: Word; known: boolean; turn: number } | null>(null)

  const start = async () => {
    const found = await wordsToView(query, settings.folderOrder === 'mix')
    if (!found) return setState('lost')
    await saveSetting('current', found.target)
    viewing = { address, title: found.title, total: found.words.length, queue: found.words.map((w) => w.id), turn: 0 }
    setOpen(false)
    setHint(false)
    setState(viewing)
  }
  useEffect(() => {
    if (!state) void start()
  }, [])

  const id = state && state !== 'lost' ? state.queue[0] : undefined
  const word = useLiveQuery(async () => (id ? { id, row: await getAlive('word', id) } : null), [id])

  // Слово удалили во время просмотра: убираем его из очереди
  useEffect(() => {
    if (state && state !== 'lost' && word && word.id === id && !word.row) {
      viewing = { ...state, total: state.total - 1, queue: state.queue.slice(1), turn: state.turn + 1 }
      setState(viewing)
    }
  }, [word])

  if (state === 'lost' || (state && state.total === 0)) {
    return (
      <Screen title="Карточки" backTo="">
        <p className="empty">Здесь пока нет слов.</p>
      </Screen>
    )
  }
  if (!state) return <Screen title="" backTo="">{null}</Screen>

  if (!id) {
    return (
      <Screen
        title={state.title}
        backTo=""
        foot={
          <>
            <button className="btn" onClick={() => void start()}>
              Ещё раз
            </button>
            <button className="btn main" onClick={() => go('', true)}>
              На главную
            </button>
          </>
        }
      >
        <div className="empty">
          <p style={{ fontSize: '1.375rem', fontWeight: 600, color: 'var(--ink)' }}>Просмотрено: {wordsCount(state.total)}</p>
          <p>Это пока просмотр: расписание повторений появится на этапе 2.</p>
        </div>
      </Screen>
    )
  }

  const current = word?.row && word.id === id ? word.row : null
  const answer = (known: boolean) => {
    if (!current) return
    setLeaving({ word: current, known, turn: state.turn })
    const rest = state.queue.slice(1)
    viewing = { ...state, queue: known ? rest : [...rest, id], turn: state.turn + 1 }
    setOpen(false)
    setHint(false)
    setState(viewing)
  }
  const done = state.total - state.queue.length

  return (
    <Screen
      bare
      title={state.title}
      backTo=""
      onBack={() => {
        viewing = null
        back()
      }}
      actions={
        current && (
          <>
            <button className="icon-btn" aria-label="Важное" aria-pressed={current.starred === 1} onClick={() => void setStar(current.id, current.starred ? 0 : 1)}>
              <Icon name="star" className={current.starred ? 'full' : ''} />
            </button>
            <button className="icon-btn" aria-label="Изменить слово" onClick={() => go(`slovo/${current.id}`)}>
              <Icon name="edit" />
            </button>
          </>
        )
      }
    >
      <div className="cards">
        <div className="count">
          <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={done} aria-label="Просмотрено">
            <i style={{ width: `${(done / state.total) * 100}%` }} />
          </span>
          <span className="muted small">
            {done} из {state.total}
          </span>
        </div>
        <div className="deal">
          {current && (
            <Card key={state.turn} word={current} direction={settings.direction} open={open} hint={hint} onOpen={() => setOpen(true)} onHint={() => setHint(true)} />
          )}
          {leaving && (
            <div key={`x${leaving.turn}`} className={`leave ${leaving.known ? '' : 'left'}`} aria-hidden="true" onAnimationEnd={() => setLeaving(null)}>
              <Card word={leaving.word} direction={settings.direction} open hint={false} />
            </div>
          )}
        </div>
        <div className="answers">
          {open ? (
            <>
              <button className="btn no" onClick={() => answer(false)}>
                <Icon name="cross" /> Не знаю
              </button>
              <button className="btn yes" onClick={() => answer(true)}>
                <Icon name="check" /> Знаю
              </button>
            </>
          ) : (
            <button className="btn main show" onClick={() => setOpen(true)} disabled={!current}>
              Показать перевод
            </button>
          )}
        </div>
      </div>
    </Screen>
  )
}

const sizeClass = (ar: string) => (bareKey(ar).length > 11 ? 'big long' : 'big')

export function Card(p: { word: Word; direction: Direction; open: boolean; hint: boolean; onOpen?: () => void; onHint?: () => void }) {
  const { word } = p
  const picture = usePicture(word.hasImage ? word.id : null)
  const arabicFirst = p.direction === 'ar-ru'
  // Из русского в арабский подсказка закрывает само слово. Если место не отмечено, она выдала бы ответ
  const canHint = word.example !== '' && (arabicFirst || word.place !== null)
  const arabic = (
    <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
      {word.ar}
    </p>
  )
  const forms = [
    ['мн. число', word.plural],
    ['наст. время', word.present],
    ['масдар', word.masdar],
  ].filter(([, v]) => v)
  return (
    <div className={`flip ${p.open ? 'open' : ''}`}>
      <div className="face front" aria-hidden={p.open} onClick={p.open ? undefined : p.onOpen}>
        <div className="mid">
          {arabicFirst ? arabic : <p className="meaning">{word.ru}</p>}
          {canHint && p.hint && <Example word={word} mode={arabicFirst ? 'plain' : 'gap'} />}
        </div>
        {canHint && !p.hint && (
          <button
            className="btn bulb"
            tabIndex={p.open ? -1 : 0}
            onClick={(e) => {
              e.stopPropagation()
              p.onHint?.()
            }}
          >
            <Icon name="bulb" /> Подсказка
          </button>
        )}
      </div>
      <div className="face back" aria-hidden={!p.open}>
        <div className="mid">
          {picture && <img className="photo" src={picture} alt="" />}
          {arabic}
          <p className="meaning">{word.ru}</p>
          {forms.length > 0 && (
            <dl className="forms">
              {forms.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <Ar className="ar-word">{value}</Ar>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {word.example && (
            <div className="sample">
              <Example word={word} mode="mark" />
              {word.exampleRu && <p className="muted">{word.exampleRu}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
