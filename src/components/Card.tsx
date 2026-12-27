import type { Word } from '../db/schema.ts'
import type { Direction } from '../db/settings.ts'
import { usePicture } from '../hooks.ts'
import { bareKey } from '../rules/arabic.ts'
import { Icon } from './Icon.tsx'
import { Ar, Example, Ru } from './ui.tsx'

export const sizeClass = (ar: string) => (bareKey(ar).length > 11 ? 'big long' : 'big')

const FORMS = [
  ['мн. число', 'plural'],
  ['наст. время', 'present'],
  ['масдар', 'masdar'],
] as const

/** Слово целиком: картинка, перевод, формы и пример с переводом. */
export function WordFull({ word }: { word: Word }) {
  const picture = usePicture(word.hasImage ? word.id : null)
  const forms = FORMS.filter(([, key]) => word[key])
  return (
    <>
      {picture && <img className="photo" src={picture} alt="" />}
      <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
        {word.ar}
      </p>
      <p className="meaning"><Ru>{word.ru}</Ru></p>
      {forms.length > 0 && (
        <dl className="forms">
          {forms.map(([name, key]) => (
            <div key={key}>
              <dt>{name}</dt>
              <dd>
                <Ar className="ar-word">{word[key]}</Ar>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {word.example && (
        <div className="sample">
          <Example word={word} mode="mark" />
          {word.exampleRu && <p className="muted"><Ru>{word.exampleRu}</Ru></p>}
        </div>
      )}
    </>
  )
}

export function Card(p: { word: Word; direction: Direction; open: boolean; hint: boolean; onOpen?: () => void; onHint?: () => void }) {
  const { word } = p
  const arabicFirst = p.direction === 'ar-ru'
  // Из русского в арабский подсказка закрывает само слово. Если место не отмечено, она выдала бы ответ
  const canHint = word.example !== '' && (arabicFirst || word.place !== null)
  const arabic = (
    <p lang="ar" dir="rtl" className={`ar ${sizeClass(word.ar)}`}>
      {word.ar}
    </p>
  )
  return (
    <div className={`flip ${p.open ? 'open' : ''}`}>
      <div className="face front" aria-hidden={p.open} onClick={p.open ? undefined : p.onOpen}>
        <div className="mid">
          {arabicFirst ? arabic : <p className="meaning"><Ru>{word.ru}</Ru></p>}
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
          <WordFull word={word} />
        </div>
      </div>
    </div>
  )
}
