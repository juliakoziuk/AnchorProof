/**
 * Splits an uploaded text into passages: the unit that is indexed and returned by search.
 * Paragraphs stay whole when they fit; longer ones are cut at sentence ends (or, failing that,
 * at a space), so a result is a readable piece of the document rather than the whole file.
 */
export const MAX_PASSAGE_CHARS = 420;
const MIN_PASSAGE_CHARS = 25;

function cutLong(paragraph: string): string[] {
  const sentences = paragraph.split(/(?<=[.!?…])\s+/);
  const out: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (let sentence of sentences) {
    while (sentence.length > MAX_PASSAGE_CHARS) {
      let at = sentence.lastIndexOf(' ', MAX_PASSAGE_CHARS);
      if (at < MAX_PASSAGE_CHARS / 2) at = MAX_PASSAGE_CHARS;
      flush();
      out.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at).trim();
    }
    if (cur && cur.length + 1 + sentence.length > MAX_PASSAGE_CHARS) flush();
    cur = cur ? `${cur} ${sentence}` : sentence;
  }
  flush();
  return out;
}

export function splitPassages(content: string): string[] {
  const paragraphs = content
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  const passages = paragraphs.flatMap((p) => (p.length <= MAX_PASSAGE_CHARS ? [p] : cutLong(p)));
  // Glue tiny fragments (headings, one-word lines) to the passage that follows them.
  const merged: string[] = [];
  let carry = '';
  for (const p of passages) {
    const text = carry ? `${carry} ${p}` : p;
    if (text.length < MIN_PASSAGE_CHARS) carry = text;
    else {
      merged.push(text);
      carry = '';
    }
  }
  if (carry) {
    if (merged.length) merged[merged.length - 1] += ` ${carry}`;
    else merged.push(carry);
  }
  return merged;
}
