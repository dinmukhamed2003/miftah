import { Screen } from '../components/ui.tsx'

export const SoonScreen = ({ title, text }: { title: string; text: string }) => (
  <Screen title={title}>
    <p className="empty">{text}</p>
  </Screen>
)
