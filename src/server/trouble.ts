/** Ошибка с текстом, который можно показать человеку. */
export class Trouble extends Error {}
export const NO_NET = 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'
export const textOf = (e: unknown): string => {
  if (e instanceof Trouble) return e.message
  console.error(e)
  return 'Что-то пошло не так. Попробуйте ещё раз.'
}
