import { useState } from "react"
import {
  Alert, Button, Card, Chip, Code, Divider, Group, NumberInput, Stack, Text, TextInput, Title,
} from "@mantine/core"
import {
  BackendMockChainReader, ProofBundle, VerificationResult, VerificationStep, embedDemoText, verifySearchResult,
} from "verification-sdk"
import AccountShell from "../layouts/AccountShell"
import StepList from "../product/StepList"
import { API_BASE } from "../api/http"
import { getLang, tr, useI18n } from "../i18n"

interface SearchResponse {
  results: { id: string; text: string; distance: number; clusterId: number }[]
  proofBundle: ProofBundle
  anchor: { version: number; root: string; timestamp: number; txHash: string }
  simulatedAttack?: string
}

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
  const [query, setQuery] = useState("підтвердження повноти результатів пошуку")
  const [k, setK] = useState(3)
  const [nprobe, setNprobe] = useState(2)
  const [attack, setAttack] = useState("")
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<SearchResponse | null>(null)
  const [verdict, setVerdict] = useState<VerificationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function runSearch() {
    setLoading(true)
    setError(null)
    setData(null)
    setVerdict(null)
    let json: SearchResponse
    try {
      const res = await fetch(`${API_BASE}/verifiable-search/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, k, nprobe, ...(attack ? { attack } : {}) }),
      })
      json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
    } catch (e) {
      setError(t("The service is temporarily unavailable. Please try again in a minute.", "Сервіс тимчасово недоступний. Спробуйте ще раз за хвилину."))
      setLoading(false)
      return
    }
    try {
      setData(json)
      setVerdict(
        await verifySearchResult(json.proofBundle, new BackendMockChainReader(API_BASE), {
          queryVector: embedDemoText(query),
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

        <Card withBorder padding="lg">
          <Stack>
            <TextInput label={t("Query", "Запит")} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
            <Group grow>
              <NumberInput label={t("Number of results", "Кількість результатів")} min={1} max={20} value={k} onChange={(v) => setK(Number(v) || 1)} />
              <NumberInput label={t("Sections of the database to search", "Скільки розділів бази переглянути")} min={1} max={6} value={nprobe} onChange={(v) => setNprobe(Number(v) || 1)} />
            </Group>
            <Stack spacing={6}>
              <Text fz="sm" fw={500}>{t("Scenario", "Сценарій")}</Text>
              <Text fz="xs" c="dimmed">{t("Choose how the server behaves and see whether the check notices the deviation.", "Оберіть, як поводитиметься сервер, і подивіться, чи виявить перевірка відхилення.")}</Text>
              <Chip.Group value={attack} onChange={(v) => setAttack(v as string)}>
                <Group spacing={6}>
                  {attacksOf().map((a) => (
                    <Chip key={a.value} value={a.value} color={a.value ? "red" : "green"}>{a.label}</Chip>
                  ))}
                </Group>
              </Chip.Group>
            </Stack>
            <Button onClick={runSearch} loading={loading}>{t("Run the query and verify", "Виконати запит і перевірити")}</Button>
            {error && <Alert color="red" title={t("Error", "Помилка")}>{error}</Alert>}
          </Stack>
        </Card>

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
              <Stack spacing="xs">
                {data.results.map((r, i) => (
                  <Text key={r.id} size="sm">{i + 1}. {r.text}</Text>
                ))}
              </Stack>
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
