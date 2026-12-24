// Adds pipe tables to react-markdown, which only knows CommonMark. The backend analyzes spreadsheets, so answers contain them.
// ponytail: only tables, and an escaped pipe (\|) still starts a new cell. Use remark-gfm if more of GFM is needed.

export type Node = { type: string; value?: string; children?: Node[]; align?: (string | null)[] };
type Cell = Node[];

const DIVIDER = /^\s*(:?)-+(:?)\s*$/;
const text = (value: string): Node => ({ type: 'text', value });
const isBlank = (cell: Cell) => cell.every(({ value }) => value?.trim() === '');
const isDivider = (row: Cell[]) => row.every(([node, ...rest]) => !rest.length && DIVIDER.test(node?.value ?? ''));

/** Splits a paragraph into lines of cells. */
function readRows({ children = [] }: Node): Cell[][] {
  const rows: Cell[][] = [[[]]];
  for (const child of children) {
    // Bold text, code and links stay whole. Only plain text holds separators.
    const pieces = child.type === 'text' ? (child.value ?? '').split(/(\n|\|)/).filter(Boolean).map(text) : [child];
    for (const piece of pieces) {
      if (piece.value === '\n' || piece.type === 'break') rows.push([[]]);
      else if (piece.value === '|' && piece.type === 'text') rows.at(-1)?.push([]);
      else rows.at(-1)?.at(-1)?.push(piece);
    }
  }
  return rows;
}

/** Drops the empty cells outside the first and the last pipe. */
const trim = (row: Cell[]) => row.slice(row.length > 1 && isBlank(row[0]) ? 1 : 0, row.length > 1 && isBlank(row[row.length - 1]) ? -1 : undefined);

function convert(paragraph: Node): Node[] {
  const lines = readRows(paragraph);
  const rows = lines.map(trim);
  const divider = lines.findIndex((line, index) => index > 0 && line.length > 1 && isDivider(rows[index]) && rows[index].length === rows[index - 1].length);
  if (divider < 0) return [paragraph];

  const align = rows[divider].map(([node]) => {
    const [, left, right] = DIVIDER.exec(node.value ?? '') ?? [];
    return right ? (left ? 'center' : 'right') : null;
  });
  const table: Node = {
    type: 'table',
    align,
    children: [rows[divider - 1], ...rows.slice(divider + 1)].map((row) => ({
      type: 'tableRow',
      children: row.map((children) => ({ type: 'tableCell', children })),
    })),
  };
  // Text right above the table, without a blank line in between, stays a paragraph.
  const above = lines.slice(0, divider - 1).flatMap((line) => [...line.flatMap((cell, index) => (index ? [text('|'), ...cell] : cell)), text('\n')]);
  return above.length ? [{ type: 'paragraph', children: above }, table] : [table];
}

/** Remark plugin. */
export function remarkTable() {
  return function walk(node: Node) {
    node.children = node.children?.flatMap((child) => {
      if (child.type === 'paragraph') return convert(child);
      if (child.children) walk(child);
      return [child];
    });
  };
}
