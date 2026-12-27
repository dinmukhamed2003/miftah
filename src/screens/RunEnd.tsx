import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactNode } from 'react'
import { ask } from '../components/dialogs.tsx'
import { Link, Screen, WordItem } from '../components/ui.tsx'
import { addExtra, currentStreak } from '../db/runs.ts'
import type { Word } from '../db/schema.ts'
import type { Settings } from '../db/settings.ts'
import { deckWords } from '../db/store.ts'
import { showDay, today } from '../rules/day.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { score, type Run } from '../rules/run.ts'
import { go } from '../router.ts'
import { cardsUrl, homeState, mistakesUrl, offersAfter, reviewUrl, testUrl, type Nothing, type Offers } from '../study.ts'

/** Тест по колоде: 20 случайных слов или вся колода. */
export async function askTest(deckId: string): Promise<void> {
  const n = (await deckWords(deckId)).filter((w) => !w.paused).length
  if (n <= 20) return go(testUrl(deckId, true))
  const all = await ask('Тест по колоде', 'Сколько слов проверить?', [
    { label: '20 случайных слов', value: false, kind: 'main' },
    { label: `Вся колода, ${wordsCount(n)}`, value: true },
  ])
  if (all !== null) go(testUrl(deckId, all))
}

export const OfferNote = ({ offers: o, named = false }: { offers: Offers; named?: boolean }) => {
  const name = named ? ` «${o.deck.name}»` : ''
  return (
    <>
      {o.triple !== null && (
        <div className="note">
          <p>
            Части {o.triple * 3 - 2}–{o.triple * 3}
            {named && ` колоды${name}`} пройдены. Самое время повторить их вместе.
          </p>
          <Link to={reviewUrl(o.deck.id, o.triple)} className="btn main wide" style={{ marginTop: 12 }}>
            Общее повторение
          </Link>
        </div>
      )}
      {o.test && (
        <div className="note">
          <p>Вся колода{name} пройдена. Проверьте себя.</p>
          <button className="btn main wide" style={{ marginTop: 12 }} onClick={() => void askTest(o.deck.id)}>
            Пройти тест
          </button>
        </div>
      )}
    </>
  )
}

const HomeButton = () => (
  <button className="btn main" onClick={() => go('', true)}>
    На главную
  </button>
)

export function NothingScreen({ nothing, perDay, onMore }: { nothing: Nothing; perDay: number; onMore: () => void }) {
  const target = nothing.why === 'waiting' ? nothing.target : null
  return (
    <Screen
      title={nothing.why === 'lost' ? 'Не найдено' : 'Урок'}
      backTo=""
      foot={
        <>
          {nothing.why === 'enough' && (
            <button className="btn" onClick={onMore}>
              Ещё 5 слов
            </button>
          )}
          {target && (
            <button className="btn" onClick={() => go(cardsUrl(target), true)}>
              Пройти карточками
            </button>
          )}
          {nothing.why === 'waiting' && !target && (
            <button className="btn" onClick={() => go('kolody', true)}>
              Выбрать колоду
            </button>
          )}
          <HomeButton />
        </>
      }
    >
      <div className="empty">
        {nothing.why === 'lost' && <p>Этого здесь уже нет: возможно, колоду или папку удалили.</p>}
        {nothing.why === 'empty' && <p>Здесь пока нет слов.</p>}
        {nothing.why === 'enough' && <p>На сегодня новых слов достаточно: {wordsCount(perDay)}. Повторять здесь пока нечего.</p>}
        {nothing.why === 'overload' && <p>Сначала повторим накопившееся, поэтому новых слов сегодня нет. На сегодня повторений хватит, остальные придут завтра.</p>}
        {nothing.why === 'waiting' && (
          <p>
            Все слова здесь уже начаты.
            {nothing.next && ` Ближайшее повторение: ${showDay(nothing.next)}.`}
          </p>
        )}
      </div>
    </Screen>
  )
}

const Fact = ({ n, children }: { n: ReactNode; children: ReactNode }) => (
  <div>
    <dt>{children}</dt>
    <dd>{n}</dd>
  </div>
)

