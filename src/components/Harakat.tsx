import { applyHarakah, HARAKAT, type Harakah } from '../rules/arabic.ts'

const BUTTONS: { name: Harakah; title: string }[] = [
  { name: 'fatha', title: 'Фатха' },
  { name: 'kasra', title: 'Касра' },
  { name: 'damma', title: 'Дамма' },
  { name: 'sukun', title: 'Сукун' },
  { name: 'shadda', title: 'Шадда' },
  { name: 'fathatan', title: 'Танвин фатха' },
  { name: 'kasratan', title: 'Танвин касра' },
  { name: 'dammatan', title: 'Танвин дамма' },
]

function press(name: Harakah) {
  const el = document.activeElement
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return
  const { text, caret } = applyHarakah(el.value, el.selectionEnd ?? el.value.length, name)
  if (text !== el.value) {
    // Так значение видит и сам браузер, и React
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  el.setSelectionRange(caret, caret)
}

/** Стоит над клавиатурой, пока курсор в арабском поле. Клавиатуру не закрывает. */
export const HarakatBar = () => (
  <div className="harakat" dir="ltr" role="toolbar" aria-label="Харакаты" onMouseDown={(e) => e.preventDefault()}>
    {BUTTONS.map((b) => (
      <button key={b.name} type="button" tabIndex={-1} aria-label={b.title} onClick={() => press(b.name)}>
        <span lang="ar">د{HARAKAT[b.name]}</span>
      </button>
    ))}
  </div>
)
