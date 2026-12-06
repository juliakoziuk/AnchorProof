import type { Locator, Page } from "@playwright/test"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/**
 * Helpers shared by the narrated demos: a subtitle + voice line that lasts as long as its audio,
 * title cards, a visible cursor, and the texts/timeline bookkeeping that tts.py and mux.py use.
 * `name` is "" for the first demo and e.g. "mydocs" for the others (file suffix).
 */
export function createKit(name: string) {
  const DIR = path.join(process.cwd(), "e2e", "demo-voice")
  const DRY = !!process.env.DEMO_DRY
  const sha = (t: string) => createHash("sha1").update(t).digest("hex").slice(0, 16)
  const DUR: Record<string, number> = fs.existsSync(path.join(DIR, "durations.json"))
    ? JSON.parse(fs.readFileSync(path.join(DIR, "durations.json"), "utf8"))
    : {}
  const texts: string[] = []
  const timeline: { id: string; startMs: number }[] = []
  let T0 = Date.now()
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const wait = (page: Page, ms: number) => page.waitForTimeout(DRY ? Math.min(ms, 60) : ms)

  async function say(page: Page, text: string, act?: () => Promise<unknown>) {
    const id = sha(text)
    if (!texts.includes(text)) texts.push(text)
    const start = Date.now()
    await page.evaluate((t) => (window as any).__say?.(t), text)
    timeline.push({ id, startMs: start - T0 })
    if (act) await act()
    const need = (DUR[id] ?? text.length * 75) + 500
    const left = need - (Date.now() - start)
    if (!DRY && left > 0) await sleep(left)
  }

  async function card(page: Page, title: string, text: string, voice: string) {
    const id = sha(voice)
    if (!texts.includes(voice)) texts.push(voice)
    const start = Date.now()
    await page.evaluate(([a, b]) => { (window as any).__say?.(null); (window as any).__card?.(a, b) }, [title, text])
    timeline.push({ id, startMs: start - T0 })
    if (!DRY) await sleep(Math.max(2400, (DUR[id] ?? voice.length * 75) + 700))
    await page.evaluate(() => (window as any).__card?.(null))
    await wait(page, 350)
  }

  async function go(page: Page, loc: Locator) {
    await loc.scrollIntoViewIfNeeded()
    await wait(page, 250)
    const b = await loc.boundingBox()
    if (!b) return
    await page.mouse.move(b.x + Math.min(b.width / 2, 120), b.y + b.height / 2, { steps: DRY ? 2 : 22 })
    await wait(page, 350)
  }
  async function tap(page: Page, loc: Locator) {
    await go(page, loc)
    await loc.click()
  }
  async function type(page: Page, loc: Locator, text: string) {
    await tap(page, loc)
    await loc.pressSequentially(text, { delay: DRY ? 0 : 38 })
  }

  return {
    DIR, DRY, say, card, go, tap, type, wait, sha,
    start: () => { T0 = Date.now() },
    finish(video: string | null) {
      fs.mkdirSync(path.join(DIR, "out"), { recursive: true })
      if (DRY) fs.writeFileSync(path.join(DIR, `texts${name}.json`), JSON.stringify(texts.map((t) => ({ id: sha(t), text: t })), null, 1))
      else fs.writeFileSync(path.join(DIR, `timeline${name}.json`), JSON.stringify({ video, items: timeline }, null, 1))
    },
  }
}
