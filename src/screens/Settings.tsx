import { useState } from 'react'
import { saveBackup } from '../backupFile.ts'
import { saveExcel } from '../excelFile.ts'
import { Icon } from '../components/Icon.tsx'
import { ask, toast } from '../components/dialogs.tsx'
import { Ar, Link, Screen, Segments } from '../components/ui.tsx'
import { readBackup, restoreBackup } from '../db/backup.ts'
import { readAccount } from '../db/base.ts'
import { saveSetting, type Settings } from '../db/settings.ts'
import { allWords, setNewPerDay } from '../db/store.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { AccountBlock } from './Account.tsx'
import { RemindersBlock } from './Reminders.tsx'

const STANDARD = [5, 10, 15, 20]

export function PerDay({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [own, setOwn] = useState(!STANDARD.includes(value))
  const [text, setText] = useState(String(value))
  const type = (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 3)
    setText(clean)
    const n = Number(clean)
    if (n >= 1) onChange(n)
  }
  return (
    <div className="field">
      <span>Новых слов в день</span>
      <Segments
        label="Новых слов в день"
        value={own ? 0 : value}
        options={[...STANDARD.map((n) => ({ value: n, label: String(n) })), { value: 0, label: 'Своё' }]}
        onChange={(n) => {
          setOwn(n === 0)
          if (n > 0) onChange(n)
          else setText(String(value))
        }}
      />
      {own && <input className="input" inputMode="numeric" aria-label="Своё число слов в день" value={text} onChange={(e) => type(e.target.value)} />}
      {value > 30 && <p className="note">Это много: через несколько недель повторений станет очень много каждый день.</p>}
    </div>
  )
}

export function SettingsScreen({ settings: s }: { settings: Settings }) {
  const [error, setError] = useState('')

  const restore = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      const b = readBackup(await file.text())
      const now = (await allWords()).length
      const yes = await ask(
        'Восстановить из копии?',
        <>
          <p>
            Копия от {new Date(b.createdAt).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })}: {wordsCount(b.words.length)},{' '}
            {plural(b.decks.length, 'колода', 'колоды', 'колод')}, {plural(b.folders.length, 'папка', 'папки', 'папок')},{' '}
            {plural(b.pictures.length, 'картинка', 'картинки', 'картинок')}.
          </p>
          <p>Сейчас в приложении {wordsCount(now)}. Всё это заменится содержимым копии{readAccount() && ', и на других ваших телефонах тоже'}.</p>
        </>,
        [{ label: 'Заменить копией', value: true, kind: 'danger' }],
      )
      if (!yes) return
      await restoreBackup(b)
      toast('Слова восстановлены')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать копию.')
    }
  }

  return (
    <Screen title="Настройки" backTo="">
      <section className="block">
        <h2>Учёба</h2>
        <div className="sheet fields">
          <PerDay value={s.newPerDay} onChange={(n) => void setNewPerDay(n)} />
          <div className="field">
            <span>Слова из папки</span>
            <Segments
              label="Порядок слов в папке"
              value={s.folderOrder}
              options={[{ value: 'row', label: 'Подряд' }, { value: 'mix', label: 'Вперемешку' }]}
              onChange={(v) => void saveSetting('folderOrder', v)}
            />
          </div>
        </div>
      </section>
      <section className="block">
        <h2>Карточка</h2>
        <div className="sheet field">
          <span>Направление</span>
          <Segments
            label="Направление карточки"
            value={s.direction}
            options={[{ value: 'ar-ru', label: 'С арабского на русский' }, { value: 'ru-ar', label: 'С русского на арабский' }]}
            onChange={(v) => void saveSetting('direction', v)}
          />
        </div>
      </section>
      <RemindersBlock settings={s} />
      <section className="block">
        <h2>Вид</h2>
        <div className="sheet fields">
          <div className="field">
            <span>Тема</span>
            <Segments
              label="Тема"
              value={s.theme}
              options={[{ value: 'auto', label: 'Как в телефоне' }, { value: 'light', label: 'Светлая' }, { value: 'dark', label: 'Тёмная' }]}
              onChange={(v) => void saveSetting('theme', v)}
            />
          </div>
          <div className="field">
            <span>Размер арабского текста</span>
            <Segments
              label="Размер арабского текста"
              value={s.arabicSize}
              options={[{ value: 'normal', label: 'Обычный' }, { value: 'large', label: 'Крупный' }, { value: 'huge', label: 'Очень крупный' }]}
              onChange={(v) => void saveSetting('arabicSize', v)}
            />
            <p style={{ textAlign: 'center', marginTop: 6 }}>
              <Ar className="ar-text">هٰذَا كِتَابٌ جَدِيدٌ</Ar>
            </p>
          </div>
        </div>
      </section>
      <section className="block">
        <h2>Мои слова</h2>
        <div className="sheet">
          <p>
            {readAccount()
              ? 'Слова лежат на этом телефоне и в вашем аккаунте на сервере. Запасных копий у бесплатного сервера нет, поэтому раз в месяц сохраняйте свою.'
              : 'Слова пока хранятся только на этом телефоне. Если удалить значок приложения, они пропадут, поэтому сохраняйте копию.'}
          </p>
          <p className="muted small" style={{ marginTop: 6 }}>
            {s.lastBackupAt ? `Последняя копия: ${new Date(s.lastBackupAt).toLocaleDateString('ru', { day: 'numeric', month: 'long' })}` : 'Копии ещё не было.'}
          </p>
          <div className="stack" style={{ marginTop: 14 }}>
            <button className="btn main wide" onClick={() => void saveBackup()}>
              Сохранить копию
            </button>
            <button className="btn wide" onClick={() => void saveExcel()}>
              Скачать всё в Excel
            </button>
            <label className="btn wide">
              Восстановить из копии
              <input
                type="file"
                accept=".json,application/json"
                style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
                onChange={(e) => {
                  void restore(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          </div>
          {error && <p className="error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
        </div>
      </section>
      <AccountBlock />
      <section className="block">
        <ul className="list">
          <li>
            <Link to="pomosch" className="item plain">
              <span className="t">Помощь</span>
              <Icon name="go" className="go" />
            </Link>
          </li>
        </ul>
      </section>
    </Screen>
  )
}
