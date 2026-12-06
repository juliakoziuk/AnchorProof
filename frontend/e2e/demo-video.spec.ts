import { expect, test, Page, Locator } from "@playwright/test"
import { randomBytes } from "node:crypto"

/**
 * Full product demo for video: every feature of AnchorProof, with subtitles burned into the page
 * (so they appear in the recording), a visible cursor and title cards between parts.
 *
 *   npx playwright test -c playwright.video.config.ts
 */

const API = "http://localhost:3000"

// ---------------------------------------------------------------- overlay (subtitles, cursor, cards)

const OVERLAY = () => {
  const css = `
  #demo-sub{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483000;max-width:78vw;
    background:rgba(12,16,22,.88);color:#fff;font:600 21px/1.35 'Segoe UI',system-ui,sans-serif;text-align:center;
    padding:12px 24px;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.4);pointer-events:none;transition:opacity .25s;opacity:0}
  #demo-cursor{position:fixed;left:0;top:0;z-index:2147483600;pointer-events:none;width:26px;height:26px;
    transition:transform .38s cubic-bezier(.3,.7,.3,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
  .demo-ripple{position:fixed;z-index:2147483500;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;
    border:3px solid #f76707;animation:demo-rip .6s ease-out forwards}
  @keyframes demo-rip{to{transform:scale(4);opacity:0}}
  #demo-card{position:fixed;inset:0;z-index:2147483300;display:none;flex-direction:column;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#0f1722,#1d2b3c 60%,#3a2410);color:#fff;font-family:'Segoe UI',system-ui,sans-serif;text-align:center;padding:48px}
  #demo-card h1{font-size:54px;margin:0 0 18px;font-weight:700;letter-spacing:.01em}
  #demo-card p{font-size:24px;margin:0;max-width:900px;line-height:1.45;color:#d7dee8;white-space:pre-line}
  #demo-card .mark{width:38px;height:38px;border:5px solid #f76707;border-radius:7px;margin-bottom:26px}`
  const init = () => {
    if (document.getElementById("demo-sub")) return
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st)
    const sub = document.createElement("div"); sub.id = "demo-sub"; document.body.appendChild(sub)
    const cur = document.createElement("div"); cur.id = "demo-cursor"
    cur.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7 19 3-8 8-3z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>`
    document.body.appendChild(cur)
    const card = document.createElement("div"); card.id = "demo-card"; document.body.appendChild(card)
    const move = (x: number, y: number) => { cur.style.transform = `translate(${x}px,${y}px)` }
    const saved = sessionStorage.getItem("demo-xy")
    if (saved) { const [x, y] = JSON.parse(saved); move(x, y) } else move(640, 360)
    document.addEventListener("mousemove", (e) => { move(e.clientX, e.clientY); sessionStorage.setItem("demo-xy", JSON.stringify([e.clientX, e.clientY])) }, true)
    document.addEventListener("mousedown", (e) => {
      const r = document.createElement("div"); r.className = "demo-ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"
      document.body.appendChild(r); setTimeout(() => r.remove(), 700)
    }, true)
    const w = window as any
    w.__say = (t: string | null) => {
      if (t) sessionStorage.setItem("demo-sub", t); else sessionStorage.removeItem("demo-sub")
      sub.textContent = t || ""; sub.style.opacity = t ? "1" : "0"
    }
    w.__card = (title: string | null, text = "") => {
      if (!title) { card.style.display = "none"; return }
      card.innerHTML = `<div class="mark"></div><h1></h1><p></p>`
      card.querySelector("h1")!.textContent = title; card.querySelector("p")!.textContent = text
      card.style.display = "flex"
    }
    const last = sessionStorage.getItem("demo-sub"); if (last) w.__say(last)
  }
  if (document.body) init(); else document.addEventListener("DOMContentLoaded", init)
}

const wait = (page: Page, ms: number) => page.waitForTimeout(ms)

/** Shows a subtitle and keeps it on screen long enough to read. It stays until the next one replaces it. */
async function say(page: Page, text: string, minMs = 2600) {
  await page.evaluate((t) => (window as any).__say?.(t), text)
  await wait(page, Math.max(minMs, text.length * 58))
}

async function card(page: Page, title: string, text: string, ms = 3600) {
  await page.evaluate(([a, b]) => { (window as any).__say?.(null); (window as any).__card?.(a, b) }, [title, text])
  await wait(page, ms)
  await page.evaluate(() => (window as any).__card?.(null))
  await wait(page, 350)
}

/** Moves the visible cursor smoothly to the element. */
async function go(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded()
  await wait(page, 250)
  const b = await loc.boundingBox()
  if (!b) return
  await page.mouse.move(b.x + Math.min(b.width / 2, 120), b.y + b.height / 2, { steps: 22 })
  await wait(page, 350)
}
async function tap(page: Page, loc: Locator) {
  await go(page, loc)
  await loc.click()
}
async function typeInto(page: Page, loc: Locator, text: string) {
  await tap(page, loc)
  await loc.pressSequentially(text, { delay: 38 })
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

// ---------------------------------------------------------------- the demo

test("AnchorProof: повне демо з субтитрами", async ({ page }) => {
  const user = {
    fullname: "Олена Коваленко",
    email: `demo-${Date.now()}@anchorproof.test`,
    password: randomBytes(9).toString("base64url"),
  }
  const contract = "Договір №17, редакція 3. Постачальник зобов'язується поставити товар у строк до 30 днів."

  await page.addInitScript(() => { if (!localStorage.getItem("ap-lang")) localStorage.setItem("ap-lang", "uk") })
  await page.addInitScript(OVERLAY)

  // ============================================================ 1. Вступ і лендинг
  await page.goto("/product")
  await expect(page.getByRole("heading", { name: /Доведіть, що документ не підмінили/ })).toBeVisible()
  await card(page, "AnchorProof", "Повне демо продукту\nФіксація документів · перевірений пошук · кабінет · API · оплата", 4200)

  await say(page, "Головна сторінка написана простою мовою: що робить сервіс і для кого. Праворуч приклад квитанції.")
  await scrollTo(page, "#problems")
  await say(page, "Типові ситуації: сторони сперечаються про версію договору, аудитор питає про повноту пошуку, журнал виправили заднім числом.")
  await scrollTo(page, "#services")
  await say(page, "Два сервіси: печатка часу для документів (доступно зараз) і пошук із підтвердженою повнотою (під замовлення).")
  await scrollTo(page, "#how")
  await say(page, "Три кроки: з файлу на вашому комп'ютері рахується «відбиток», він іде в публічний реєстр, а ви отримуєте квитанцію.")
  await scrollTo(page, "#audience")
  await say(page, "Для кого: банки й фінтех, юристи, медицина, закупівлі й HR, автори та AI-компанії.")
  await scrollTo(page, "#pricing")
  await say(page, "Прозорі тарифи просто на головній: від безкоштовного до бізнес-рівня.")
  await scrollTo(page, "#faq")
  await tap(page, page.locator("#faq").getByRole("button").first())
  await say(page, "Відповіді на часті питання: чи побачить хтось документи, чи має квитанція юридичну силу, що буде, якщо компанія зникне.")
  await scrollTop(page)

  // ---- мова і тема
  await say(page, "Інтерфейс двомовний: перемикаємо на англійську…", 2200)
  await tap(page, page.getByText("EN", { exact: true }))
  await wait(page, 1800)
  await say(page, "…і назад на українську. Мова запам'ятовується.", 2200)
  await tap(page, page.getByText("УКР", { exact: true }))
  await wait(page, 900)
  await say(page, "Є темна тема.", 1800)
  await tap(page, page.getByRole("button", { name: "Увімкнути темну тему" }))
  await wait(page, 1800)
  await tap(page, page.getByRole("button", { name: "Увімкнути світлу тему" }))
  await wait(page, 800)

  // ============================================================ 2. Реєстрація
  await card(page, "Частина 1", "Реєстрація і кабінет користувача", 2600)
  await say(page, "Реєстрація займає хвилину: безкоштовний тариф без банківської картки.")
  await tap(page, page.getByRole("button", { name: "Спробувати безкоштовно" }).first())
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  if (!(await dialog.getByLabel("Повторіть пароль").isVisible().catch(() => false))) {
    await tap(page, dialog.getByText("Реєстрація", { exact: true }))
  }
  await typeInto(page, dialog.getByLabel("Ім'я та прізвище"), user.fullname)
  await typeInto(page, dialog.getByLabel("Електронна пошта"), user.email)
  await typeInto(page, dialog.getByLabel("Пароль", { exact: true }), user.password)
  await typeInto(page, dialog.getByLabel("Повторіть пароль"), user.password)
  await wait(page, 600)
  await tap(page, dialog.getByRole("button", { name: "Створити акаунт" }))
  await expect(dialog).toBeHidden()

  await tap(page, page.getByRole("link", { name: "Кабінет" }))
  await expect(page.getByRole("heading", { name: "Кабінет" })).toBeVisible()
  await say(page, "Кабінет, вкладка «Огляд»: поточний тариф Free, місячний ліміт анкорувань і його використання.")
  await scrollTop(page)

  // ============================================================ 3. Документи
  await tap(page, page.getByRole("tab", { name: "Документи" }))
  await say(page, "Вкладка «Документи». Перетягуємо файли: вони не залишають браузер, на сервер іде лише їхній цифровий відбиток.")
  await go(page, page.locator("input[type=file]").first().locator(".."))
  await page.locator("input[type=file]").first().setInputFiles([
    { name: "договір-17.pdf", mimeType: "application/pdf", buffer: Buffer.from(contract) },
    { name: "dataset-v2.csv", mimeType: "text/csv", buffer: Buffer.from("id,text\n1,hello\n2,world\n") },
  ])
  await expect(page.getByText("Фіксується").first()).toBeVisible()
  await say(page, "Обидва документи потрапили в поточний пакет зі статусом «Фіксується». Партія закривається автоматично щохвилини.")
  const closeNow = page.getByRole("button", { name: "Закрити зараз (тест)" })
  if (await closeNow.isVisible().catch(() => false)) await tap(page, closeNow).catch(() => undefined)
  await expect(page.getByText("Зафіксовано", { exact: true }).first()).toBeVisible()
  await say(page, "Партію закрито: сервер зафіксував її в реєстрі, а кожен документ отримав квитанцію.")
  await tap(page, page.getByRole("button", { name: "Перевірити" }).first())
  await expect(page.getByText(/Партію зафіксовано в реєстрі/).first()).toBeVisible()
  await say(page, "Кнопка «Перевірити»: браузер сам перевіряє доказ і звіряє його із записом у реєстрі, не довіряючи серверу.")
  await tap(page, page.getByRole("button", { name: "Квитанція" }).first())
  await expect(page.getByRole("dialog")).toBeVisible()
  await wait(page, 1200)
  await say(page, "Читабельна квитанція: її можна завантажити як .json або надрукувати чи зберегти у PDF.")
  await page.keyboard.press("Escape")
  await wait(page, 700)

  // квитанція для публічної перевірки
  const items = await (await page.request.get(`${API}/account/anchors`)).json()
  const doc = items.find((i: any) => i.label === "договір-17.pdf")
  const receiptJson = JSON.stringify(doc.receipt, null, 2)

  // ============================================================ 4. API-ключі
  await tap(page, page.getByRole("tab", { name: "API-ключі" }))
  await say(page, "Для автоматизації є Anchor API. Створюємо ключ для інтеграції.")
  await page.getByLabel("Назва ключа").fill("")
  await typeInto(page, page.getByLabel("Назва ключа"), "Сервер договорів")
  await tap(page, page.getByRole("button", { name: "Створити ключ" }))
  const secret = await page.locator("code", { hasText: "ap_test_" }).first().innerText()
  await say(page, "Ключ показується лише один раз, а в базі зберігається тільки його хеш.")
  let res = await page.request.post(`${API}/v1/anchor`, { headers: { Authorization: `Bearer ${secret}` }, data: { sha256: "a".repeat(64), label: "через API" } })
  expect(res.status()).toBe(201)
  await page.reload()
  await say(page, "Запит POST /v1/anchor з цим ключем прийнято (201): документ зафіксовано без жодного інтерфейсу. Ключ відображає «останнє використання».")
  await tap(page, page.getByRole("button", { name: "Відкликати" }).first())
  await tap(page, page.getByRole("button", { name: "Відкликати" }).first())
  await wait(page, 900)
  res = await page.request.post(`${API}/v1/anchor`, { headers: { Authorization: `Bearer ${secret}` }, data: { sha256: "b".repeat(64) } })
  expect(res.status()).toBe(401)
  await say(page, "Ключ відкликано: той самий запит тепер відхиляється з кодом 401. Вигаданий ключ відхиляється так само.")

  // ============================================================ 5. Оплата (кабінет)
  await tap(page, page.getByRole("tab", { name: "Оплата" }))
  await say(page, "Вкладка «Оплата»: рахунки з'являються після першої оплати.")

  // ============================================================ 6. Публічна перевірка
  await card(page, "Частина 2", "Публічна перевірка документа\nБез входу, без участі сервера", 3000)
  await tap(page, page.getByRole("link", { name: "Перевірити", exact: true }))
  await expect(page.getByRole("heading", { name: "Перевірити документ" })).toBeVisible()
  await say(page, "Сторінка перевірки відкрита всім: аудитору чи суду не потрібен акаунт. Файл нікуди не завантажується.")
  await go(page, page.locator("input[type=file]").first().locator(".."))
  await page.locator("input[type=file]").first().setInputFiles({ name: "договір-17.pdf", mimeType: "application/pdf", buffer: Buffer.from(contract) })
  await say(page, "Крок 1: беремо оригінал договору. У браузері рахується його цифровий відбиток.")
  await go(page, page.locator("textarea").first())
  await page.locator("textarea").first().fill(receiptJson)
  await say(page, "Крок 2: вставляємо квитанцію (можна завантажити файл .json).")
  await tap(page, page.getByRole("button", { name: "Перевірити", exact: true }))
  await wait(page, 2200)
  await say(page, "Результат: файл збігається із зафіксованим, а запис у реєстрі підтверджує дату. Документ не змінювали.", 4200)

  await tap(page, page.getByRole("button", { name: "Прибрати" }))
  await go(page, page.locator("input[type=file]").first().locator(".."))
  await page.locator("input[type=file]").first().setInputFiles({ name: "договір-17.pdf", mimeType: "application/pdf", buffer: Buffer.from(contract.replace("30 днів", "60 днів")) })
  await say(page, "А тепер підміняємо договір: у тексті змінено лише «30 днів» на «60 днів».")
  await tap(page, page.getByRole("button", { name: "Перевірити", exact: true }))
  await wait(page, 2200)
  await say(page, "Перевірка одразу це показує: відбиток файлу не збігається з тим, що було зафіксовано. Зміна на один символ не пройде непоміченою.", 4800)

  // ============================================================ 7. Верифікований пошук (технологія)
  await card(page, "Частина 3", "Пошук із підтвердженою повнотою\nПеревірка на стороні клієнта · публічний реєстр", 3600)
  await tap(page, page.getByRole("link", { name: "Для розробників" }))
  await expect(page.getByRole("heading", { name: "Як це працює всередині" })).toBeVisible()
  await say(page, "Сторінка для розробників: наочна модель того, як клієнт перевіряє, що сервер нічого не приховав.")
  await scrollTo(page, "#playground")
  await say(page, "Інтерактивна модель: 150 документів у 6 групах і справжня перевірка. Клацаємо по полю, щоб задати запит.")
  await tap(page, page.locator("canvas.ap-canvas"))
  await page.locator("canvas.ap-canvas").click({ position: { x: 250, y: 230 } })
  await expect(alertWith(page, "Прийнято")).toBeVisible()
  await say(page, "Чесний сервер, метод B (кільцевий доказ): усі перевірки пройдено, відповідь прийнято.")
  await tap(page, page.locator("#playground").getByText("Приховати найкращий", { exact: true }))
  await expect(alertWith(page, "Відхилено")).toBeVisible()
  await say(page, "Сервер приховав найрелевантніший документ. Клієнт це бачить: корінь діапазону кластера не збігається із зафіксованим.")
  await tap(page, page.locator("#playground").getByText("Лише включення", { exact: true }))
  await expect(alertWith(page, "Атаку не виявлено")).toBeVisible()
  await say(page, "Для порівняння: звичайна перевірка лише доказів включення ту саму атаку пропускає. Ось у чому цінність методу.")
  await tap(page, page.locator("#playground").getByText("C · дерево куль", { exact: true }))
  await tap(page, page.locator("#playground").getByText("Відкат на v1", { exact: true }))
  await expect(alertWith(page, "Відхилено")).toBeVisible()
  await say(page, "Інші методи й атаки: відкат на стару версію індексу виявляється за актуальною версією в реєстрі.")
  await tap(page, page.locator("#playground").getByText("B · кільце", { exact: true }))
  await tap(page, page.locator("#playground").getByText("Чесний", { exact: true }))
  await tap(page, page.getByRole("button", { name: "Відкрити квитанцію в перевірці" }))
  await tap(page, page.getByRole("button", { name: "Приклад: реальний пошук" }).locator("xpath=preceding-sibling::button[1]"))
  await expect(alertWith(page, "Повноту підтверджено")).toBeVisible()
  await say(page, "Квитанцію з моделі можна передати у відкритий верифікатор, і він підтверджує повноту.")
  await tap(page, page.getByRole("button", { name: "Приклад: реальний пошук" }))
  await expect(alertWith(page, "повноту доведено кільцевим доказом")).toBeVisible()
  await say(page, "А це відповідь справжнього пошукового сервісу: модуль перевірки перевіряє її крок за кроком.", 3800)

  await scrollTo(page, "#methods")
  await expect(page.getByText("Частка виявлених атак")).toBeVisible()
  await say(page, "Порівняння чотирьох методів доказу повноти: розмір доказу і частка виявлених атак на 80 запитах.", 3600)
  await scrollTo(page, "#anchor")
  await say(page, "Калькулятор анкорування: вартість і свіжість для режимів E1, E2, E3 залежно від частоти оновлень і ціни газу.")
  await page.getByText("E2 · епохи", { exact: true }).scrollIntoViewIfNeeded().catch(() => undefined)
  await wait(page, 1500)
  await scrollTo(page, "#api")
  await say(page, "Приклад інтеграції через API; повний опис ендпоінтів є у Swagger.")

  // ---- демо пошуку
  await scrollTop(page)
  await tap(page, page.getByRole("link", { name: "Демо пошуку" }).first())
  await expect(page.getByRole("button", { name: "Виконати запит і перевірити" })).toBeVisible()
  await say(page, "Демо пошуку. Запит розуміє сам браузер, а сервер повертає результати разом із доказом повноти.")
  await tap(page, page.getByRole("button", { name: "Виконати запит і перевірити" }))
  await expect(alertWith(page, "Відповідь підтверджено")).toBeVisible()
  await say(page, "Чесна відповідь: усі вісім перевірок пройдено, версія індексу збігається з реєстром.", 3600)
  const attacks: [string, string][] = [
    ["Сервер приховав найкращий результат", "Атака «приховування»: сервер прибрав найкращий результат. Клієнт відхиляє відповідь."],
    ["Сервер переглянув не ті розділи", "Атака «підміна кластерів»: сервер шукав не там, де треба. Множина кластерів не збігається з обчисленою клієнтом."],
    ["Сервер змінив дані результату", "Атака «підробка даних»: змінено вектор документа. Хеш не збігається з коренем індексу."],
    ["Сервер показав застарілу версію бази", "Атака «відкат версії»: відповідь за застарілим індексом. Версія не збігається з останньою в реєстрі."],
  ]
  for (const [label, text] of attacks) {
    await tap(page, page.getByText(label, { exact: true }))
    await tap(page, page.getByRole("button", { name: "Виконати запит і перевірити" }))
    await expect(alertWith(page, "Відповідь відхилено")).toBeVisible()
    await say(page, text, 4200)
  }
  await tap(page, page.getByText("Звичайна робота", { exact: true }))
  await go(page, page.getByLabel("Запит"))
  await page.getByLabel("Запит").fill("дерево Меркла доказ включення")
  await tap(page, page.getByRole("button", { name: "Виконати запит і перевірити" }))
  await expect(alertWith(page, "Відповідь підтверджено")).toBeVisible()
  await say(page, "Можна задати власний запит, кількість результатів і кількість переглянутих розділів бази: повнота доводиться саме в межах переглянутих розділів.", 3800)

  // ---- Swagger
  await page.goto(`${API}/docs`)
  await wait(page, 1500)
  await say(page, "Повний опис API доступний у Swagger: Anchor API, кабінет, тарифи, верифікований пошук.", 3600)
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: "smooth" }))
  await wait(page, 1600)

  // ============================================================ 8. Тарифи й оплата
  await card(page, "Частина 4", "Тарифи й оплата", 2400)
  await page.goto("/pricing")
  await say(page, "Тарифи: Free, Pro, Business і окремий план для верифікованого пошуку. Оформлюємо Pro у тестовому режимі Stripe.")
  let paid = false
  try {
    await tap(page, page.getByRole("button", { name: "Оформити" }).first())
    await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 })
    await page.locator("#cardNumber").waitFor({ timeout: 60_000 })
    await say(page, "Сторінка оплати Stripe. Тестова картка 4242 4242 4242 4242: гроші не списуються.", 3000)
    await page.locator("#cardNumber").fill("4242424242424242")
    await page.locator("#cardExpiry").fill("12 / 34")
    await page.locator("#cardCvc").fill("123")
    await page.locator("#billingName").fill(user.fullname)
    await page.locator("#billingAddressLine1").fill("вул. Хмельницьке шосе, 95")
    await page.locator("#billingLocality").fill("Вінниця")
    await page.locator("#billingAdministrativeArea").selectOption({ index: 1 })
    await page.locator("#billingPostalCode").fill("21021")
    await wait(page, 1500)
    await page.locator(".SubmitButton").click()
    await page.waitForURL(/localhost:5173/, { timeout: 90_000 })
    await expect(page.getByText("Pro").first()).toBeVisible({ timeout: 30_000 })
    paid = true
  } catch {
    await page.goto("/account")
  }
  await say(page, paid
    ? "Підписку Pro оформлено: кабінет підтягнув її стан зі Stripe. Тепер доступні вищі ліміти, а підписку можна змінити чи скасувати."
    : "Оплата працює через Stripe; у кабінеті відображаються тариф, ліміти й керування підпискою.", 4600)

  // ============================================================ 9. Підсумок
  await card(
    page,
    "Підсумок",
    "Документ існував у цьому вигляді, і його не змінювали — доводиться квитанцією.\nПошук нічого не приховав — доводиться кільцевим доказом.\nПеревірити може будь-хто, без довіри до сервера.",
    7000,
  )
})
