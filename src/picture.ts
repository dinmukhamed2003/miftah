import type { NewPicture } from './db/store.ts'

const MAX_SIDE = 800
const MAX_BYTES = 100 * 1024

/** Уменьшает снимок до 800 точек и сжимает примерно до 100 КБ. */
export async function shrinkPicture(file: File): Promise<NewPicture> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    let blob: Blob | null = null
    for (const quality of [0.85, 0.75, 0.65, 0.55, 0.45, 0.35]) {
      blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_BYTES) break
    }
    if (!blob) throw new Error('Не удалось сжать картинку')
    return { data: await blob.arrayBuffer(), mime: 'image/jpeg' }
  } finally {
    URL.revokeObjectURL(url)
  }
}
