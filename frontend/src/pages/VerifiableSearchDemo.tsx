import { useCallback, useEffect, useState } from "react"
import {
  ActionIcon, Alert, Button, Card, Chip, Code, Divider, Group, NumberInput, SegmentedControl, Stack, Text, TextInput, Textarea, Title,
} from "@mantine/core"
import { Dropzone } from "@mantine/dropzone"
import { IconFileUpload, IconTrash } from "@tabler/icons-react"
import {
  BackendMockChainReader, ProofBundle, VerificationResult, VerificationStep, embedDemoText, embedKeywordText, verifySearchResult,
} from "verification-sdk"
import AccountShell from "../layouts/AccountShell"
import StepList from "../product/StepList"
import { API_BASE, ApiError, post } from "../api/http"
import { MyCollection, searchApi } from "../api/search"
import { useGeneralStore } from "../stores/generalStore"
import { useUserStore } from "../stores/userStore"
import { getLang, tr, useI18n } from "../i18n"

interface SearchResponse {
  results: { id: string; text: string; distance: number; clusterId: number }[]
  proofBundle: ProofBundle
  anchor: { version: number; root: string; timestamp: number; txHash: string }
  simulatedAttack?: string
  /** Only for the user's own documents: where their registry stream is read from. */
  collectionId?: string
}

type Source = "demo" | "mine"

/** Text files only: the browser reads them as text. PDF and Word need a converter first. */
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|log|json|html?)$/i
const MAX_FILE_CHARS = 100_000

