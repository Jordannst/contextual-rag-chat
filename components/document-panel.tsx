'use client';

import { motion } from 'framer-motion';
import { Download, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MAX_ROWS, type Table } from '@/lib/csv';
import { useContent } from '@/lib/library';
import { EvidenceStatus, revealEvidence, type CitedClaim } from './evidence';
import { findPassages, findRows, PaperTable, PaperText } from './paper';
import { Button, FileGlyph, FileName, IconButton } from './ui';

export type OpenDocument = { name: string; citation?: CitedClaim };

type DocumentPanelProps = {
  document: OpenDocument;
  onClose: () => void;
  onDownload: (name: string) => void;
};

export function DocumentPanel({ document, onClose, onDownload }: DocumentPanelProps) {
  const { name, citation } = document;
  const panel = useRef<HTMLElement>(null);
  const [place, setPlace] = useState('');

  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  return (
    // Beside the chat from 1280 px, where the page keeps this width free. On top of it below that.
    <motion.section
      ref={panel}
      tabIndex={-1}
      aria-label={`Document: ${name}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-20 flex flex-col bg-well outline-none xl:left-auto xl:w-[44vw] xl:border-l xl:border-line"
    >
      <header className="flex h-14 shrink-0 items-center gap-2.5 pr-3 pl-5">
        <FileGlyph name={name} />
        {/* Below 1280 px this is the only heading left on the page. */}
        <h1 aria-label={name} className="flex min-w-0 font-semibold"><FileName name={name} /></h1>
        <p key={name} className="min-w-0 flex-1 truncate text-muted">{place}</p>
        <IconButton label="Download document" onClick={() => onDownload(name)}>
          <Download size={18} />
        </IconButton>
        <IconButton label="Close document" onClick={onClose}>
          <X size={19} />
        </IconButton>
      </header>
      <DocumentBody key={name} name={name} citation={citation} onPlace={setPlace} onDownload={onDownload} />
    </motion.section>
  );
}

type BodyProps = OpenDocument & { onPlace: (place: string) => void; onDownload: (name: string) => void };

function DocumentBody({ name, citation, onPlace, onDownload }: BodyProps) {
  const { content, error } = useContent(name);
  useEffect(() => () => onPlace(''), [onPlace]);

  if (error || content?.kind === 'none') {
    return (
      <div role={error ? 'alert' : undefined} className="grid flex-1 place-items-center p-8 text-center">
        <div className="max-w-80">
          <p className="text-base font-semibold">{error ? 'This file could not be opened' : 'No preview for this file type'}</p>
          <p className="mt-1.5 text-[15px] text-muted [overflow-wrap:anywhere]">{error || 'Download the file to read it. You can still ask questions about it.'}</p>
          {!error && <Button className="mt-5" onClick={() => onDownload(name)}><Download size={16} />Download</Button>}
        </div>
      </div>
    );
  }
  if (!content) return <p role="status" className="appear flex-1 p-8 text-center text-muted [animation-delay:300ms]!">Opening document</p>;
  if (content.kind === 'pdf') return <content.view.PdfView pdf={content.pdf} citation={citation} onPlace={onPlace} />;
  return content.kind === 'csv' ? <CsvView table={content.table} citation={citation} /> : <TextView text={content.text} citation={citation} />;
}

function Desk({ found, children }: { found: boolean | null; children: ReactNode }) {
  return (
    <>
      <EvidenceStatus found={found} />
      <div data-document tabIndex={0} role="region" aria-label="Document content" className="flex-1 overflow-auto p-4 focus-visible:-outline-offset-2 sm:px-5">
        <div className="rise mx-auto w-fit min-w-full rounded-[3px] bg-paper text-on-paper">{children}</div>
      </div>
    </>
  );
}

function TextView({ text, citation }: { text: string; citation?: CitedClaim }) {
  const mark = useRef<HTMLElement>(null);
  const passages = useMemo(() => findPassages(text, citation?.claim), [text, citation]);
  useEffect(() => revealEvidence(mark.current), [passages]);
  return (
    <Desk found={citation ? passages.length > 0 : null}>
      <div key={citation?.id} className="w-0 min-w-full px-7 py-8 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] sm:px-10 sm:py-11">
        <PaperText text={text} passages={passages} mark={mark} />
      </div>
    </Desk>
  );
}

function CsvView({ table, citation }: { table: Table; citation?: CitedClaim }) {
  const mark = useRef<HTMLTableRowElement>(null);
  const found = useMemo(() => findRows(table, citation?.claim), [table, citation]);
  useEffect(() => revealEvidence(mark.current), [found]);
  return (
    <Desk found={citation ? found.length > 0 : null}>
      <div key={citation?.id} className="px-2 py-1 text-[15px]"><PaperTable table={table} found={found} mark={mark} /></div>
      {table.count > MAX_ROWS && <p className="px-6 py-4 text-on-paper-muted">Showing the first {MAX_ROWS} of {table.count} rows. Download the file to see the rest.</p>}
    </Desk>
  );
}
