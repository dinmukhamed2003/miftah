import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { showDay } from '../rules/day.ts'
import { plural } from '../rules/names.ts'
import { niceTop, type DayStat } from '../rules/stats.ts'

const fresh = (n: number) => plural(n, 'новое слово', 'новых слова', 'новых слов')
const repeats = (n: number) => plural(n, 'повторение', 'повторения', 'повторений')

/** Один ряд столбиков со своей шкалой: новых слов в разы меньше, чем повторений. */
function Columns({ title, values, at }: { title: string; values: number[]; at: number }) {
  const top = niceTop(Math.max(...values))
  return (
    <figure className="columns30">
      <figcaption>{title}</figcaption>
      <div className="plot">
        {[top, top / 2, 0].map((n) => (
          <span key={n} className="tick" style={{ bottom: `${(n / top) * 100}%` }}>
            <b>{n}</b>
          </span>
        ))}
        <div className="bars">
          {values.map((n, i) => (
            <span key={i} className={i === at ? 'on' : ''}>
              {n > 0 && <i style={{ height: `${(n / top) * 100}%` }} />}
            </span>
          ))}
        </div>
      </div>
    </figure>
  )
}

/** 30 дней: новые слова и повторения. Палец по графику выбирает день, числа дня стоят сверху. */
export function MonthChart({ days }: { days: DayStat[] }) {
  const last = days.length - 1
  const [at, setAt] = useState(last)
  const box = useRef<HTMLDivElement>(null)
  const day = days[at]!

  const point = (e: PointerEvent) => {
    const r = box.current?.querySelector('.bars')?.getBoundingClientRect()
    if (r) setAt(Math.min(last, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * days.length))))
  }
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setAt(Math.min(last, Math.max(0, to)))
  }
  const name = (d: DayStat) => (d === days[last] ? 'сегодня' : showDay(d.day))

  return (
    <div className="sheet month">
      <p className="readout" aria-hidden="true">
        <span className="muted">{name(day)}</span>
        <span>
          <b>{day.fresh}</b> {fresh(day.fresh).replace(/^\d+ /, '')}
        </span>
        <span>
          <b>{day.repeats}</b> {repeats(day.repeats).replace(/^\d+ /, '')}
        </span>
      </p>
      <div
        ref={box} className="charts" role="slider" tabIndex={0} aria-label="День на графике" aria-valuemin={0} aria-valuemax={last} aria-valuenow={at}
        aria-valuetext={`${name(day)}: ${fresh(day.fresh)}, ${repeats(day.repeats)}`}
        onPointerDown={point} onPointerMove={point} onKeyDown={key}
      >
        <Columns title="Новые слова" values={days.map((d) => d.fresh)} at={at} />
        <Columns title="Повторения" values={days.map((d) => d.repeats)} at={at} />
        <p className="dates muted small" aria-hidden="true">
          <span>{showDay(days[0]!.day)}</span>
          <span>сегодня</span>
        </p>
      </div>
      <details>
        <summary>Показать числами</summary>
        <table>
          <thead>
            <tr>
              <th>День</th>
              <th>Новые</th>
              <th>Повторения</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((d) => d.fresh + d.repeats > 0)
              .reverse()
              .map((d) => (
                <tr key={d.day}>
                  <td>{name(d)}</td>
                  <td>{d.fresh}</td>
                  <td>{d.repeats}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
