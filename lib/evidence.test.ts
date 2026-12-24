import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractCitations, findEvidence, joinPassages, joinPdfText, splitSentences, tokenize } from './evidence.ts';

const report = [
  'Q3 revenue review',
  'Q3 revenue totaled IDR 454,000,000.',
  'September reached IDR 186,000,000, up 55% compared with July.',
  'Monthly revenue increased in each month of the quarter.',
  'September 186,000,000',
  'Q3 total 454,000,000',
];
const evidence = (sentences: string[], claim: string) => findEvidence(sentences, claim).map((index) => sentences[index]);
const numbers = (text: string) => [...tokenize(text).keys()].filter((token) => /^[#%]/.test(token));

test('money in words and in digits is the same token', () => {
  for (const text of ['Rp454 million', 'IDR 454,000,000', 'Rp 454.000.000', 'Rp454 juta', '$0.454 billion', 'IDR 454000000']) {
    assert.deepEqual(numbers(text), ['#454000000'], text);
  }
  assert.deepEqual(numbers('4,5 miliar'), numbers('4.5 billion'));
  assert.deepEqual(numbers('1.234,56'), numbers('1,234.56'));
});

test('a percentage is not a plain number, and Q3 is a word', () => {
  assert.deepEqual(numbers('55%'), numbers('55 percent'));
  assert.notDeepEqual(numbers('55%'), numbers('55'));
  assert.deepEqual([...tokenize('Q3').keys()], ['q3']);
});

test('picks the sentence that carries the figures of the answer', () => {
  assert.deepEqual(evidence(report, 'Q3 revenue totaled **Rp454 million**.'), [report[1]]);
});

test('every sentence of the answer gets its own evidence, and neighbours become one passage', () => {
  const text = report.slice(0, 4).join(' ');
  const sentences = splitSentences(text.replace('review Q3', 'review\nQ3'));
  const found = findEvidence(report, 'Q3 revenue totaled **Rp454 million**. September reached **Rp186 million**, up **55%** from July.');
  assert.deepEqual(found, [1, 2]);
  assert.deepEqual(joinPassages(sentences, found).map(({ start, end }) => text.slice(start, end)), [`${report[1]} ${report[2]}`]);
  const apart = [{ start: 0, end: 5, page: 0 }, { start: 0, end: 7, page: 1 }, { start: 8, end: 9, page: 1 }, { start: 10, end: 12, page: 1 }];
  assert.deepEqual(joinPassages(apart, [0, 1, 3]), [apart[0], apart[1], apart[3]], 'another page or a sentence in between');
});

test('works across languages when the figures match', () => {
  assert.deepEqual(evidence(report, 'Total pendapatan Q3 adalah Rp454 juta.'), [report[5]]);
});

test('matches a table row', () => {
  assert.deepEqual(evidence(['July 120000000', 'August 148000000', 'September 186000000'], 'September led at **Rp186 million**.'), ['September 186000000']);
});

test('finds nothing instead of guessing', () => {
  assert.deepEqual(findEvidence(report, 'Either side can end the agreement with 30 days of written notice.'), []);
  assert.deepEqual(findEvidence(report, 'September reached Rp190 million, up 60% from July.'), [], 'same words, other figures');
  assert.deepEqual(findEvidence(report, 'Revenue increased.'), [], 'too little to go on');
  assert.deepEqual(findEvidence(report, ''), []);
  assert.deepEqual(findEvidence([], 'Q3 revenue totaled Rp454 million.'), []);
});

test('a shared year does not make up for a different figure', () => {
  assert.deepEqual(evidence(['Revenue for 2025 is expected to reach Rp500 million.', 'Total 454,000,000'], 'Revenue for 2025 totaled Rp454 million.'), []);
  assert.deepEqual(evidence(['2025 September 186000000', '2025 August 148000000'], 'In September 2025 revenue was Rp190 million.'), []);
  assert.deepEqual(evidence(['The office moved to Bandung in 2019.', 'The office moved to Bandung in 2024.'], 'The office moved to Bandung in 2024.'), ['The office moved to Bandung in 2024.']);
});

test('sentence spans keep their position and do not break inside numbers', () => {
  const text = 'Heading\nTotal is 454.000.000 rupiah. Next one.';
  assert.deepEqual(splitSentences(text).map(({ start, end }) => text.slice(start, end)), ['Heading', 'Total is 454.000.000 rupiah.', 'Next one.']);
});

const item = (str: string, y: number, x = 0, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5 });

test('PDF lines join inside a paragraph and break between blocks', () => {
  const { text, starts } = joinPdfText([item('Title', 700, 0, 20), item('First line', 670), item('wraps here.', 654), item('July', 620), item(' ', 620), item('120', 620, 200)]);
  assert.equal(text, 'Title\nFirst line wraps here.\nJuly 120');
  assert.equal(text.slice(starts[2], starts[2] + 5), 'wraps');
});

test('tight table rows and list items stay apart', () => {
  const rows = ['City Total', 'Bandung 28.500.000', 'Surabaya 32.750.000'];
  assert.equal(joinPdfText(rows.flatMap((row, index) => row.split(' ').map((cell, column) => item(cell, 700 - index * 14, column * 200)))).text, rows.join('\n').replaceAll(' ', ''));
  const list = ['Bandung opened a second office', 'Surabaya hired', 'Medan moved to a larger warehouse near the port'];
  assert.equal(joinPdfText(list.flatMap((entry, index) => [item('•', 700 - index * 14), item(' ', 700 - index * 14, 5), item(entry, 700 - index * 14, 20)])).text, list.map((entry) => `• ${entry}`).join('\n'));
  const unmarked = ['Surabaya hired 14 new drivers', 'Medan moved closer to the port', 'Makassar kept its size', 'Bandung opened a second warehouse'];
  assert.equal(joinPdfText(unmarked.map((entry, index) => item(entry, 700 - index * 14))).text, unmarked.join('\n'), 'bullets that are drawn, not written');
  assert.equal(joinPdfText([item('A full line of the paragraph,', 700), item('its end.', 686), item('The next paragraph starts', 672)]).text, 'A full line of the paragraph, its end.\nThe next paragraph starts');
});

test('double-spaced and turned paragraphs still join', () => {
  const figures = ['Average response time fell from 420 ms to', '180 ms after the cache was introduced in', 'March.'];
  assert.equal(joinPdfText(figures.map((line, index) => item(line, 700 - index * 12))).text, figures.join(' '), 'a line that starts with a figure');
  const lines = ['The supplier delivers every order', 'within ten working days and pays', 'the costs of a late delivery.'];
  assert.equal(joinPdfText(lines.map((line, index) => item(line, 700 - index * 26))).text, lines.join(' '));
  assert.equal(joinPdfText(lines.map((str, index) => ({ str, transform: [0, 10, -10, 0, 100 + index * 14, 50], width: str.length * 5 }))).text, lines.join(' '));
});

const cite = (answer: string, known: string[] = []) => {
  const { markdown, citations } = extractCitations(answer, known);
  return [markdown, ...citations.map(({ file }) => file)];
};

test('finds citations and the text they support', () => {
  const { markdown, citations } = extractCitations(
    'Revenue was Rp454 million. (Q3_Report.pdf)\n\nNotice is 30 days (Vendor, Final (1).docx, Terms.txt). See (page 2).',
    ['Vendor, Final (1).docx'],
  );
  assert.equal(markdown, 'Revenue was Rp454 million. `cite:0`\n\nNotice is 30 days `cite:1` `cite:2`. See (page 2).');
  assert.deepEqual(citations.map(({ file }) => file), ['Q3_Report.pdf', 'Vendor, Final (1).docx', 'Terms.txt']);
  assert.deepEqual(citations.map(({ claim }) => claim), ['Revenue was Rp454 million.', 'Notice is 30 days', 'Notice is 30 days']);
});

test('two citations in one sentence each support their own part', () => {
  const { citations } = extractCitations('Q3 revenue totaled Rp454 million (Q3.pdf), while September reached Rp186 million, up 55% from July (Q3.pdf).');
  assert.deepEqual(citations.map(({ claim }) => evidence(report, claim)), [[report[1]], [report[2]]]);
  assert.match(extractCitations('According to the report (Q3.pdf), revenue was Rp454 million. More.').citations[0].claim, /454 million\.$/);
});

test('a citation opens the file it names, not one with a similar ending', () => {
  const known = ['Agreement.txt', 'Vendor_Agreement.txt', 'Vendor Agreement.docx', 'Agreement.docx'];
  assert.deepEqual(cite('(Vendor_Agreement.txt)', known), ['`cite:0`', 'Vendor_Agreement.txt']);
  assert.deepEqual(cite('(Vendor Agreement.docx)', known), ['`cite:0`', 'Vendor Agreement.docx']);
  assert.deepEqual(cite('(Vendor Agreement.docx)', ['Agreement.docx']), ['`cite:0`', 'Vendor Agreement.docx'], 'deleted file');
  assert.deepEqual(cite('(source: Agreement.txt)', known), ['`cite:0`', 'Agreement.txt']);
});

test('keeps the other words between the parentheses', () => {
  const known = ['Q3_Report.pdf', 'Data.csv'];
  assert.deepEqual(cite('September led (up **55%** from July, Q3_Report.pdf).', known), ['September led (up **55%** from July, `cite:0`).', 'Q3_Report.pdf']);
  assert.deepEqual(cite('Up 55%. (Q3_Report.pdf, page 4)', known), ['Up 55%. (`cite:0`, page 4)', 'Q3_Report.pdf']);
  assert.deepEqual(cite('Up 55%. (Q3_Report.pdf and Data.csv)', known), ['Up 55%. `cite:0` `cite:1`', 'Q3_Report.pdf', 'Data.csv']);
});

test('leaves code and web addresses alone', () => {
  for (const text of ['```python\nload(Data.csv)\n```', '~~~\nload(Data.csv)', 'Run `open(Data.csv)` first.', '[Report](https://example.com/report.pdf)']) {
    assert.deepEqual(cite(text, ['Data.csv']), [text]);
  }
  assert.deepEqual(cite('Up 55%. `(Data.csv)`'), ['Up 55%. `cite:0`', 'Data.csv']);
});
