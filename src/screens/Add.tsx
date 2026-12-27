import { Icon } from '../components/Icon.tsx'
import { Link, Screen } from '../components/ui.tsx'

export const AddScreen = () => (
  <Screen title="Добавить">
    <ul className="list">
      <li>
        <Link to="slovo/novoe" className="item">
          <Icon name="edit" />
          <span>
            <span className="t">Добавить слово</span>
            <br />
            <span className="muted small">По одному, с панелью харакатов</span>
          </span>
          <Icon name="go" className="go" />
        </Link>
      </li>
      <li>
        <Link to="excel" className="item">
          <Icon name="table" />
          <span>
            <span className="t">Загрузить из Excel</span>
            <br />
            <span className="muted small">Сразу много слов из файла .xlsx</span>
          </span>
          <Icon name="go" className="go" />
        </Link>
      </li>
    </ul>
  </Screen>
)
