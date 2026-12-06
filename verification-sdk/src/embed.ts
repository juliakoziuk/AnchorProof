/**
 * The demo backend's feature-hashing embedding, reproduced on the client
 * so the verifier checks the server searched for *this* query instead of
 * trusting its queryVector. MUST match embedText() in
 * backend/src/verifiable-search/query/demo-corpus.ts. With a real model
 * (e.g. sentence-transformers) the client runs the same model instead.
 */
const EMBEDDING_DIM = 24;

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function embedDemoText(text: string): number[] {
  const vector = new Array(EMBEDDING_DIM).fill(0);
  const tokens = text.toLowerCase().match(/[a-zа-яіїєґ0-9]+/gi) ?? [];
  for (const token of tokens) {
    const h = hashToken(token);
    const bucket = h % EMBEDDING_DIM;
    const sign = h & 1 ? 1 : -1;
    vector[bucket] += sign;
  }
  const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0)) || 1;
  return vector.map((x) => x / norm);
}

/**
 * Embedding for the user's own documents (collections). A step above the demo one: 128 dimensions,
 * words are cut to a 5-letter stem (so "договір" / "договору" / "договорами" meet), very short words
 * are dropped and repeated words count with a logarithmic weight. Still lexical, not semantic: it
 * finds passages that share words with the query. MUST match backend
 * verifiable-search/text/keyword-embed.ts (a test compares them).
 */
export const KEYWORD_EMBEDDING_DIM = 128;

export function embedKeywordText(text: string): number[] {
  const counts = new Map<string, number>();
  for (const word of text.toLowerCase().match(/[a-zа-яіїєґ0-9]+/gi) ?? []) {
    if (word.length < 3) continue;
    const stem = word.length > 5 ? word.slice(0, 5) : word;
    counts.set(stem, (counts.get(stem) ?? 0) + 1);
  }
  const vector = new Array(KEYWORD_EMBEDDING_DIM).fill(0);
  for (const [stem, n] of counts) {
    const h = hashToken(stem);
    vector[h % KEYWORD_EMBEDDING_DIM] += (h & 1 ? 1 : -1) * (1 + Math.log(n));
  }
  const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0)) || 1;
  return vector.map((x) => x / norm);
}
