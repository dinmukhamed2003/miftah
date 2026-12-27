import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactNode } from 'react'
import { toast } from '../components/dialogs.tsx'
import { Screen, WordItem } from '../components/ui.tsx'
import { hardWords, todayMistakes } from '../db/practice.ts'
import { loadStudy } from '../db/runs.ts'
import type { Word } from '../db/schema.ts'
import { allWords, setPaused } from '../db/store.ts'
import { EASY_AFTER } from '../rules/ladder.ts'
import { plural } from '../rules/names.ts'
import { go } from '../router.ts'
import { HARD_RUN, lessonUrl, TODAY_RUN } from '../study.ts'

/** Особые списки слов: трудные, важные, отложенные, ошибки дня. */

function WordList({ title, backTo, about, empty, items, foot }: {
  title: string
  backTo: string
  about: string
  empty: string
  items: { word: Word; note?: string; act?: ReactNode }[] | undefined
  foot?: ReactNode
}) {
  if (!items) return <Screen title={title} backTo={backTo}>{null}</Screen>
  return (
    <Screen title={title} backTo={backTo} foot={items.length > 0 && foot}>
      {items.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <>
          <p className="muted" style={{ marginBottom: 14 }}>{about}</p>
          <ul className="list words">
            {items.map(({ word, note, act }) => (
              <li key={word.id}>
                <WordItem word={word} note={note} />
                {act}
              </li>
            ))}
          </ul>
        </>
      )}
    </Screen>
  )
}

export function HardScreen() {
  const items = useLiveQuery(async () =>
    hardWords(await loadStudy()).map(({ word, mark }) => ({
      word,
      note: `${plural(mark.errors, 'ошибка', 'ошибки', 'ошибок')}, верно подряд: ${mark.streak} из ${EASY_AFTER}`,
    })),
  )
  return (
    <WordList
      title="Трудные слова" backTo="" items={items}
      about="Слово попадает сюда после трёх ошибок и уходит после трёх верных ответов подряд в разных занятиях."
      empty="Трудных слов нет. Слово попадает сюда после трёх ошибок."
      foot={
        <button className="btn main" onClick={() => go(HARD_RUN)}>
          Повторить трудные
        </button>
      }
    />
  )
}

export function StarredScreen() {
  const items = useLiveQuery(async () =>
    (await allWords()).filter((w) => w.starred).map((word) => ({ word, note: word.paused ? 'отложено' : undefined })),
  )
  return (
    <WordList
      title="Важные слова" backTo="kolody" items={items}
      about="Слова, которые вы отметили звёздочкой."
      empty="Здесь будут слова, отмеченные звёздочкой. Она есть на карточке и на экране слова."
      foot={
        <button className="btn main" onClick={() => go(lessonUrl({ kind: 'starred' }))}>
          Учить только важные
        </button>
      }
    />
  )
}

export function PausedScreen() {
  const items = useLiveQuery(async () =>
    (await allWords())
      .filter((w) => w.paused)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((word) => ({
        word,
        act: (
          <button
            className="btn return"
            onClick={() => void setPaused(word.id, 0).then(() => toast('Слово вернулось в учёбу'))}
          >
            Вернуть
          </button>
        ),
      })),
  )
  return (
    <WordList
      title="Отложенные слова" backTo="kolody" items={items}
      about="Эти слова не появляются в уроках, упражнениях и тестах, пока вы их не вернёте."
      empty="Отложенных слов нет. Отложить слово можно кнопкой с двумя чёрточками вверху карточки."
    />
  )
}

export function MistakesScreen({ day }: { day: string }) {
  const found = useLiveQuery(async () => todayMistakes(day, await loadStudy()), [day])
  const left = found?.filter((m) => !m.fixed).length ?? 0
  return (
    <WordList
      title="Ошибки дня" backTo="praktika"
      items={found && [...found].sort((a, b) => Number(a.fixed) - Number(b.fixed)).map((m) => ({ word: m.word, note: m.fixed ? 'исправлено' : undefined }))}
      about="Слова, в которых вы сегодня ошиблись. Завтра список начнётся заново."
      empty="Сегодня ошибок нет."
      foot={
        left > 0 && (
          <button className="btn main" onClick={() => go(TODAY_RUN)}>
            Повторить ошибки: {left}
          </button>
        )
      }
    />
  )
}
