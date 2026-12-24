'use client';

import { Fragment, useMemo, type ReactNode, type Ref } from 'react';
import type { Table } from '@/lib/csv';
import { findEvidence, joinPassages, splitSentences, type Span } from '@/lib/evidence';
import { fileKind } from '@/lib/files';
import { useContent } from '@/lib/library';
import type { CitedClaim } from './evidence';
import { FileGlyph } from './ui';

export function findPassages(source: string, claim = ''): Span[] {
  if (!claim) return [];
  // Hard-wrapped lines belong to one sentence. Same length, so positions still fit the source.
  const text = source.replace(/(?<=[^\n]{60})\n(?=\S)/g, ' ');
  const sentences = splitSentences(text);
  return joinPassages(sentences, findEvidence(sentences.map(({ start, end }) => text.slice(start, end)), claim));
}

export const findRows = ({ body }: Table, claim = '') => (claim ? findEvidence(body.map((row) => row.join(' ')), claim) : []);

type PaperTextProps = { text: string; passages: Span[]; from?: number; to?: number; mark?: Ref<HTMLElement> };

export function PaperText({ text, passages, from = 0, to = text.length, mark }: PaperTextProps) {
  return (
    <>
      {passages.map(({ start, end }, index) => (
        <Fragment key={start}>
          {text.slice(passages[index - 1]?.end ?? from, start)}
          <mark ref={index ? undefined : mark} className="evidence-text">{text.slice(start, end)}</mark>
        </Fragment>
      ))}
      {text.slice(passages.at(-1)?.end ?? from, to)}
    </>
  );
}

/** Spaces out the thousands for the eye. Copied text stays as it is in the file. */
const groupDigits = (cell = '') =>
  /^-?[1-9]\d{4,}$/.test(cell)
    ? cell.split(/(?<=\d)(?=(?:\d{3})+$)/).map((digits, index) => <span key={index} className={index ? 'ml-[0.24em]' : ''}>{digits}</span>)
    : cell;

type PaperTableProps = { table: Table; rows?: number[]; found?: number[]; mark?: Ref<HTMLTableRowElement> };

/** All sizes follow the font size, so the same table fits a panel and a small sheet. */
export function PaperTable({ table: { header, body, numeric }, rows = [...body.keys()], found = [], mark }: PaperTableProps) {
  const cell = (column: number) => `border-b border-paper-line px-[1.1em] py-[0.72em] whitespace-nowrap ${numeric[column] ? 'text-right tabular-nums' : 'text-left'}`;
  return (
    <table className="w-full border-separate border-spacing-0">
      <thead>
        <tr>{header.map((name, column) => <th key={column} scope="col" className={`sticky top-0 bg-paper font-semibold ${cell(column)}`}>{name}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((index) => (
          <tr key={index} ref={index === found[0] ? mark : undefined} className={found.includes(index) ? 'evidence-text' : ''}>
            {header.map((_, column) => <td key={column} className={cell(column)}>{numeric[column] ? groupDigits(body[index][column]) : body[index][column]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const COVERS = { doc: 'bg-file-doc', sheet: 'bg-file-sheet', other: '', pdf: '', csv: '', text: '' };

/** What a file looks like from a distance: its first page, or a cover with its name when it has no preview. */
export function Cover({ name }: { name: string }) {
  const { content } = useContent(name);
  if (content?.kind === 'pdf') return <content.view.PdfCover pdf={content.pdf} />;
  if (content?.kind === 'csv') return <span className="appear block text-[6.5px]"><PaperTable table={content.table} rows={[...content.table.body.keys()].slice(0, 14)} /></span>;
  if (content?.kind === 'text') return <span className="appear block p-3 text-[5.5px] leading-[1.7] whitespace-pre-wrap">{content.text.slice(0, 1200)}</span>;
  if (!content) return null;
  const dot = name.lastIndexOf('.');
  return (
    <span className={`flex h-full flex-col justify-between p-[10%] ${COVERS[fileKind(name)]}`}>
      <span className="text-[calc(var(--sheet)*0.128)] leading-[1.12] font-[660] tracking-[-0.02em] [overflow-wrap:anywhere]">{name.slice(0, dot).replace(/[_-]+/g, ' ')}</span>
      <span className="text-[calc(var(--sheet)*0.075)] font-semibold uppercase">{name.slice(dot + 1)}</span>
    </span>
  );
}

type EvidenceStripProps = {
  name: string;
  citation: CitedClaim;
  active: boolean;
  /** The answer was written just now, not opened from an earlier visit. */
  fresh: boolean;
  onOpen: (name: string, trigger: HTMLElement, citation: CitedClaim) => void;
};

/** The passage behind an answer, cut out of the file itself. Nothing when no passage matches. */
export function EvidenceStrip({ name, citation, active, fresh, onOpen }: EvidenceStripProps) {
  const { content } = useContent(name);
  const { id, claim } = citation;
  const passages = useMemo(() => (content?.kind === 'text' ? findPassages(content.text, claim) : []), [content, claim]);
  const rows = useMemo(() => (content?.kind === 'csv' ? findRows(content.table, claim).slice(0, 3) : []), [content, claim]);

  const frame = (place: string, quote: string, view: ReactNode) => (
    <figure data-strip={id} data-glide className="group relative mt-6">
      <div aria-hidden className={`rounded-[7px] bg-well text-on-paper ${active ? '*:opacity-10' : ''}`}>{view}</div>
      <figcaption className="mt-2.5 flex items-center gap-2 text-muted">
        <FileGlyph name={name} />
        <span className="truncate font-medium text-ink">{name}</span>
        <span className="shrink-0">{place}</span>
        <span className="sr-only">{quote}</span>
        <button
          type="button"
          aria-label={`${active ? 'Close' : 'Open'} ${name}, ${place}`}
          onClick={(event) => onOpen(name, event.currentTarget, citation)}
          className="ml-auto shrink-0 font-medium transition-colors group-hover:text-ink after:absolute after:inset-0 after:rounded-[7px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-ink"
        >
          {active ? 'Close page' : 'Open page'}
        </button>
      </figcaption>
    </figure>
  );

  if (content?.kind === 'pdf') return <content.view.PdfStrip name={name} pdf={content.pdf} citation={citation} fresh={fresh}>{frame}</content.view.PdfStrip>;
  if (content?.kind === 'csv' && rows.length) {
    const place = rows.length > 1 ? `${rows.length} rows` : `Row ${rows[0] + 1} of ${content.table.count}`;
    return frame(place, rows.map((row) => content.table.body[row].join(', ')).join('; '), <div className="unroll overflow-hidden rounded-[7px] bg-paper text-[15px]"><PaperTable table={content.table} rows={rows} found={rows} /></div>);
  }
  if (content?.kind === 'text' && passages.length) {
    const [{ start, end }] = passages;
    const [from, to] = [content.text.lastIndexOf('\n', start) + 1, end + 160];
    return frame('', content.text.slice(start, end), <p className="unroll line-clamp-5 rounded-[7px] bg-paper px-6 py-5 text-[15px] leading-relaxed"><PaperText text={content.text} passages={passages.slice(0, 1)} from={from} to={to} /></p>);
  }
  return null;
}
