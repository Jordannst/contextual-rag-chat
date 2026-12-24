/** Parses CSV with quoted cells. The delimiter is a comma, semicolon or tab, whichever the first line uses most. */
export function parseCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const firstLine = text.split('\n', 1)[0];
  const [delimiter] = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted && char !== undefined) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (char === '"' && !cell) {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === undefined) {
      row.push(cell.replace(/\r$/, ''));
      if (row.some(Boolean)) rows.push(row);
      [row, cell] = [[], ''];
    } else {
      cell += char;
    }
  }
  return rows;
}

export const MAX_ROWS = 1000; // ponytail: no virtual list. The rest of a larger CSV is a download away.

export type Table = { header: string[]; body: string[][]; count: number; numeric: boolean[] };

/** Reads the rows a reader sees, with the header above the right columns. */
export function readTable(source: string): Table {
  const [names = [], ...rows] = parseCsv(source);
  const body = rows.slice(0, MAX_ROWS);
  // Rows can be wider than the header. When all of them are, the first column is an index without a name, as pandas reads it.
  const unnamed = Array<string>(Math.max(0, ...body.map((row) => row.length - names.length))).fill('');
  const indexed = body.every((row) => row.length > names.length && row.at(-1));
  const header = indexed ? [...unnamed, ...names] : [...names, ...unnamed];
  const numeric = header.map((_, column) => body.every((row) => /^\s*-?[\d.,]*\s*%?\s*$/.test(row[column] ?? '')));
  return { header, body, count: rows.length, numeric };
}
