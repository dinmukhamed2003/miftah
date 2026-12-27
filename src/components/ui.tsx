import type { AnchorHTMLAttributes, ReactNode } from 'react'
import type { Word } from '../db/schema.ts'
import { splitArabic } from '../rules/arabic.ts'
import { tokenize } from '../rules/place.ts'
import { back } from '../router.ts'
import { Icon } from './Icon.tsx'

export const Link = ({ to, children, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
  <a {...rest} href={`#/${to}`}>
    {children}
  </a>
)

export function Screen(p: {
  title: ReactNode
  /** Куда вернуться, если истории нет. Не задано: стрелки нет. */
  backTo?: string
  onBack?: () => void
  actions?: ReactNode
  foot?: ReactNode
  bare?: boolean
  children: ReactNode
}) {
  return (
    <section className="screen">
      <header className="head">
        {p.backTo !== undefined && (
          <button className="icon-btn" aria-label="Назад" onClick={p.onBack ?? (() => back(p.backTo))}>
            <Icon name="back" />
          </button>
        )}
        <h1>{p.title}</h1>
        {p.actions}
      </header>
      {p.bare ? p.children : <div className="body">{p.children}</div>}
      {p.foot && <footer className="foot">{p.foot}</footer>}
    </section>
  )
}

/** Арабский кусок внутри русского экрана: порядок и скобки не путаются. */
export const Ar = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <bdi lang="ar" dir="rtl" className={`ar ${className}`}>
    {children}
  </bdi>
)

/** Перевод. В нём бывают арабские предлоги: «заботиться (к чему بـ)», скобки вокруг них не должны прыгать. */
export const Ru = ({ children }: { children: string }) => splitArabic(children).map((s, i) => (i % 2 ? <Ar key={i} className="inside">{s}</Ar> : s))

/** Пример, где изучаемое слово выделено или закрыто пропуском. */
export function Example({ word, mode }: { word: Pick<Word, 'example' | 'place'>; mode: 'mark' | 'plain' | 'gap' }) {
  const tokens = tokenize(word.example)
  return (
    <p lang="ar" dir="rtl" className="ar ar-text">
      {tokens.map((t, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {i === word.place && mode === 'gap' ? (
            <span className="gap" role="img" aria-label="пропуск" />
          ) : i === word.place && mode === 'mark' ? (
            <span className="hl">{t}</span>
          ) : (
            t
          )}
        </span>
      ))}
    </p>
  )
}

/** Предложение, в котором нажимают на изучаемое слово. */
export const PlacePicker = ({ example, place, onPick }: { example: string; place: number | null; onPick: (i: number | null) => void }) => (
  <div className="tokens" dir="rtl" lang="ar" role="group" aria-label="Слова примера">
    {tokenize(example).map((t, i) => (
      <button key={i} type="button" className="ar" aria-pressed={i === place} onClick={() => onPick(i === place ? null : i)}>
        {t}
      </button>
    ))}
  </div>
)

export const Bar = ({ value, total, label = 'Начато слов' }: { value: number; total: number; label?: string }) => (
  <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} aria-label={label}>
    <i style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
  </span>
)

/** Число и подпись под ним. */
export const Fact = ({ n, children }: { n: ReactNode; children: ReactNode }) => (
  <div>
    <dt>{children}</dt>
    <dd>{n}</dd>
  </div>
)

export function Segments<T extends string | number>(p: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === p.value} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const WordItem = ({ word, note }: { word: Word; note?: string }) => (
  <Link to={`slovo/${word.id}`} className="word">
    <span className="ru">
      {word.starred === 1 && <Icon name="star" className="star full" />} <Ru>{word.ru}</Ru>
      {note && <small>{note}</small>}
    </span>
    <Ar className="ar-word">{word.ar}</Ar>
  </Link>
)
