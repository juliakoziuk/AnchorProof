import { expect, test } from "@playwright/test"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { OVERLAY } from "./demo-voice/overlay"
import { createKit } from "./demo-voice/kit"

/**
 * Narrated demo of ONE feature: search in the user's own documents with the completeness proof.
 *   DEMO_DRY=1 DEMO_NAME=mydocs npx playwright test -c playwright.voice.config.ts demo-voice-mydocs   (texts)
 *   DEMO_NAME=mydocs python e2e/demo-voice/tts.py                                                    (voice)
 *   DEMO_NAME=mydocs npx playwright test -c playwright.voice.config.ts demo-voice-mydocs             (record)
 *   DEMO_NAME=mydocs python e2e/demo-voice/mux.py                                                    (mix)
 */
const API = "http://localhost:3000"
const kit = createKit("mydocs")
const { say, card, tap, type, go, wait, DRY } = kit

const CONTRACT = `Договір поставки №17

1. Постачальник зобов'язується поставити товар у строк до 30 днів після оплати.

2. Покупець зобов'язується оплатити товар протягом 10 банківських днів з дня виставлення рахунку.

3. За прострочення поставки постачальник сплачує пеню у розмірі 0,1 відсотка вартості товару за кожен день.

4. Усі спори вирішуються в господарському суді за місцезнаходженням відповідача.`

const LEASE = `Договір оренди приміщення

Орендодавець передає орендареві в тимчасове користування офісне приміщення площею 45 квадратних метрів.

Орендна плата становить 18 000 гривень на місяць і вноситься до п'ятого числа поточного місяця.

Орендар зобов'язаний утримувати приміщення в належному технічному і санітарному стані.`

const NOTE = `Службова записка про відпустку

Прошу надати мені щорічну відпустку з першого липня на чотирнадцять календарних днів.

На цей час мене замінить колега з відділу закупівель.`