export function Summary(p: { run: Run; title: string; actions: ReactNode; all: Map<string, Word>; settings: Settings; onRestart: () => void }) {
  if (p.run.id === 'lesson') return <DaySummary {...p} />
  return <QuizSummary {...p} />
}

function DaySummary({ run, title, actions, settings, onRestart }: Parameters<typeof Summary>[0]) {
  const data = useLiveQuery(
    async () => ({ home: await homeState(settings), streak: await currentStreak(run.day), offers: await offersAfter(run) }),
    [settings, run],
  )
  if (!data) return <Screen title={title} backTo="" actions={actions}>{null}</Screen>
  const { plan, freshHere } = data.home
  const more = async () => {
    await addExtra(today())
    onRestart()
  }
  const left = [plan.repeats > 0 && `${plan.repeats} повторить`, plan.fresh > 0 && `${plan.fresh} новых`].filter(Boolean).join(' · ')
  return (
    <Screen title={title} backTo="" actions={actions} foot={<HomeButton />}>
      <div className="stack">
        <dl className="facts sheet">
          <Fact n={plan.learnedToday}>{plural(plan.learnedToday, 'слово выучено', 'слова выучено', 'слов выучено').replace(/^\d+ /, '')}</Fact>
          <Fact n={plan.wrongToday}>{plural(plan.wrongToday, 'слово с ошибкой', 'слова с ошибкой', 'слов с ошибкой').replace(/^\d+ /, '')}</Fact>
          <Fact n={data.streak}>{plural(data.streak, 'день подряд', 'дня подряд', 'дней подряд').replace(/^\d+ /, '')}</Fact>
        </dl>
        {plan.done && <p className="muted" style={{ textAlign: 'center' }}>План на сегодня выполнен.</p>}
        {!plan.done && (
          <div className="note">
            <p>На сегодня осталось: {left}.</p>
            {plan.repeats > 0 || freshHere > 0 ? (
              <button className="btn main wide" style={{ marginTop: 12 }} onClick={() => (run.address === 'urok' ? onRestart() : go('urok', true))}>
                Продолжить
              </button>
            ) : (
              <>
                <p>Здесь новые слова закончились.</p>
                <Link to="kolody" className="btn main wide" style={{ marginTop: 12 }}>
                  Выбрать следующую колоду
                </Link>
              </>
            )}
          </div>
        )}
        {data.offers.map((o) => (
          <OfferNote key={o.deck.id} offers={o} named />
        ))}
        {plan.done && !plan.overload && plan.freshLeft > 0 && (
          <button className="btn" onClick={() => void more()}>
            Ещё 5 слов
          </button>
        )}
      </div>
    </Screen>
  )
}

function QuizSummary({ run, title, actions, all, onRestart }: Parameters<typeof Summary>[0]) {
  const cards = run.id === 'exam' || run.id === 'mistakes'
  const wrong = run.wrong.flatMap((id) => all.get(id) ?? [])
  return (
    <Screen
      title={title}
      backTo=""
      actions={actions}
      foot={
        <>
          {cards ? (
            <button className="btn" onClick={onRestart}>
              Ещё раз
            </button>
          ) : (
            wrong.length > 0 && (
              <button className="btn" onClick={() => go(mistakesUrl(run.id === 'review' ? 'review' : 'test'), true)}>
                Повторить ошибки
              </button>
            )
          )}
          <HomeButton />
        </>
      }
    >
      <div className="result">
        {cards ? (
          <p className="meaning">Все слова отмечены «Знаю»: {run.words.length}</p>
        ) : (
          <>
            <p className="percent">{score(run)}%</p>
            <p className="muted">
              Верно {run.words.length - run.wrong.length} из {run.words.length}
            </p>
          </>
        )}
      </div>
      {wrong.length > 0 && (
        <section className="block">
          <h2>{cards ? 'Вспомнились не сразу' : 'Ошибки'}</h2>
          <ul className="list words">
            {wrong.map((w) => (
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
