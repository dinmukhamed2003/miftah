import type { Growth, Stage } from '../rules/ladder.ts'

export const PLANTS: Record<Stage, string> = { sprout: '🌱', herb: '🌿', tree: '🌳' }

/** «Слово выросло»: 🌱 превращается в 🌿, затем в 🌳. */
export const Grow = ({ growth: { from, to, learned } }: { growth: Growth }) => (
  <p className="grow" role="status">
    <span className="plant" aria-hidden="true">
      {from && from !== to && <i className="was">{PLANTS[from]}</i>}
      <i className="now">{PLANTS[to]}</i>
    </span>
    {learned ? 'Слово выучено' : 'Слово выросло'}
  </p>
)