/** "1 уривок", "2 уривки", "5 уривків". */
const passagesUk = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "уривок" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "уривки" : "уривків"}`

const attacksOf = () => [
  { value: "", label: tr("Normal operation", "Звичайна робота") },
  { value: "hide", label: tr("The server hid the best result", "Сервер приховав найкращий результат") },
  { value: "centroid", label: tr("The server searched the wrong sections", "Сервер переглянув не ті розділи") },
  { value: "tamper", label: tr("The server altered a result's data", "Сервер змінив дані результату") },
  { value: "rollback", label: tr("The server showed an outdated database", "Сервер показав застарілу версію бази") },
]

/** What each check means for a client, in plain words (the library's own wording is technical). */
const stepText = (id: VerificationStep["id"]) => ({
  protocol: { label: tr("Confirmation format", "Формат підтвердження"), fail: tr("The confirmation has an unsupported format.", "Підтвердження має непідтримуваний формат.") },
  anchor: { label: tr("The database matches the public registry", "База збігається із записом у публічному реєстрі"), fail: tr("The database does not match its registry record: the response may have been altered.", "База не збігається зі своїм записом у реєстрі: відповідь могли змінити.") },
  freshness: { label: tr("The latest version of the database was used", "Використано найновішу версію бази"), fail: tr("The server used an outdated version of the database.", "Сервер використав застарілу версію бази.") },
  query: { label: tr("The search was run for your query", "Пошук виконано саме за вашим запитом"), fail: tr("The server searched for something other than your query.", "Сервер шукав не за вашим запитом.") },
  centroids: { label: tr("The structure of the database was checked", "Структуру бази перевірено"), fail: tr("The structure of the database does not match the registered one.", "Структура бази не збігається із зареєстрованою.") },
  selection: { label: tr("The right sections of the database were searched", "Переглянуто потрібні розділи бази"), fail: tr("The server searched the wrong sections of the database.", "Сервер переглянув не ті розділи бази, що потрібно.") },
  results: { label: tr("The results belong to the database", "Результати належать базі"), fail: tr("The results do not match the registered data.", "Результати не збігаються із зареєстрованими даними.") },
  completeness: { label: tr("Nothing was hidden", "Нічого не приховано"), fail: tr("Some data was hidden or altered, so the search is incomplete.", "Частину даних приховано або змінено: пошук неповний.") },
  topk: { label: tr("The order of the results is confirmed", "Порядок результатів підтверджено"), fail: tr("The list of results differs from the recomputed one: better matches were left out.", "Список результатів відрізняється від перерахованого: кращі збіги пропущено.") },
}[id])

/**
 * Client-facing demo of search with proven completeness (backend/src/verifiable-search, protocol ivf-ring-v2):
 * sends a query over REST, then verifies the proof bundle ENTIRELY IN THE
 * BROWSER via verification-sdk, with the query embedded here rather than
 * trusted from the server. The backend never learns whether verification
 * passed — that is the point of the protocol.
 */
export default function VerifiableSearchDemo() {
  const { t } = useI18n()
  const userId = useUserStore((s) => s.id)
  const openAuth = useGeneralStore((s) => s.openAuth)
  const [source, setSource] = useState<Source>("demo")
  const [query, setQuery] = useState("підтвердження повноти результатів пошуку")
  const [k, setK] = useState(3)
  const [nprobe, setNprobe] = useState(2)
  const [attack, setAttack] = useState("")
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<SearchResponse | null>(null)
  const [verdict, setVerdict] = useState<VerificationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  // ---- the user's own documents
  const mine = source === "mine"
  const [collection, setCollection] = useState<MyCollection | null>(null)
  const [docTitle, setDocTitle] = useState("")
  const [docText, setDocText] = useState("")
  const [docBusy, setDocBusy] = useState(false)
  const [docError, setDocError] = useState<string | null>(null)

  const loadCollection = useCallback(async () => {
    try {
      setCollection(await searchApi.collection())
    } catch (e: any) {
      setDocError(e.message)
    }
  }, [])

  useEffect(() => {
    if (mine && userId) loadCollection()
  }, [mine, userId, loadCollection])

  function chooseSource(next: Source) {
    setSource(next)
    setData(null)
    setVerdict(null)
    setError(null)
    setAttack("")
    setQuery(next === "mine" ? "" : "підтвердження повноти результатів пошуку")
  }

  async function mutate(action: () => Promise<MyCollection>) {
    setDocBusy(true)
    setDocError(null)
    try {
      setCollection(await action())
      setData(null)
      setVerdict(null)
    } catch (e: any) {
      setDocError(e.message)
    } finally {
      setDocBusy(false)
    }
  }

  async function onFiles(files: File[]) {
    setDocBusy(true)
    setDocError(null)
    try {
      for (const file of files) {
        if (!TEXT_FILE.test(file.name)) {
          throw new Error(t(`"${file.name}": only text files are supported (.txt, .md, .csv). Save a PDF or Word file as text first.`, `«${file.name}»: підтримуються лише текстові файли (.txt, .md, .csv). PDF або Word спершу збережіть як текст.`))
        }
        const text = await file.text()
        if (text.length > MAX_FILE_CHARS) {
          throw new Error(t(`"${file.name}" is too long (limit: ${MAX_FILE_CHARS} characters).`, `«${file.name}» задовгий (ліміт: ${MAX_FILE_CHARS} символів).`))
        }
        setCollection(await searchApi.add(file.name, text))
      }
    } catch (e: any) {
      setDocError(e.message)
    } finally {
      // The documents changed, so an earlier answer no longer describes them.
      setData(null)
      setVerdict(null)
      setDocBusy(false)
    }
  }

  async function addPasted() {
    await mutate(() => searchApi.add(docTitle.trim() || t("Pasted text", "Вставлений текст"), docText))
    setDocText("")
    setDocTitle("")
  }

  async function runSearch() {
    setLoading(true)
    setError(null)
    setData(null)
    setVerdict(null)
    let json: SearchResponse
    try {
      const body = { query, k, nprobe, ...(attack ? { attack } : {}) }
      if (mine) {
        json = await post<SearchResponse>("/verifiable-search/my/search", body)
      } else {
        const res = await fetch(`${API_BASE}/verifiable-search/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("The service is temporarily unavailable. Please try again in a minute.", "Сервіс тимчасово недоступний. Спробуйте ще раз за хвилину."))
      setLoading(false)
      return
    }
    try {
      setData(json)
      const reader = new BackendMockChainReader(API_BASE, mine && json.collectionId ? `collections/${json.collectionId}` : "")
      setVerdict(
        await verifySearchResult(json.proofBundle, reader, {
          queryVector: mine ? embedKeywordText(query) : embedDemoText(query),
          lang: getLang(),
        }),
      )
    } catch {
      setError(t("Could not verify the response. Please try again.", "Не вдалося перевірити відповідь. Спробуйте ще раз."))
    } finally {
      setLoading(false)
    }
  }

  const bundle = data?.proofBundle
  const revealed = bundle?.ranges.reduce((s, r) => s + r.leaves.length, 0) ?? 0
  const total = bundle?.ranges.reduce((s, r) => s + bundle.centroids[r.clusterId].size, 0) ?? 0

  const failed = verdict?.steps.find((x) => !x.ok)
  const failText = failed ? stepText(failed.id).fail : ""

  /** What is shown comes from the leaves the proof commits to, not from the server's own list of results. */
  const shown = bundle
    ? bundle.resultIds.flatMap((id) => {
        const leaf = bundle.ranges.flatMap((r) => r.leaves).find((l) => l.id === id)
        const meta = (leaf?.metadata ?? {}) as { text?: string; title?: string; part?: number }
        return leaf ? [{ id, text: String(meta.text ?? ""), title: meta.title, part: meta.part }] : []
      })
    : []

  const canRun = !loading && query.trim().length > 0 && (!mine || (!!collection && collection.passages > 0))
  const attacks = attacksOf().filter((a) => !(mine && a.value === "rollback" && !collection?.canRollback))

  return (
    <AccountShell>
      <Stack spacing="lg" maw={900}>
        <Stack spacing={6}>
          <Title order={1}>{t("Search with proven completeness", "Пошук із підтвердженою повнотою")}</Title>
          <Text c="dimmed">
            {t("Enter a query and see how the system proves that the answer is complete, current and unaltered. The check runs in your browser, so you do not have to trust the server.",
               "Введіть запит і подивіться, як система доводить, що відповідь повна, актуальна і не змінена. Перевірка виконується у вашому браузері, тому довіряти серверу не потрібно.")}
          </Text>
        </Stack>

        <SegmentedControl
          value={source}
          onChange={(v) => chooseSource(v as Source)}
          data={[
            { value: "demo", label: t("Demo database", "Демонстраційна база") },
            { value: "mine", label: t("My documents", "Мої документи") },
          ]}
        />

        {mine && !userId && (
          <Alert color="blue" title={t("Sign in to search your own documents", "Увійдіть, щоб шукати у власних документах")}>
            <Group position="apart">
              <Text fz="sm">{t("Your documents are available only to you.", "Ваші документи бачите лише ви.")}</Text>
              <Button size="xs" onClick={() => openAuth("login")}>{t("Sign in", "Увійти")}</Button>
            </Group>
          </Alert>
        )}

        {mine && userId && (
          <Card withBorder padding="lg">
            <Stack>
              <Text fw={600}>{t("Your documents", "Ваші документи")}</Text>
              <Text fz="xs" c="dimmed">
                {t("Text files (.txt, .md, .csv) or pasted text. Each document is split into short passages, and the search returns the passages closest to your query, matching on words and their forms rather than meaning. The text is stored on the server to build the index and is visible only to you.",
                   "Текстові файли (.txt, .md, .csv) або вставлений текст. Кожен документ ділиться на короткі уривки, а пошук повертає уривки, найближчі до запиту: він зіставляє слова та їхні форми, а не зміст. Текст зберігається на сервері, щоб побудувати індекс, і доступний лише вам.")}
              </Text>
              {docError && <Alert color="red" withCloseButton onClose={() => setDocError(null)}>{docError}</Alert>}
              <Dropzone onDrop={onFiles} loading={docBusy} multiple>
                <Group position="center" spacing="md" mih={80} sx={{ pointerEvents: "none" }}>
                  <IconFileUpload size="2rem" stroke={1.4} />
                  <Text fz="sm">{t("Drag text files here or click to choose", "Перетягніть текстові файли або натисніть, щоб обрати")}</Text>
                </Group>
              </Dropzone>
              <TextInput label={t("Title of the pasted text", "Назва вставленого тексту")} placeholder={t("e.g. Contract No. 17", "наприклад, Договір №17")} value={docTitle} onChange={(e) => setDocTitle(e.currentTarget.value)} />
              <Textarea label={t("Or paste text", "Або вставте текст")} minRows={3} autosize maxRows={8} value={docText} onChange={(e) => setDocText(e.currentTarget.value)} />
              <Group>
                <Button variant="light" disabled={!docText.trim()} loading={docBusy} onClick={addPasted}>{t("Add the text", "Додати текст")}</Button>
              </Group>
              {collection && collection.documents.length > 0 && (
                <Stack spacing={6}>
                  <Divider />
                  {collection.documents.map((d) => (
                    <Group key={d.id} position="apart" noWrap>
                      <Text fz="sm" truncate>{d.title} <Text span c="dimmed">· {t(`${d.passages} passage${d.passages === 1 ? "" : "s"}`, passagesUk(d.passages))}</Text></Text>
                      <ActionIcon color="red" variant="subtle" aria-label={t("Delete", "Видалити")} disabled={docBusy} onClick={() => mutate(() => searchApi.remove(d.id))}>
                        <IconTrash size="1rem" />
                      </ActionIcon>
                    </Group>
                  ))}
                  <Text fz="xs" c="dimmed">
                    {t(`Passages in the index: ${collection.passages}. Database version: ${collection.indexVersion}.`, `Уривків в індексі: ${collection.passages}. Версія бази: ${collection.indexVersion}.`)}
                  </Text>
                </Stack>
              )}
              {collection && collection.documents.length === 0 && (
                <Text fz="sm" c="dimmed">{t("No documents yet. Add one to start searching.", "Документів ще немає. Додайте перший, щоб почати пошук.")}</Text>
              )}
            </Stack>
          </Card>
        )}

        {(!mine || userId) && (
          <Card withBorder padding="lg">
            <Stack>
              <TextInput
                label={t("Query", "Запит")}
                placeholder={mine ? t("e.g. delivery terms", "наприклад: строки поставки") : undefined}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
              <Group grow>
                <NumberInput label={t("Number of results", "Кількість результатів")} min={1} max={20} value={k} onChange={(v) => setK(Number(v) || 1)} />
                <NumberInput label={t("Sections of the database to search", "Скільки розділів бази переглянути")} min={1} max={6} value={nprobe} onChange={(v) => setNprobe(Number(v) || 1)} />
              </Group>
              <Stack spacing={6}>
                <Text fz="sm" fw={500}>{t("Scenario", "Сценарій")}</Text>
                <Text fz="xs" c="dimmed">{t("Choose how the server behaves and see whether the check notices the deviation.", "Оберіть, як поводитиметься сервер, і подивіться, чи виявить перевірка відхилення.")}</Text>
                <Chip.Group value={attack} onChange={(v) => setAttack(v as string)}>
                  <Group spacing={6}>
                    {attacks.map((a) => (
                      <Chip key={a.value} value={a.value} color={a.value ? "red" : "green"}>{a.label}</Chip>
                    ))}
                  </Group>
                </Chip.Group>
                {mine && !collection?.canRollback && (
                  <Text fz="xs" c="dimmed">{t("The “outdated database” scenario appears after the second change of your documents.", "Сценарій «застаріла версія бази» з'явиться після другої зміни ваших документів.")}</Text>
                )}
              </Stack>
              <Button onClick={runSearch} loading={loading} disabled={!canRun}>{t("Run the query and verify", "Виконати запит і перевірити")}</Button>
              {error && <Alert color="red" title={t("Error", "Помилка")}>{error}</Alert>}
            </Stack>
          </Card>
        )}

        {data && verdict && (
          <>
            <Alert color={verdict.valid ? "green" : "red"} title={verdict.valid ? t("Response confirmed", "Відповідь підтверджено") : t("Response rejected", "Відповідь відхилено")}>
              {verdict.valid
                ? t("The database matches its registry record, the version is the latest, the right sections were searched and nothing was hidden.", "База збігається зі своїм записом у реєстрі, версія найновіша, потрібні розділи переглянуто і нічого не приховано.")
                : `${data.simulatedAttack ? t("The server deviated from the rules and the check noticed it. ", "Сервер відхилився від правил, і перевірка це виявила. ") : ""}${failText}`}
            </Alert>
            <StepList steps={verdict.steps.map((s) => ({ label: stepText(s.id).label, status: s.ok ? "ok" : "fail", detail: s.ok ? "" : stepText(s.id).fail }))} />

            <Card withBorder padding="lg">
              <Text fw={600} mb="xs">{t("Results", "Результати")}</Text>
              {verdict.valid ? (
                <Stack spacing="xs">
                  {shown.map((r, i) => (
                    <Text key={r.id} size="sm">
                      {i + 1}. {r.text}
                      {r.title && <Text span size="xs" c="dimmed"> — {r.title}{r.part ? t(`, passage ${r.part}`, `, уривок ${r.part}`) : ""}</Text>}
                    </Text>
                  ))}
                  {shown.length === 0 && <Text size="sm" c="dimmed">{t("Nothing found.", "Нічого не знайдено.")}</Text>}
                </Stack>
              ) : (
                <Text size="sm" c="dimmed">{t("The results are not shown because the response was rejected: they cannot be trusted.", "Результати не показано, бо відповідь відхилено: їм не можна довіряти.")}</Text>
              )}
              <Divider my="sm" />
              <Text size="xs" c="dimmed">
                {t(`Database version: ${bundle!.indexVersion}. Records checked: ${revealed} of ${total} in the searched sections.`,
                   `Версія бази: ${bundle!.indexVersion}. Перевірено записів: ${revealed} із ${total} у переглянутих розділах.`)}
                {" "}{t("Registry record of this version:", "Запис цієї версії в реєстрі:")} <Code>{data.anchor.txHash.slice(0, 18)}…</Code>
              </Text>
              <Text size="xs" c="dimmed" mt={4}>
                {t("In this demonstration version the registry is simulated.", "У цій демонстраційній версії реєстр імітується.")}
              </Text>
            </Card>
          </>
        )}
      </Stack>
    </AccountShell>
  )
}
