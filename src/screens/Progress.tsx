import { useLiveQuery } from 'dexie-react-hooks'
import { MonthChart } from '../components/Chart.tsx'
import { PLANTS } from '../components/Grow.tsx'
import { Bar, Fact, Screen } from '../components/ui.tsx'
import { loadStats } from '../db/practice.ts'
import { plural } from '../rules/names.ts'

export function ProgressScreen({ day }: { day: string }) {
  const s = useLiveQuery(() => loadStats(day), [day])
  if (!s) return <Screen title="Прогресс">{null}</Screen>
  const { stages, days } = s
  const used = days.some((d) => d.fresh + d.repeats > 0)
  return (
    <Screen title="Прогресс">
      <dl className="facts two sheet">
        <Fact n={<><span aria-hidden="true">🔥</span> {s.streak}</>}>{plural(s.streak, 'день подряд', 'дня подряд', 'дней подряд').replace(/^\d+ /, '')}</Fact>
        <Fact n={s.percent === null ? '–' : `${s.percent}%`}>верных ответов за 30 дней</Fact>
      </dl>
      <section className="block">
        <h2>Рост слов</h2>
        <div className="sheet stack">
          <dl className="facts">
            <Fact n={<><span aria-hidden="true">{PLANTS.sprout}</span> {stages.sprout}</>}>начали расти</Fact>
            <Fact n={<><span aria-hidden="true">{PLANTS.herb}</span> {stages.herb}</>}>подросли</Fact>
            <Fact n={<><span aria-hidden="true">{PLANTS.tree}</span> {stages.tree}</>}>выросли</Fact>
          </dl>
          <div className="learned">
            <p>
              Выучено слов: <b>{stages.learned}</b> из {s.total}
            </p>
            <Bar value={stages.learned} total={s.total} label="Выучено слов" />
            <p className="muted small">Слово выучено, когда прошло всю лестницу повторений. На это нужно почти полгода.</p>
          </div>
        </div>
      </section>
      <section className="block">
        <h2>За 30 дней</h2>
        {used ? <MonthChart days={days} /> : <p className="sheet muted">График появится после первого урока.</p>}
      </section>
    </Screen>
  )
}
