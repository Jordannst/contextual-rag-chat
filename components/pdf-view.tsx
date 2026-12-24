'use client';

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
// The legacy build also runs in browsers that are a few versions behind.
import { getDocument, GlobalWorkerOptions, PDFWorker, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { findEvidence, joinPassages, joinPdfText, splitSentences, type Span } from '@/lib/evidence';
import { land, pull } from '@/lib/fly';
import { EvidenceStatus, type CitedClaim } from './evidence';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();

// Copied to public/pdfjs by the copy:pdfjs script. Needed for scans, Asian fonts and fonts that are not embedded.
const ASSETS = {
  wasmUrl: '/pdfjs/wasm/',
  cMapUrl: '/pdfjs/cmaps/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  iccUrl: '/pdfjs/iccs/',
};
const SWEEP = 500;

/** One worker for all files. */
let worker: PDFWorker | undefined;

export const openPdf = (data: ArrayBuffer) => getDocument({ data, worker: (worker ??= new PDFWorker()), ...ASSETS }).promise;

const getPages = (pdf: PDFDocumentProxy) => Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));

/** A highlighted line, as fractions of the page. */
type Line = { left: number; top: number; right: number; bottom: number };
type Highlight = { id: string; page: number; lines: Line[]; quote: string; first: boolean };
type PageText = Awaited<ReturnType<typeof extractText>>;

async function extractText(page: PDFPageProxy) {
  const content = await page.getTextContent();
  const items = content.items.filter((item) => 'str' in item);
  return { items, styles: content.styles, ...joinPdfText(items) };
}

const pageTexts = new WeakMap<PDFPageProxy, Promise<PageText>>();
function readPage(page: PDFPageProxy) {
  const text = pageTexts.get(page) ?? extractText(page);
  pageTexts.set(page, text);
  return text;
}

/** The passages behind a claim, one entry for each page that has any. */
async function locate(pages: PDFPageProxy[], { id, claim }: CitedClaim): Promise<Highlight[]> {
  const texts = await Promise.all(pages.map(readPage));
  const sentences = texts.flatMap(({ text }, page) => splitSentences(text).map((span) => ({ ...span, page })));
  const passages = joinPassages(sentences, findEvidence(sentences.map(({ page, start, end }) => texts[page].text.slice(start, end)), claim));
  return texts.flatMap((text, page) => {
    const lines = passages.filter((passage) => passage.page === page).flatMap((passage) => measureLines(pages[page], text, passage));
    if (!lines.length) return [];
    const quote = passages.filter((passage) => passage.page === page).map(({ start, end }) => text.text.slice(start, end)).join(' ');
    return { id, page, lines, quote, first: passages[0].page === page };
  });
}

function measureLines(page: PDFPageProxy, { items, starts, styles }: PageText, span: Span): Line[] {
  const viewport = page.getViewport({ scale: 1 });
  const pen = document.createElement('canvas').getContext('2d');
  const lines: Line[] = [];

  items.forEach(({ str, transform, width, fontName }, index) => {
    const from = Math.max(span.start - starts[index], 0);
    const to = Math.min(span.end - starts[index], str.trimEnd().length);
    if (from >= to || !pen) return;
    const { fontFamily, ascent, descent } = styles[fontName];
    // The substitute font gives the proportions, the PDF gives the real width.
    pen.font = `100px ${fontFamily}`;
    const at = (end: number) => (pen.measureText(str.slice(0, end)).width / pen.measureText(str).width) * width;
    const [a, b, c, d, x, y] = transform;
    const along = Math.hypot(a, b);
    const corner = (distance: number, height: number) =>
      viewport.convertToViewportPoint(x + (a / along) * distance + c * height, y + (b / along) * distance + d * height);
    const [x1, y1] = corner(at(from), ascent || 0.9);
    const [x2, y2] = corner(at(to), descent || -0.25);
    const line = {
      left: Math.min(x1, x2) / viewport.width - 0.003,
      right: Math.max(x1, x2) / viewport.width + 0.003,
      top: Math.min(y1, y2) / viewport.height,
      bottom: Math.max(y1, y2) / viewport.height,
    };
    const previous = lines.at(-1);
    const middle = previous ? (previous.top + previous.bottom) / 2 : 0;
    if (previous && line.top < middle && line.bottom > middle) {
      previous.left = Math.min(previous.left, line.left);
      previous.right = Math.max(previous.right, line.right);
      previous.top = Math.min(previous.top, line.top);
      previous.bottom = Math.max(previous.bottom, line.bottom);
    } else {
      lines.push(line);
    }
  });
  return lines;
}

