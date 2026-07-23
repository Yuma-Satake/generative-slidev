import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { type ReadySlide, readySlideSchema } from '../templates/catalog'

const CACHE_DIR = path.join(process.cwd(), '.cache')
const CACHE_FILE = path.join(CACHE_DIR, 'last-deck.json')

const cachedDeckSchema = z.object({
  title: z.string().min(1),
  slides: z.array(readySlideSchema).min(1),
  savedAt: z.string().min(1),
})

export type CachedDeck = z.infer<typeof cachedDeckSchema>

/**
 * 直近成功したデッキを保存する
 */
export const saveDeckCache = async (
  title: string,
  slides: ReadySlide[],
): Promise<void> => {
  await mkdir(CACHE_DIR, { recursive: true })
  const payload = cachedDeckSchema.parse({
    title,
    slides,
    savedAt: new Date().toISOString(),
  })
  await writeFile(CACHE_FILE, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

/**
 * 直近成功したデッキを読む
 */
export const loadDeckCache = async (): Promise<CachedDeck | null> => {
  try {
    const raw = await readFile(CACHE_FILE, 'utf8')
    return cachedDeckSchema.parse(JSON.parse(raw))
  } catch {
    return null
  }
}
