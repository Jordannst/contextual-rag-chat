// Links an answer to the sentence in a document that supports it.
// ponytail: plain token overlap. Paraphrases and translations only match when enough
// numbers or names survive; use the backend chunk text or embeddings if that is not enough.

/** A stretch of text. `page` is set for documents that have pages. */
export type Span = { start: number; end: number; page?: number };

const NUMBER_WEIGHT = 3;
const MIN_SCORE = 4;
const MIN_COVERAGE = 0.5;
const MAX_SENTENCE = 500; // Longer runs are tables or lists without punctuation.

const UNITS: Record<string, number> = {
  thousand: 1e3, ribu: 1e3, rb: 1e3,
  million: 1e6, mn: 1e6, juta: 1e6, jt: 1e6,
  billion: 1e9, bn: 1e9, miliar: 1e9, milyar: 1e9,
  trillion: 1e12, tn: 1e12, triliun: 1e12,
};
const PERCENT = new Set(['%', 'percent', 'persen']);

// English and Indonesian, because the backend answers in the language of the question.
const STOPWORDS = new Set(
  `a about after all also an and any are as at be been both but by can did do does each either for from had has have
  how if in into is it its may more most must no not of on one only or other our over per shall should so such than
  that the their them then there these they this those to under up was we were what when which who will with would you your
  ada adalah agar akan antara atau bagi bahwa berdasarkan bisa dalam dan dapat dari dengan di harus hingga ini itu
  jika juga kami karena ke kepada kita lebih maka oleh pada para saat sampai sebagai sebesar secara sedangkan
  setiap telah tentang tersebut tidak untuk yaitu yang`.split(/\s+/),
);

function parseNumber(raw: string): number {
  // 454,000,000 and 454.000.000 are grouped. Anything else ends in a decimal part: 4.5, 4,5 or 1,234.56.
  if (/^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/.test(raw)) return Number(raw.replace(/[.,]/g, ''));
  const point = raw.search(/[.,]\d+$/);
  if (point < 0) return Number(raw);
  return Number(`${raw.slice(0, point).replace(/[.,]/g, '')}.${raw.slice(point + 1)}`);
}

/** Meaningful tokens and their weight. "Rp454 million" and "IDR 454,000,000" give the same token. */
export function tokenize(text: string): Map<string, number> {
  const tokens = new Map<string, number>();
  const words = text
    .toLowerCase()
    .replace(/(?<!\p{L})(?:rp|idr|usd|eur|sgd|[$€£])\.?\s*(?=\d)/gu, ' ')
    .replace(/(?<![\p{L}\p{N}])(\d+(?:[.,]\d+)*)\s*(%|\p{L}+)?/gu, (_, digits: string, unit = '') => {
      const percent = PERCENT.has(unit);
      const value = Number((parseNumber(digits) * (UNITS[unit] ?? 1)).toPrecision(12));
      const plain = !percent && !(unit in UNITS);
      // A year counts as a word: two sentences about 2025 can hold different facts.
      const year = plain && /^(?:19|20)\d\d$/.test(digits);
      tokens.set(`${percent ? '%' : '#'}${value}`, year ? 1 : NUMBER_WEIGHT);
      return plain ? ` ${unit} ` : ' ';
    });
  for (const word of words.match(/[\p{L}\p{N}]{2,}/gu) ?? []) {
    if (!STOPWORDS.has(word)) tokens.set(word.length > 3 ? word.replace(/(?<!s)s$/, '') : word, 1);
  }
  return tokens;
}

export function splitSentences(text: string): Span[] {
  const spans: Span[] = [];
  for (const { segment, index } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    const start = index + segment.length - segment.trimStart().length;
    const end = index + segment.trimEnd().length;
    if (end > start) spans.push({ start, end });
  }
  return spans;
}

const total = (tokens: Map<string, number>) => [...tokens.values()].reduce((sum, weight) => sum + weight, 0);

