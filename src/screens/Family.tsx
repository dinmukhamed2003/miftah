import { useEffect, useState } from 'react'
import { showCode } from '../../supabase/functions/_shared/code.ts'
import { ask, toast } from '../components/dialogs.tsx'
import { Icon } from '../components/Icon.tsx'
import { Screen } from '../components/ui.tsx'
import { copyText } from '../copy.ts'
import { call } from '../server/account.ts'
import { textOf } from '../server/trouble.ts'

interface FamilyData {
  code: string
  people: { id: string; name: string; owner: boolean }[]
}

/** Только для владельца. Права проверяет сервер: чужому он ничего не отдаст. */
export function FamilyScreen() {
  const [data, setData] = useState<FamilyData | null>(null)
  const [error, setError] = useState('')
  const load = () => {
    setError('')
    call<FamilyData>('account', { do: 'family' }).then(setData, (e) => setError(textOf(e)))
  }
  useEffect(load, [])

  const newCode = async () => {
    if (!(await ask('Сменить код?', 'Старый код перестанет работать. Те, кто уже зарегистрировался, ничего не заметят.', [{ label: 'Сменить', value: true, kind: 'main' }]))) return
    try {
      const { code } = await call<{ code: string }>('account', { do: 'newInvite' })
      setData((d) => d && { ...d, code })
      toast('Код сменён')
    } catch (e) {
      toast(textOf(e))
    }
  }
  const reset = async (id: string, name: string) => {
    const yes = await ask(`Сбросить пароль: ${name}?`, 'Старый пароль перестанет работать. Появится временный: передайте его лично. При входе человек придумает свой.', [
      { label: 'Сбросить пароль', value: true, kind: 'danger' },
    ])
    if (!yes) return
    try {
      const { password } = await call<{ password: string }>('account', { do: 'reset', id })
      const copy = await ask(
        `Временный пароль: ${name}`,
        <>
          <p className="code" data-testid="temporary">{password}</p>
          <p>Он показывается один раз. Если потеряете, сбросьте пароль снова.</p>
        </>,
        [{ label: 'Скопировать', value: true, kind: 'main' }],
        'Закрыть',
      )
      if (copy) copyText(password)
    } catch (e) {
      toast(textOf(e))
    }
  }

  return (
    <Screen title="Семья" backTo="nastroyki">
      {error && (
        <div className="empty">
          <p role="alert">{error}</p>
          <button className="btn" onClick={load}>Попробовать ещё раз</button>
        </div>
      )}
      {!data && !error && <p className="empty">Загружаем…</p>}
      {data && (
        <>
          <section className="block">
            <h2>Код приглашения</h2>
            <div className="sheet">
              <p className="code">{showCode(data.code)}</p>
              <p className="muted small" style={{ marginTop: 6 }}>С этим кодом можно создать аккаунт. Давайте его только своим.</p>
              <div className="row" style={{ marginTop: 14 }}>
                <button className="btn main" onClick={() => copyText(showCode(data.code), 'Код скопирован')}>
                  <Icon name="copy" /> Скопировать
                </button>
                <button className="btn" onClick={() => void newCode()}>
                  Сменить код
                </button>
              </div>
            </div>
          </section>
          <section className="block">
            <h2>Кто зарегистрирован</h2>
            <ul className="list">
              {data.people.map((p) => (
                <li key={p.id}>
                  <div className="item plain">
                    <span className="t">{p.name || 'Имя не указано'}</span>
                    {p.owner ? (
                      <span className="muted small">владелец</span>
                    ) : (
                      <button className="link" onClick={() => void reset(p.id, p.name)}>
                        Сбросить пароль
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <p className="muted small" style={{ marginTop: 10 }}>Чужие слова и прогресс не видны никому, даже владельцу.</p>
          </section>
        </>
      )}
    </Screen>
  )
}