/** The rows of the page that hold the evidence. */
const reach = (lines: Line[]) => ({ top: Math.min(...lines.map(({ top }) => top)), bottom: Math.max(...lines.map(({ bottom }) => bottom)) });

function useWidth(element: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

const NO_PAGES: PDFPageProxy[] = [];

/** The pages of a file and the passages behind a citation. Undefined while they are looked up. */
function useEvidence(pdf: PDFDocumentProxy, id = '', claim = '') {
  const [loaded, setLoaded] = useState<{ pdf: PDFDocumentProxy; pages: PDFPageProxy[] } | null>(null);
  const [result, setResult] = useState<{ id: string; pages: PDFPageProxy[]; highlights: Highlight[] } | null>(null);
  // A new version of the file can have fewer pages, so nothing of the old one may be used with it.
  const pages = loaded?.pdf === pdf ? loaded.pages : NO_PAGES;

  useEffect(() => {
    let current = true;
    getPages(pdf).then((pages) => current && setLoaded({ pdf, pages }), console.error);
    return () => {
      current = false;
    };
  }, [pdf]);

  useEffect(() => {
    if (!id || !pages.length) return;
    let current = true;
    locate(pages, { id, claim }).then(
      (highlights) => current && setResult({ id, pages, highlights }),
      () => current && setResult({ id, pages, highlights: [] }),
    );
    return () => {
      current = false;
    };
  }, [pages, id, claim]);

  return { pages, highlights: id && result?.id === id && result.pages === pages ? result.highlights : undefined };
}

type PdfViewProps = { pdf: PDFDocumentProxy; citation?: CitedClaim; onPlace: (place: string) => void };

export function PdfView({ pdf, citation, onPlace }: PdfViewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const arrived = useRef('');
  const painted = useRef<{ page: number; resolve: () => void }>(null);
  const pointer = useRef<[x: number, y: number]>(null);
  const available = useWidth(scroller);
  const { pages, highlights } = useEvidence(pdf, citation?.id, citation?.claim);
  const [current, setCurrent] = useState(0);
  // Fitted to a phone the text would be under 8 px, so there the page scrolls sideways instead.
  const width = available && (available < 480 ? 640 : Math.min(available, 920));
  const first = highlights?.find((highlight) => highlight.first);

  const track = () => {
    const view = scroller.current;
    if (!view) return;
    const hosts = [...view.querySelectorAll<HTMLElement>('[data-page]')];
    const index = Math.max(0, hosts.findLastIndex(({ offsetTop }) => offsetTop <= view.scrollTop + view.clientHeight / 2));
    setCurrent(index);
    onPlace(`Page ${index + 1} of ${pages.length}`);
  };

  useEffect(track, [pages, width, onPlace]);

  // A page that is still flying in does not wait for a viewer that was closed.
  useEffect(() => () => painted.current?.resolve(), []);

  // Goes to the evidence. A page that was picked up from the answer lands here.
  useEffect(() => {
    const view = scroller.current;
    const host = view?.querySelector<HTMLElement>(`[data-page="${first?.page}"]`);
    if (!first || !view || !host || arrived.current === first.id) return;
    const { top, bottom } = reach(first.lines);
    const [from, to] = [top, bottom].map((edge) => host.offsetTop + edge * host.offsetHeight - view.scrollTop);
    const left = host.offsetLeft + first.lines[0].left * host.offsetWidth - view.scrollLeft;
    const smooth = arrived.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    view.scrollBy({
      top: from > 40 && to < view.clientHeight - 40 ? 0 : (from + to - view.clientHeight) / 2,
      // On a phone the page is wider than the screen.
      left: left >= 0 && left < view.clientWidth / 2 ? 0 : left - 20,
      behavior: smooth ? 'smooth' : 'instant',
    });
    arrived.current = first.id;
    view.dataset.lamp = '';
    pointer.current = null;
    const paint = host.querySelector('canvas') ? undefined : new Promise<void>((resolve) => (painted.current = { page: first.page, resolve }));
    host.toggleAttribute('data-settled', land(host, view, paint));
  }, [first, width, pages]);

  const lampOff = () => delete scroller.current?.dataset.lamp;

  return (
    <>
      <EvidenceStatus found={highlights ? highlights.length > 0 : null} />
      <div className="flex min-h-0 flex-1">
        <div
          ref={scroller}
          data-document
          tabIndex={0}
          role="region"
          aria-label="Document content"
          onScroll={track}
          onPointerMove={({ clientX, clientY }) => {
            // The page often lands under a pointer that rests.
            const [x, y] = (pointer.current ??= [clientX, clientY]);
            if (Math.hypot(clientX - x, clientY - y) > 24) lampOff();
          }}
          onWheel={lampOff}
          onKeyDown={lampOff}
          className={`relative min-w-0 flex-1 space-y-4 overflow-auto p-4 focus-visible:-outline-offset-2 sm:pl-5 ${citation && !highlights ? 'invisible' : ''}`}
        >
          {width > 0 && pages.map((page, index) => (
            <PdfPage
              key={page.pageNumber}
              page={page}
              width={width}
              highlight={highlights?.find((highlight) => highlight.page === index)}
              onPainted={() => painted.current?.page === index && painted.current.resolve()}
            />
          ))}
        </div>
        <Rail
          count={pages.length}
          current={current}
          highlights={highlights}
          onOpen={(index) => scroller.current?.querySelector(`[data-page="${index}"]`)?.scrollIntoView({ behavior: 'smooth' })}
        />
      </div>
    </>
  );
}

type RailProps = { count: number; current: number; highlights?: Highlight[]; onOpen: (index: number) => void };

/** The whole file at a glance, with the evidence marked. For the mouse only: the keyboard scrolls the document itself. */
function Rail({ count, current, highlights = [], onOpen }: RailProps) {
  if (count < 2) return null;
  return (
    <div aria-hidden className={`flex w-10 shrink-0 flex-col items-start justify-center py-4 max-sm:hidden ${count > 30 ? 'gap-px' : 'gap-1.5'}`}>
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          tabIndex={-1}
          onClick={() => onOpen(index)}
          className={`relative h-[34px] min-h-0.5 w-6 shrink overflow-hidden rounded-[2px] bg-paper transition-opacity duration-300 hover:opacity-80 ${index === current ? '' : 'opacity-25'}`}
        >
          {highlights.filter(({ page }) => page === index).map(({ lines }) => {
            const { top, bottom } = reach(lines);
            return <span key={index} className="absolute inset-x-0 min-h-1 bg-evidence" style={{ top: `${top * 100}%`, height: `${(bottom - top) * 100}%` }} />;
          })}
        </button>
      ))}
    </div>
  );
}

