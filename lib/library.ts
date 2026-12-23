import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { errorMessage, getFile } from './api';
import { readTable, type Table } from './csv';
import { fileKind } from './files';

/** A PDF brings the components that draw it, so they are there without a loading step of their own. */
export type Content = { kind: 'pdf'; pdf: PDFDocumentProxy; view: typeof import('@/components/pdf-view') } | { kind: 'csv'; table: Table } | { kind: 'text'; text: string } | { kind: 'none' };

// ponytail: whole files, kept for the visit. Let the backend make thumbnails if libraries get large.
const contents = new Map<string, Promise<Content>>();

/** Goes up when a file is forgotten, so what is on screen reads it again. */
let version = 0;
const watchers = new Set<() => void>();
const watch = (onChange: () => void) => {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
};

async function read(name: string, source?: Blob): Promise<Content> {
  const kind = fileKind(name);
  if (kind !== 'pdf' && kind !== 'csv' && kind !== 'text') return { kind: 'none' };
  const blob = source ?? (await getFile(name));
  if (kind === 'pdf') {
    const view = await import('@/components/pdf-view');
    return { kind, view, pdf: await view.openPdf(await blob.arrayBuffer()) };
  }
  const text = (await blob.text()).replace(/\r\n?/g, '\n');
  return kind === 'csv' ? { kind, table: readTable(text) } : { kind, text };
}

/** The content of a file, which is fetched and parsed once. */
export function readFile(name: string, source?: Blob): Promise<Content> {
  let content = contents.get(name);
  if (!content) {
    content = read(name, source);
    contents.set(name, content);
    // The next attempt starts over.
    content.catch(() => contents.delete(name));
  }
  return content;
}

/** For a file that was deleted or replaced. */
export function forgetFile(name: string) {
  // ponytail: an old PDF stays in memory for the visit. Destroying it breaks the pages that still show it.
  contents.delete(name);
  version++;
  watchers.forEach((onChange) => onChange());
}

export function useContent(name: string): { content?: Content; error?: string } {
  const [result, setResult] = useState<{ name: string; content?: Content; error?: string }>({ name });
  const read = useSyncExternalStore(watch, () => version, () => version);
  useEffect(() => {
    let current = true;
    readFile(name).then(
      (content) => current && setResult({ name, content }),
      (error) => current && setResult({ name, error: errorMessage(error) }),
    );
    return () => {
      current = false;
    };
  }, [name, read]);
  return result.name === name ? result : {};
}
