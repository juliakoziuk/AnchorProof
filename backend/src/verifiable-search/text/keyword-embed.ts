/**
 * Embedding for the user's own documents (collections). A step above the demo one in
 * query/demo-corpus.ts: 128 dimensions, words cut to a 5-letter stem (so "договір" / "договору"
 * meet), very short words dropped, repeated words weighted logarithmically. Still lexical, not
 * semantic: it finds passages that share words with the query. MUST match embedKeywordText() in
 * verification-sdk/src/embed.ts, because the client embeds the query itself (keyword-embed.spec.ts
 * compares them).
 */
export const KEYWORD_EMBEDDING_DIM = 128;

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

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
