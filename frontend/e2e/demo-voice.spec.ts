import { expect, test, Page, Locator, request as pwRequest } from "@playwright/test"
import { createHash, randomBytes } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { OVERLAY } from "./demo-voice/overlay"

/**
 * Narrated demo of the improved method on the product itself (no registration / pricing parts).
 *
 * Pipeline (see demo-voice/README.md):
 *   1. DEMO_DRY=1  → fast run that only collects the narration texts (demo-voice/texts.json)
 *   2. python demo-voice/tts.py → one mp3 per text + durations.json
 *   3. normal run  → video with subtitles; each say() lasts as long as its audio; timeline.json
 *   4. python demo-voice/mux.py → mixes the audio into the video
 */

const API = "http://localhost:3000"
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

/** Subtitle + voice: lasts as long as the audio. `act` runs while the sentence is being spoken. */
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
  const need = Math.max(2400, (DUR[id] ?? voice.length * 75) + 700)
  if (!DRY) await sleep(need)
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
async function scrollTo(page: Page, selector: string, pause = 1400) {
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ behavior: "smooth", block: "start" }), selector)
  await wait(page, pause)
}
async function scrollTop(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }))
  await wait(page, 900)
}

const alertWith = (page: Page, text: string | RegExp) => page.getByRole("alert").filter({ hasText: text }).first()
const pg = (page: Page) => page.locator("#playground")
const verdict = async (page: Page) => (await pg(page).getByRole("alert").first().innerText()).split("\n")[0].trim()