test("AnchorProof: пошук у власних документах з озвучкою", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://localhost:5173",
    locale: "uk-UA",
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: path.join(kit.DIR, "out", "video-mydocs"), size: { width: 1280, height: 720 } },
  })

  // ---- hidden preparation: a test account, signed in (the cookie jar is shared with the page)
  const pass = randomBytes(9).toString("base64url")
  const reg = await context.request.post(`${API}/auth/register`, {
    data: { fullname: "Олена Коваленко", email: `demo-${Date.now()}@anchorproof.test`, password: pass, confirmPassword: pass },
  })
  expect(reg.status()).toBe(201)
  const { user } = await reg.json()
  await context.addInitScript((u) => {
    localStorage.setItem("ap-lang", "uk")
    if (!localStorage.getItem("user-store")) {
      localStorage.setItem("user-store", JSON.stringify({ state: { id: u.id, fullname: u.fullname, email: u.email, avatarUrl: null }, version: 0 }))
    }
  }, user)
  await context.addInitScript(OVERLAY)

  kit.start()
  const page = await context.newPage()
  const run = page.getByRole("button", { name: "Виконати запит і перевірити" })
  const verdictAlert = (text: string) => page.getByRole("alert").filter({ hasText: text }).first()
  const queryBox = page.getByPlaceholder("наприклад: строки поставки")
  const chip = (label: string) => page.getByText(label, { exact: true })
  const search = async (q: string, scenario: string, expected: "Відповідь підтверджено" | "Відповідь відхилено") => {
    await tap(page, chip(scenario))
    await queryBox.fill(q)
    await tap(page, run)
    await expect(verdictAlert(expected)).toBeVisible()
    await go(page, verdictAlert(expected))
  }

  await page.goto("/verifiable-search")
  await expect(page.getByRole("heading", { name: "Пошук із підтвердженою повнотою" })).toBeVisible()

  // ============================================================ Вступ
  await card(page, "Пошук у власних документах", "Нова можливість AnchorProof\nви додаєте свої документи, а кожна відповідь приходить із доказом",
    "Це демонстрація нової можливості: пошуку у ваших власних документах. Система не тільки знаходить потрібні місця, а й доводить, що сервер нічого не приховав. Покажу все від початку до кінця, на двох договорах.")

  // ============================================================ 1. Додаємо документи
  await say(page, "Відкриваємо сторінку «Демо пошуку». Зверху перемикач: демонстраційна база або ваші документи. Обираємо «Мої документи».", async () => {
    await tap(page, page.getByText("Мої документи", { exact: true }))
    await expect(page.getByText("Документів ще немає")).toBeVisible()
  })
  await say(page, "Спершу порожньо. Документи бачите лише ви. Їхній текст зберігається на сервері, щоб побудувати пошуковий індекс.")

  await say(page, "Додаємо перший документ: даємо назву й вставляємо текст договору поставки.", async () => {
    await type(page, page.getByPlaceholder("наприклад, Договір №17"), "Договір поставки №17")
    await go(page, page.getByLabel("Або вставте текст"))
    await page.getByLabel("Або вставте текст").fill(CONTRACT)
    await wait(page, 800)
    await tap(page, page.getByRole("button", { name: "Додати текст" }))
    await expect(page.getByText("Договір поставки №17 · 4 уривки")).toBeVisible()
  })
  await say(page, "Система розбила договір на короткі уривки, по одному на пункт. Саме серед уривків і шукатиме.")

  await say(page, "Другий документ додаємо файлом: договір оренди. Файл можна перетягнути в цю область.", async () => {
    await go(page, page.locator("input[type=file]").first().locator(".."))
    await page.locator("input[type=file]").first().setInputFiles({ name: "договір-оренди.txt", mimeType: "text/plain", buffer: Buffer.from(LEASE) })
    await expect(page.getByText(/договір-оренди\.txt · 4 уривки/)).toBeVisible()
  })
  await say(page, "Тепер у базі вісім уривків із двох документів. Зверніть увагу на версію бази: кожна зміна документів створює нову версію, і її запис потрапляє в реєстр.", async () => {
    await go(page, page.getByText(/Уривків в індексі/))
  })

  // ============================================================ 2. Пошук
  await say(page, "Шукаємо: строки поставки товару. Просимо три найкращі результати. Найкращі означає найближчі до запиту за словами.", async () => {
    await type(page, queryBox, "строки поставки товару")
    await tap(page, run)
    await expect(verdictAlert("Відповідь підтверджено")).toBeVisible()
    await go(page, verdictAlert("Відповідь підтверджено"))
  })
  await say(page, "Сервер відповів, але браузер не вірить на слово. Він сам перевірив вісім пунктів, і відповідь підтверджено.")
  await say(page, "Перший результат саме те, що ми шукали: пункт про строк поставки, тридцять днів. Поряд видно, з якого документа і який це уривок.", async () => {
    await go(page, page.getByText("Результати", { exact: true }))
    await wait(page, 1200)
  })

  await say(page, "Другий запит: орендна плата. Тепер знаходиться вже інший документ.", async () => {
    await queryBox.fill("")
    await type(page, queryBox, "орендна плата за місяць")
    await tap(page, run)
    await expect(verdictAlert("Відповідь підтверджено")).toBeVisible()
    await go(page, page.getByText("Результати", { exact: true }))
  })

  // ============================================================ 3. Атаки
  await say(page, "Тепер перевіримо, чи можна обманути. Повертаємось до запиту про строки поставки і вмикаємо сценарій: сервер приховав найкращий результат.", async () => {
    await search("строки поставки товару", "Сервер приховав найкращий результат", "Відповідь відхилено")
  })
  await say(page, "Сервер викинув пункт про тридцять днів, а решту уривків віддав. Вони справжні, тож проста перевірка нічого б не помітила. Наша бачить пропуск, відповідь відхилено, а результати не показуються.")

  await say(page, "Наступний сценарій: сервер переглянув не ті розділи бази. Клієнт сам знає, які розділи треба було переглянути, і відхиляє відповідь.", async () => {
    await search("строки поставки товару", "Сервер переглянув не ті розділи", "Відповідь відхилено")
  })
  await say(page, "Далі: сервер змінив текст одного результату. Відбиток змінених даних не збігається із записаним у реєстрі.", async () => {
    await search("строки поставки товару", "Сервер змінив дані результату", "Відповідь відхилено")
  })

  // ============================================================ 4. Версії
  await say(page, "Тепер про версії. Додаємо третій документ, службову записку.", async () => {
    await go(page, page.getByPlaceholder("наприклад, Договір №17"))
    await page.getByPlaceholder("наприклад, Договір №17").fill("")
    await type(page, page.getByPlaceholder("наприклад, Договір №17"), "Службова записка")
    await page.getByLabel("Або вставте текст").fill(NOTE)
    await tap(page, page.getByRole("button", { name: "Додати текст" }))
    await expect(page.getByText("Службова записка · 3 уривки")).toBeVisible()
    await go(page, page.getByText(/Уривків в індексі/))
  })
  await say(page, "Версія бази зросла. Тепер сервер може спробувати віддати відповідь за старою базою, де цього документа ще немає.", async () => {
    await search("строки поставки товару", "Сервер показав застарілу версію бази", "Відповідь відхилено")
  })
  await say(page, "Реєстр знає, що актуальна версія нова, тож стара відповідь відхиляється. Підсунути застарілі дані як свіжі не вийде.")

  // ============================================================ 5. Обмеження
  await say(page, "Одне обмеження. Поки що підтримуються лише текстові файли. Якщо додати PDF, система попросить спершу зберегти його як текст.", async () => {
    await go(page, page.locator("input[type=file]").first().locator(".."))
    await page.locator("input[type=file]").first().setInputFiles({ name: "скан.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") })
    const rejected = page.getByRole("alert").filter({ hasText: "скан.pdf" })
    await expect(rejected).toBeVisible()
    await go(page, rejected)
  })

  await card(page, "Підсумок", "Ви додаєте власні документи й шукаєте в них.\nКожна відповідь приходить із доказом: результати справжні, розділи потрібні, нічого не приховано.\nПеревіряє ваш браузер, а не сервер.",
    "Підсумок. Ви додаєте власні документи й шукаєте в них, а кожна відповідь приходить із доказом. Браузер сам перевіряє, що результати справжні, що сервер переглянув потрібні розділи і що нічого не приховано. Для чесності: у демонстраційній версії реєстр імітується, а пошук працює за збігом слів, а не за змістом. Дякую за увагу!")

  const video = page.video()
  await context.close()
  kit.finish(DRY ? null : await video!.path())
})
