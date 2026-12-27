/** Коды приглашения и колод: 12 знаков, без похожих друг на друга 0/O и 1/I. Этот файл общий для сервера и приложения. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const LENGTH = 12

export const randomText = (length = LENGTH): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => ALPHABET[b & 31]).join('')

/** Русские буквы, которые легко набрать вместо таких же латинских. */
const TWINS: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', Р: 'P', Т: 'T', Х: 'X', У: 'Y' }

/** Принимает код с пробелами и чёрточками, маленькими буквами или ссылку целиком. null: это не код. */
export function cleanCode(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 500) return null
  const tail = text.match(/#\/kod\/([^\s/?#]+)/)?.[1] ?? text
  const code = tail.toUpperCase().replace(/[АВСЕНКМРТХУ]/g, (c) => TWINS[c]!).replace(/[\s\-–—]/g, '')
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null
}

/** ABCD-EFGH-2345: так легче прочитать и продиктовать. */
export const showCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-')