test("AnchorProof: демо методу з озвучкою", async ({ browser }) => {
  // ---- hidden preparation: an account, a document and its receipt (not part of the video)
  const contract = "Договір №17, редакція 3. Постачальник зобов'язується поставити товар у строк до 30 днів."
  const api = await pwRequest.newContext()
  const pass = randomBytes(9).toString("base64url")
  const reg = await api.post(`${API}/auth/register`, {
    data: { fullname: "Олена Коваленко", email: `demo-${Date.now()}@anchorproof.test`, password: pass, confirmPassword: pass },
  })
  expect(reg.status()).toBe(201)
  const sub = await api.post(`${API}/account/anchors`, { data: { sha256: createHash("sha256").update(contract).digest("hex"), label: "договір-17.pdf" } })
  expect(sub.status()).toBe(201)
  await api.post(`${API}/account/anchors/close-epoch`)
  const items = await (await api.get(`${API}/account/anchors`)).json()
  const doc = items.find((i: any) => i.label === "договір-17.pdf")
  expect(doc?.receipt).toBeTruthy()
  const receiptJson = JSON.stringify(doc.receipt, null, 2)
  await api.dispose()

  // ---- the recorded session
  const context = await browser.newContext({
    baseURL: "http://localhost:5173",
    locale: "uk-UA",
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: path.join(DIR, "out", "video"), size: { width: 1280, height: 720 } },
  })
  await context.addInitScript(() => { if (!localStorage.getItem("ap-lang")) localStorage.setItem("ap-lang", "uk") })
  await context.addInitScript(OVERLAY)
  T0 = Date.now()
  const page = await context.newPage()

  // ============================================================ Вступ
  await page.goto("/product")
  await expect(page.getByRole("heading", { name: /Доведіть, що документ не підмінили/ })).toBeVisible()
  await card(page, "AnchorProof", "Як працює вдосконалений метод\nпідтвердження документів і пошук із доведеною повнотою",
    "Вітаю! Це демонстрація сервісу Анкор Пруф. Він доводить два факти: що документ не змінювали, і що пошук не приховав жодного результату. Покажу, як це працює на самому продукті, і чим наш метод кращий за звичайні.")

  await say(page, "Проблема проста: коли ви довіряєте серверу, ви не можете перевірити, чи він сказав усе.")
  await scrollTo(page, "#problems")
  await say(page, "Сервер міг тихо змінити документ, або прибрати найкращий результат пошуку, і ви б цього не побачили.")
  await scrollTo(page, "#services")
  await say(page, "Тому в сервісу два напрямки: печатка часу для документів і пошук із підтвердженою повнотою. Почнемо з першого.")

  // ============================================================ Частина 1. Документ
  await card(page, "Частина 1", "Перевірка документа\nБез входу, без участі сервера",
    "Частина перша. Перевірка документа.")
  await say(page, "Документ уже зафіксовано в реєстрі, а власник отримав квитанцію. Тепер перевіряємо його як сторонній користувач, без акаунта.", async () => {
    await tap(page, page.getByRole("link", { name: "Перевірити", exact: true }))
    await expect(page.getByRole("heading", { name: "Перевірити документ" })).toBeVisible()
  })
  await say(page, "Крок перший: беремо оригінал договору. Файл нікуди не завантажується, браузер сам рахує його цифровий відбиток.", async () => {
    await go(page, page.locator("input[type=file]").first().locator(".."))
    await page.locator("input[type=file]").first().setInputFiles({ name: "договір-17.pdf", mimeType: "application/pdf", buffer: Buffer.from(contract) })
  })
  await say(page, "Крок другий: вставляємо квитанцію, яку видав сервіс під час фіксації.", async () => {
    await go(page, page.locator("textarea").first())
    await page.locator("textarea").first().fill(receiptJson)
  })
  await say(page, "Перевіряємо.", async () => {
    await tap(page, page.getByRole("button", { name: "Перевірити", exact: true }))
    await wait(page, 2200)
  })
  await say(page, "Файл збігається із зафіксованим, а запис у публічному реєстрі підтверджує дату. Документ не змінювали.")
  await say(page, "Тепер підміняємо договір: у тексті змінено лише одне число, тридцять днів на шістдесят.", async () => {
    await tap(page, page.getByRole("button", { name: "Прибрати" }))
    await go(page, page.locator("input[type=file]").first().locator(".."))
    await page.locator("input[type=file]").first().setInputFiles({ name: "договір-17.pdf", mimeType: "application/pdf", buffer: Buffer.from(contract.replace("30 днів", "60 днів")) })
  })
  await say(page, "Перевірка одразу це показує: відбиток не збігається із зафіксованим. Навіть зміна одного символу не лишається непоміченою.", async () => {
    await tap(page, page.getByRole("button", { name: "Перевірити", exact: true }))
    await wait(page, 2200)
  })

  // ============================================================ Частина 2. Метод
  await card(page, "Частина 2", "Пошук із підтвердженою повнотою\nУдосконалений метод: кільцевий доказ",
    "Частина друга, головна. Пошук із підтвердженою повнотою.")
  await say(page, "Звичайна перевірка доводить лише, що знайдені документи справжні. Але вона не доводить, що сервер не приховав кращі. Наш метод доводить і це.", async () => {
    await tap(page, page.getByRole("link", { name: "Для розробників" }))
    await expect(page.getByRole("heading", { name: "Як це працює всередині" })).toBeVisible()
    await scrollTo(page, "#playground")
  })
  await say(page, "Це наочна модель на живому коді. Кожна точка це документ, розбиті вони на шість груп. Клацаємо по полю, щоб задати запит.", async () => {
    await tap(page, page.locator("canvas.ap-canvas"))
    await page.locator("canvas.ap-canvas").click({ position: { x: 250, y: 230 } })
    await expect(alertWith(page, "Прийнято")).toBeVisible()
  })
  await say(page, "Метод, який ми пропонуємо, це кільцевий доказ. Усередині кожної групи документи впорядковані за відстанню до центру.")
  await say(page, "Сервер розкриває лише ту частину групи, яка може містити відповідь. А сусідні межі доводять, що за її межами нічого не пропущено.")
  await say(page, "Сервер чесний, усі перевірки пройдено, відповідь прийнято.")

  // ---- atack matrix: only inclusion proofs vs the ring
  await say(page, "Тепер подивимось на атаки. Спершу звичайна схема, у якій є лише докази включення.", async () => {
    await tap(page, pg(page).getByText("Лише включення", { exact: true }))
  })
  const attacks: [string, string][] = [
    ["Приховати найкращий", "hide"],
    ["Підмінити кластери", "centroid"],
    ["Підробити вектор", "tamper"],
    ["Відкат на v1", "rollback"],
  ]
  const res: Record<string, string> = {}
  if (DRY) {
    for (const [label, key] of attacks) {
      await tap(page, pg(page).getByText(label, { exact: true }))
      await wait(page, 700)
      res[`V0/${key}`] = await verdict(page)
    }
    console.log("V0 results:", JSON.stringify(res))
  }
  await tap(page, pg(page).getByText("Приховати найкращий", { exact: true }))
  await expect(alertWith(page, "Атаку не виявлено")).toBeVisible()
  await say(page, "Сервер приховав найкращий документ, але показав решту справжніх. Звичайна перевірка нічого не помічає: атаку не виявлено.")
  await say(page, "З чотирьох атак така схема ловить лише підробку вектора. Приховування, підміну груп і відкат версії вона пропускає.", async () => {
    for (const label of ["Підмінити кластери", "Відкат на v1", "Підробити вектор"]) {
      await tap(page, pg(page).getByText(label, { exact: true }))
      await wait(page, 1200)
    }
  })

  await say(page, "Перемикаємо на кільцевий доказ і повторюємо ті самі атаки.", async () => {
    await tap(page, pg(page).getByText("B · кільце", { exact: true }))
  })
  for (const [label, key] of attacks) {
    await tap(page, pg(page).getByText(label, { exact: true }))
    await expect(alertWith(page, "Відхилено")).toBeVisible()
    res[`B/${key}`] = "Відхилено"
    if (key === "hide") {
      await say(page, "Приховування: діапазон документів у групі не збігається із записаним коренем. Відповідь відхилено.")
    } else if (key === "centroid") {
      await say(page, "Підміна груп: клієнт сам обчислив, які групи треба було переглянути, і побачив розбіжність.")
    } else if (key === "tamper") {
      await say(page, "Підробка вектора: хеш документа не збігається з коренем дерева.")
    } else {
      await say(page, "Відкат версії: сервер відповів зі старої бази, а в реєстрі вже є новіша. Відхилено.")
    }
  }
  console.log("B results:", JSON.stringify(res))

  // ---- cost: ring vs full disclosure
  await say(page, "Є ще повне розкриття: сервер просто віддає все. Це теж ловить атаки, але доказ виходить значно більшим.", async () => {
    await tap(page, pg(page).getByText("Чесний", { exact: true }))
    await tap(page, pg(page).getByText("A · повне розкриття", { exact: true }))
    await wait(page, 1500)
  })
  await say(page, "Кільцевий доказ розкриває лише потрібне, тому він у цьому прикладі приблизно вдвічі менший за повне розкриття.", async () => {
    await tap(page, pg(page).getByText("B · кільце", { exact: true }))
    await wait(page, 1500)
  })

  await scrollTo(page, "#methods")
  await say(page, "На вісімдесяти запитах ми порівняли всі чотири методи: розмір доказу і частку виявлених атак. Кільце виявляє всі атаки, а доказ лишається компактним.", async () => {
    await wait(page, 1500)
  })

  // ---- real service
  await scrollTop(page)
  await say(page, "Тепер те саме без моделі: справжній пошуковий сервіс.", async () => {
    await tap(page, page.getByRole("link", { name: "Демо пошуку" }).first())
    await expect(page.getByRole("button", { name: "Виконати запит і перевірити" })).toBeVisible()
  })
  await say(page, "Запит розуміє сам браузер. Сервер повертає результати разом із доказом повноти, а браузер перевіряє його, не довіряючи серверу.", async () => {
    await tap(page, page.getByRole("button", { name: "Виконати запит і перевірити" }))
    await expect(alertWith(page, "Відповідь підтверджено")).toBeVisible()
  })
  await say(page, "Чесна відповідь: усі перевірки пройдено, версія бази збігається із записом у реєстрі, нічого не приховано.")
  const real: [string, string][] = [
    ["Сервер приховав найкращий результат", "Сервер приховав найкращий результат. Клієнт відхиляє відповідь: діапазон не збігається із зафіксованим."],
    ["Сервер переглянув не ті розділи", "Сервер шукав не там, де треба. Набір розділів не збігається з тим, який обчислив клієнт."],
    ["Сервер змінив дані результату", "Сервер змінив дані одного з результатів. Відбиток не збігається з коренем бази."],
    ["Сервер показав застарілу версію бази", "Сервер показав застарілу базу. Версія не збігається з останньою в реєстрі."],
  ]
  for (const [label, text] of real) {
    await say(page, text, async () => {
      await tap(page, page.getByText(label, { exact: true }))
      await tap(page, page.getByRole("button", { name: "Виконати запит і перевірити" }))
      await expect(alertWith(page, "Відповідь відхилено")).toBeVisible()
    })
    await wait(page, 600)
  }
  await tap(page, page.getByText("Звичайна робота", { exact: true }))

  // ---- anchoring cost
  await tap(page, page.getByRole("link", { name: "Для розробників" }))
  await scrollTo(page, "#anchor", 1600)
  await say(page, "Щоб реєстр не коштував забагато, корені записуються не по одному, а пакетами. Замість тисячі транзакцій потрібно двадцять чотири, тобто на дев'яносто сім відсотків менше.")

  // ============================================================ Висновок
  await card(page, "Висновок",
    "Документ існував у цьому вигляді, і його не змінювали: доводить квитанція.\nПошук нічого не приховав: доводить кільцевий доказ.\nПеревірити може будь-хто, без довіри до сервера.",
    "Підсумок. На тестовому корпусі новин Рейтерс метод виявив усі тисяча п'ятсот дев'яносто дев'ять змодельованих атак, і жодної хибної відмови на чотирьохстах чесних відповідях. Прості докази включення ловлять лише чверть атак. Перевірити відповідь може будь-хто, не довіряючи серверу. Дякую за увагу!")

  const video = page.video()
  await context.close()
  fs.mkdirSync(path.join(DIR, "out"), { recursive: true })
  if (DRY) {
    fs.writeFileSync(path.join(DIR, "texts.json"), JSON.stringify(texts.map((t) => ({ id: sha(t), text: t })), null, 1))
  } else {
    fs.writeFileSync(path.join(DIR, "timeline.json"), JSON.stringify({ video: await video!.path(), items: timeline }, null, 1))
  }
})
