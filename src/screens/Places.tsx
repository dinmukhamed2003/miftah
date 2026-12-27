import { useEffect, useState } from 'react'
import { Ar, PlacePicker, Ru, Screen } from '../components/ui.tsx'
import type { Word } from '../db/schema.ts'
import { allWords, setPlace } from '../db/store.ts'
import { returnTo } from '../router.ts'

/** Примеры, где приложение не нашло слово само: показываем по одному. */
export function PlacesScreen() {
  const [list, setList] = useState<Word[] | null>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    void allWords().then((all) => setList(all.filter((w) => w.example && w.place === null)))
  }, [])
  const title = 'Отметить слово'
  if (!list) return <Screen title={title} backTo="kolody">{null}</Screen>
  const word = list[at]
  if (!word) {
    return (
      <Screen title={title} backTo="kolody" foot={<button className="btn main" onClick={() => returnTo('kolody')}>Готово</button>}>
        <p className="empty">{list.length > 0 ? 'Больше примеров нет.' : 'Во всех примерах слово отмечено.'}</p>
      </Screen>
    )
  }
  const pick = async (place: number | null) => {
    if (place === null) return
    await setPlace(word.id, place)
    setAt(at + 1)
  }
  return (
    <Screen
      title={title}
      backTo="kolody"
      foot={
        <button className="btn" onClick={() => setAt(at + 1)}>
          Пропустить, отмечу позже
        </button>
      }
    >
      <p className="muted small">
        {at + 1} из {list.length}
      </p>
      <p style={{ margin: '10px 0 2px' }}>
        <Ar className="big">{word.ar}</Ar>
      </p>
      <p style={{ marginBottom: 22, fontSize: '1.125rem' }}><Ru>{word.ru}</Ru></p>
      <p className="label" style={{ marginBottom: 10 }}>
        Нажмите на это слово в примере
      </p>
      <PlacePicker example={word.example} place={null} onPick={(i) => void pick(i)} />
      {word.exampleRu && <p className="muted" style={{ marginTop: 16 }}><Ru>{word.exampleRu}</Ru></p>}
    </Screen>
  )
}