type PdfStripProps = {
  name: string;
  pdf: PDFDocumentProxy;
  citation: CitedClaim;
  /** The answer was written just now, so the page comes out of its file. */
  fresh: boolean;
  children: (place: string, quote: string, view: React.ReactNode) => React.ReactNode;
};

/** The part of the page that holds the evidence. Nothing when no passage matches. */
export function PdfStrip({ name, pdf, citation, fresh, children }: PdfStripProps) {
  const { pages, highlights } = useEvidence(pdf, citation.id, citation.claim);
  const first = highlights?.find((highlight) => highlight.first);
  if (!first) return null;
  return children(`Page ${first.page + 1} of ${pages.length}`, first.quote, <Crop name={name} page={pages[first.page]} highlight={first} fresh={fresh} />);
}

function Crop({ name, page, highlight, fresh }: { name: string; page: PDFPageProxy; highlight: Highlight; fresh: boolean }) {
  const view = useRef<HTMLSpanElement>(null);
  const width = useWidth(view);
  const [painted, setPainted] = useState(false);
  const { top, bottom } = reach(highlight.lines);
  const { width: w, height: h } = page.getViewport({ scale: 1 });

  useLayoutEffect(() => {
    if (painted && fresh && view.current) pull(view.current, name);
  }, [painted, fresh, name]);

  return (
    // Clipped instead of hidden, so the whole page can show while it is on its way.
    <span ref={view} data-view className={`@container relative block h-[152px] origin-top-left contain-layout [clip-path:inset(0_round_7px)] ${painted ? (fresh ? '' : 'unroll') : 'opacity-0'}`}>
      {width > 0 && (
        // In units of the strip, so it is right as soon as the strip has another width.
        // The margins of the page fall outside. A narrow answer starts at the first word instead.
        <span
          className="absolute left-(--start) block w-[max(116cqw,600px)] @min-[518px]:-left-[8cqw]"
          style={{
            '--start': `${18 - Math.min(...highlight.lines.map(({ left }) => left)) * 600}px`,
            top: `calc(76px - ${((top + bottom) / 2) * (h / w)} * max(116cqw, 600px))`,
          } as CSSProperties}
        >
          <PdfPage page={page} width={Math.max(width * 1.16, 600)} highlight={highlight} wait={fresh ? 760 : 300} plain onPainted={() => setPainted(true)} />
        </span>
      )}
    </span>
  );
}