/** For each sentence of the claim, the index of the document sentence that supports it best. Empty when nothing is close enough. */
export function findEvidence(sentences: string[], claim: string): number[] {
  const candidates = sentences.map((text) => (text.length > MAX_SENTENCE ? null : tokenize(text)));
  const found = new Set<number>();

  for (const { start, end } of splitSentences(claim)) {
    const wanted = tokenize(claim.slice(start, end));
    const needed = Math.max(MIN_SCORE, total(wanted) * MIN_COVERAGE);
    const numbers = [...wanted].filter(([token]) => /^[#%]/.test(token));
    const figures = numbers.filter(([, weight]) => weight === NUMBER_WEIGHT);
    // Same words with different figures is a different fact, and a shared year does not make up for that.
    const required = figures.length ? figures : numbers;
    let best = -1;
    let bestScore = 0;

    candidates.forEach((candidate, index) => {
      if (!candidate || (required.length && !required.some(([token]) => candidate.has(token)))) return;
      const shared = [...wanted].filter(([token]) => candidate.has(token));
      const matched = shared.reduce((sum, [, weight]) => sum + weight, 0);
      const score = matched - (candidate.size - shared.length) * 0.05;
      if (matched >= needed && score > bestScore) [best, bestScore] = [index, score];
    });
    if (best >= 0) found.add(best);
  }
  return [...found].sort((a, b) => a - b);
}

/** Joins sentences that follow each other on a page, so the highlight runs through them in one stroke. */
export function joinPassages(sentences: Span[], found: number[]): Span[] {
  const passages: Span[] = [];
  found.forEach((index, position) => {
    const previous = passages.at(-1);
    const { start, end, page } = sentences[index];
    if (previous && found[position - 1] === index - 1 && previous.page === page) previous.end = end;
    else passages.push({ start, end, page });
  });
  return passages;
}

export type PdfTextItem = { str: string; transform: number[]; width: number };

type PdfLine = { text: string; start: number; end: number; y: number; size: number; angle: number; cells: boolean };

const LIST_MARKER = String.raw`(?:[•◦▪‣●○■·*–-]|\(?(?:\d{1,3}|[a-z])[.)])`;
const IS_MARKER = new RegExp(`^${LIST_MARKER}$`, 'i');
const LIST_ITEM = new RegExp(`^${LIST_MARKER}\\s`, 'i');

/** Joins PDF text items into one string. Wrapped lines become spaces; headings, table rows, list items and paragraphs become new lines. */
export function joinPdfText(items: PdfTextItem[]): { text: string; starts: number[] } {
  const lines: PdfLine[] = [];
  const lineOf = items.map(({ str, transform: [a, b, c, d, e, f], width }) => {
    const line = lines.at(-1);
    if (str.trim()) {
      const size = Math.hypot(c, d);
      const angle = Math.atan2(b, a);
      // Along and across the reading direction, so turned text works the same.
      const x = e * Math.cos(angle) + f * Math.sin(angle);
      const y = f * Math.cos(angle) - e * Math.sin(angle);
      if (line && Math.abs(angle - line.angle) < 0.01 && Math.abs(line.y - y) <= line.size * 0.5) {
        // A wide gap separates two table cells, or a list marker from its text.
        if (x - line.end > size * 1.5 && !IS_MARKER.test(line.text.trim())) line.cells = true;
        line.end = Math.max(line.end, x + width);
        line.text += str;
        if (size > line.size) Object.assign(line, { size, y }); // Not a superscript.
      } else {
        lines.push({ text: str, start: x, end: x + width, y, size, angle, cells: false });
      }
    } else if (line) line.text += str;
    return lines.length - 1;
  });

  const alike = (line: PdfLine, next: PdfLine) => Math.abs(line.angle - next.angle) < 0.01 && Math.abs(line.size - next.size) < next.size * 0.1;
  const drops = lines
    .flatMap((next, index) => (index && alike(lines[index - 1], next) ? (lines[index - 1].y - next.y) / next.size : []))
    .filter((drop) => drop > 0 && drop < 4)
    .sort((a, b) => a - b);
  // Double-spaced pages have a normal distance of their own.
  const reach = Math.max(1.9, (drops[drops.length >> 1] ?? 0) * 1.3);

  // Lines that may belong to one paragraph, with the right edge they share.
  const blocks: { right: number; lines: number; capitals: number }[] = [];
  const blockOf = lines.map((next, index) => {
    const line = lines[index - 1];
    const drop = line ? line.y - next.y : 0;
    const together = line && alike(line, next) && drop > 0 && drop < next.size * reach && !line.cells && !next.cells;
    if (!together) blocks.push({ right: -Infinity, lines: 0, capitals: 0 });
    const block = blocks[blocks.length - 1];
    block.right = Math.max(block.right, next.end);
    block.lines++;
    if (/^\p{Lu}/u.test(next.text.trim())) block.capitals++;
    return block;
  });
  /** A line only wraps when the next word did not fit any more. */
  const wraps = (index: number) => {
    const [line, next] = [lines[index - 1], lines[index]];
    const words = next.text.trim();
    const firstWord = ((next.end - next.start) * words.split(/\s/, 1)[0].length) / words.length;
    const block = blockOf[index];
    // Bullets can be drawn instead of written. A paragraph hardly ever starts all its lines with a capital.
    const isList = LIST_ITEM.test(words) || (block.lines > 2 && block.capitals === block.lines);
    return blockOf[index - 1] === block && !isList && line.end + firstWord + next.size > block.right;
  };

  let text = '';
  const starts = items.map(({ str }, index) => {
    const line = lineOf[index];
    if (line > 0 && line !== lineOf[index - 1]) text += wraps(line) ? ' ' : '\n';
    const start = text.length;
    text += str;
    return start;
  });
  return { text, starts };
}

export type Citation = { file: string; claim: string };

const EXTENSION = String.raw`\.(?:pdf|docx|txt|csv|xlsx?)`;
const IS_FILE = new RegExp(`${EXTENSION}$`, 'i');
// Splits "a.pdf, b.csv and c.txt". A comma inside a file name does not count.
const NEXT_FILE = new RegExp(String.raw`(?<=${EXTENSION})(\s*[,;&]\s*(?:(?:and|dan)\s+)?|\s+(?:and|dan)\s+)`, 'i');
// What may stand in front of a file name. A plain space is not enough: "Vendor Agreement.docx" is not "Agreement.docx".
const LEAD_IN = String.raw`(?:[,;:]\s*|\b(?:see|from|in|files?|documents?|sources?|lihat|dari|dalam|sumber|dokumen)\s+)`;
const ONLY_LEAD_IN = new RegExp(`(?:^|${LEAD_IN})$`, 'i');
const UP_TO_LEAD_IN = new RegExp(`^.*${LEAD_IN}`, 'i');
const LABEL = /^(?:sources?|sumber)?\s*:?\s*$/i;
// Code comes first, so file names inside it are left alone. A citation may have backticks around it.
const CODE_OR_PARENTHESES = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|(`?)\(((?:[^()\n]|\([^()\n]*\))+)\)\2|(`+)[^`\n]+\4/g;

const unmark = (text: string) => text.replace(/[*`\\]/g, '').trim();

/** The file a part of a citation ends with, and the words in front of it. */
function findFile(part: string, knownFiles: string[]): { file: string; before: string } | null {
  const text = unmark(part);
  if (!IS_FILE.test(text)) return null;
  const [known] = knownFiles
    .filter((file) => text.endsWith(unmark(file)) && ONLY_LEAD_IN.test(text.slice(0, text.length - unmark(file).length)))
    .sort((a, b) => b.length - a.length);
  // An unknown name belongs to a deleted file. Opening it says so.
  const name = known ? unmark(known) : text.replace(UP_TO_LEAD_IN, '');
  if (name.includes('/')) return null;
  const at = part.lastIndexOf(name);
  return { file: known ?? name, before: at < 0 ? text.slice(0, text.length - name.length) : part.slice(0, at).replace(/[*`]+$/, '') };
}

/** Replaces file names between parentheses with the code span `cite:N` and returns what each citation refers to. */
export function extractCitations(answer: string, knownFiles: string[] = []): { markdown: string; citations: Citation[] } {
  const citations: Citation[] = [];
  let previousEnd = 0;
  const markdown = answer.replace(CODE_OR_PARENTHESES, (match: string, _fence, _tick, inner: string | undefined, _code, offset: number) => {
    // Every second part is the separator that stood between two files.
    const parts = inner?.split(NEXT_FILE) ?? [];
    const found = parts.map((part, index) => (index % 2 ? null : findFile(part, knownFiles)));
    if (!found.some(Boolean)) return match;

    // The backend asks for one citation after the whole explanation, so the claim is everything since the last one.
    let claim = answer.slice(previousEnd, offset).trim() || citations.at(-1)?.claim || '';
    previousEnd = offset + match.length;
    // Too little to go on, as in "According to the report (report.pdf), revenue doubled."
    if (total(tokenize(claim)) < MIN_SCORE) claim += ` ${answer.slice(previousEnd).split(/(?<=[.!?])\s|\n/)[0]}`;

    const chips = found.map((entry) => entry && `\`cite:${citations.push({ file: entry.file, claim }) - 1}\``);
    const onlyFiles = found.every((entry, index) => index % 2 || (entry && LABEL.test(entry.before)));
    if (onlyFiles) return chips.filter(Boolean).join(' ');
    return `(${parts.map((part, index) => (chips[index] ? `${found[index]?.before}${chips[index]}` : part)).join('')})`;
  });
  return { markdown, citations };
}
