import { useLiveQuery } from 'dexie-react-hooks'
import { Icon, type IconName } from '../components/Icon.tsx'
import { Link, Screen } from '../components/ui.tsx'
import { allSentences, startedWords, todayMistakes } from '../db/practice.ts'
import { loadStudy } from '../db/runs.ts'
import { PHRASE_RUN } from '../study.ts'

export const MenuItem = ({ to, icon, title, text }: { to: string; icon: IconName; title: string; text?: string }) => (
  <li>
    <Link to={to} className="item">
      <Icon name={icon} />
      <span>
        <span className="t">{title}</span>
        {text && (
          <>
            <br />
            <span className="muted small">{text}</span>
          </>
        )}
      </span>
      <Icon name="go" className="go" />
    </Link>
  </li>
)

/** Четыре задания. Все берут только начатые слова и не меняют расписание. */
export function PracticeScreen({ day }: { day: string }) {
  const data = useLiveQuery(async () => {
    const study = await loadStudy()
    const mistakes = await todayMistakes(day, study)
    return { started: startedWords(study).length, sentences: (await allSentences()).length, mistakes: mistakes.length, left: mistakes.filter((m) => !m.fixed).length }
  }, [day])
  if (!data) return <Screen title="Практика">{null}</Screen>
  return (
    <Screen title="Практика">
      {data.started === 0 && <p className="note">Здесь только слова, которые вы уже начали. Сначала пройдите первый урок.</p>}
      <ul className="list">
        <MenuItem to="sprint" icon="timer" title="Спринт" text="60 секунд, выбор из 4" />
        <MenuItem to={PHRASE_RUN} icon="blocks" title="Переведи предложение" text="Собрать арабское предложение из слов" />
        <MenuItem to="svoyo" icon="edit" title="Своё предложение" text={data.sentences > 0 ? `Написано: ${data.sentences}` : 'Написать самому и показать учителю'} />
        <MenuItem
          to="oshibki-dnya" icon="retry" title="Ошибки дня"
          text={data.left > 0 ? `Осталось исправить: ${data.left}` : data.mistakes > 0 ? 'Все исправлены' : 'Сегодня ошибок нет'}
        />
      </ul>
    </Screen>
  )
}