/** The first page, small. */
export function PdfCover({ pdf }: { pdf: PDFDocumentProxy }) {
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  useEffect(() => {
    let current = true;
    pdf.getPage(1).then((loaded) => current && setPage(loaded), console.error);
    return () => {
      current = false;
    };
  }, [pdf]);
  return page && <PdfPage page={page} width={256} plain />;
}

type PdfPageProps = {
  page: PDFPageProxy;
  width: number;
  highlight?: Highlight;
  /** Milliseconds until the highlighter starts. */
  wait?: number;
  /** A picture only, without text to select. It fills the place it is in, and `width` is how sharp it is. */
  plain?: boolean;
  onPainted?: () => void;
};

function PdfPage({ page, width, highlight, wait = 300, plain, onPainted }: PdfPageProps) {
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const report = useRef(onPainted);
  const [near, setNear] = useState(false);
  const [painted, setPainted] = useState(false);
  const size = useMemo(() => page.getViewport({ scale: 1 }), [page]);
  const scale = width / size.width;

  useEffect(() => {
    report.current = onPainted;
  });

  // Only pages close to the viewport hold a canvas.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: element.closest('[data-document]'),
      rootMargin: '100% 0px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    if (!near) {
      // Zero size hands the memory back now instead of at the next garbage collection.
      for (const canvas of element.querySelectorAll('canvas')) canvas.width = 0;
      element.replaceChildren();
      return;
    }
    const canvas = document.createElement('canvas');
    // At least twice the size, so small print stays sharp on standard screens and when zoomed in.
    const viewport = page.getViewport({ scale: scale * Math.max(2, devicePixelRatio) });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    // White paper takes on the warmer color behind it. Drawn again at another size, the page does not blink.
    canvas.className = `${element.firstChild ? '' : 'appear '}block size-full mix-blend-multiply`;
    const painting = page.render({ canvas, viewport });

    let current = true;
    const paint = async () => {
      const container = document.createElement('div');
      container.className = 'textLayer';
      const layer = plain || new TextLayer({ textContentSource: page.streamTextContent(), container, viewport: page.getViewport({ scale }) });
      await Promise.all([painting.promise, layer !== true && layer.render()]);
      if (!current) return;
      element.replaceChildren(canvas, ...(plain ? [] : [container]));
      setPainted(true);
      report.current?.();
    };
    paint().catch((reason) => {
      if (current) console.error('Could not draw the page', reason);
    });
    return () => {
      current = false;
      painting.cancel();
    };
  }, [near, page, scale, plain]);

  const lines = painted && highlight ? highlight.lines : [];
  const sweepWidth = lines.reduce((sum, { left, right }) => sum + right - left, 0);
  const { top, bottom } = reach(highlight?.lines ?? []);
  const shade = highlight
    ? `linear-gradient(var(--shade) ${top * 100 - 17}%, transparent ${top * 100 - 4}% ${bottom * 100 + 4}%, var(--shade) ${bottom * 100 + 17}%)`
    : 'var(--shade)';
  return (
    <div
      ref={host}
      data-page={page.pageNumber - 1}
      className="relative isolate mx-auto overflow-hidden rounded-[2px] bg-paper"
      style={{ ...(!plain && { width }), aspectRatio: size.width / size.height, '--total-scale-factor': scale } as CSSProperties}
    >
      <div ref={surface} className="absolute inset-0" />
      {lines.map(({ left, top, right, bottom }, index) => {
        const before = lines.slice(0, index).reduce((sum, line) => sum + line.right - line.left, 0);
        return (
          <span
            key={`${highlight?.id}:${index}`}
            className="evidence-line"
            style={{
              left: `${left * 100}%`,
              top: `${top * 100}%`,
              width: `${(right - left) * 100}%`,
              height: `${(bottom - top) * 100}%`,
              animationDelay: `${wait + (before / sweepWidth) * SWEEP}ms`,
              animationDuration: `${((right - left) / sweepWidth) * SWEEP}ms`,
            }}
          />
        );
      })}
      <div className="page-shade" style={{ background: shade }} />
    </div>
  );
}
