'use client';

import { Check, CircleAlert, Copy, RotateCcw } from 'lucide-react';
import { createContext, memo, useContext, useEffect, useRef, useState, type ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import { extractCitations, type Citation } from '@/lib/evidence';
import { countFiles } from '@/lib/files';
import type { TextPlace } from '@/lib/fly';
import { remarkTable } from '@/lib/markdown-table';
import type { CitedClaim } from './evidence';
import { EvidenceStrip } from './paper';
import { SuggestedQuestions } from './start-screen';
import { Button, FileGlyph, FileName, IconButton } from './ui';

export type Message = {
  id: string;
  role: 'user' | 'model';
  text: string;
  /** Files the question was limited to. Undefined for stored chats, which do not keep it. */
  scope?: string[];
  charts?: string[];
  /** Files the backend found for the question. Known before the first word of the answer. */
  sources?: string[];
  /** The sources were read by the data analysis, which does not cite them in the text. */
  analysis?: boolean;
  error?: string;
};

export type OpenSource = (name: string, trigger: HTMLElement, citation: CitedClaim) => void;

type ConversationProps = {
  messages: Message[];
  answering: boolean;
  documents: string[];
  suggestions: string[];
  /** Id of the citation whose document is open. */
  activeCitation?: string;
  onOpenSource: OpenSource;
  onRegenerate: () => void;
  onAsk: (question: string, from: TextPlace) => void;
};

export function Conversation({ messages, answering, documents, suggestions, activeCitation, onOpenSource, onRegenerate, onAsk }: ConversationProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);

  const latest = messages[messages.length - 1];
  // Only questions asked in this visit know their scope.
  const asked = messages.findLast(({ role }) => role === 'user')?.scope !== undefined;
  const finished = !answering && latest.role === 'model' && !latest.error;
  const followUps = finished && !latest.charts ? suggestions.filter((question) => !messages.some(({ text }) => text === question)).slice(0, 2) : [];

  const turns: Message[][] = [];
  for (const message of messages) {
    if (message.role === 'user' || !turns.length) turns.push([message]);
    else turns[turns.length - 1].push(message);
  }

  // Stay at the end while the answer grows, unless the reader has scrolled up.
  useEffect(() => {
    const follow = () => {
      // Instant, because an answer that keeps growing would restart a smooth scroll before it arrives.
      if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'instant' });
    };
    const observer = new ResizeObserver(follow);
    if (scroller.current) observer.observe(scroller.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  // The last turn fills the screen, so its end is also where the new question sits at the top.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // A smooth scroll turns following on when it reaches the end. Before that, following would cut it short.
    following.current = !asked || el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    el.scrollTo({ top: el.scrollHeight, behavior: asked ? 'auto' : 'instant' });
  }, [latest.id, asked]);

  return (
    <div
      ref={scroller}
      data-glide="scroller"
      tabIndex={0}
      role="region"
      aria-labelledby="conversation-heading"
      onScroll={({ currentTarget: el }) => {
        // The answer may have grown since our own scroll, so only moving up means the reader left the end.
        const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (gap < 8) following.current = true;
        else if (el.scrollTop < lastTop.current) following.current = false;
        // On the way down close is enough, because the end keeps moving.
        else if (gap < 120) following.current = true;
        lastTop.current = el.scrollTop;
      }}
      // The text fades out at the top, and behind the question box with the files in it.
      className="absolute inset-0 overflow-y-auto [mask-image:linear-gradient(to_top,transparent_calc(var(--dock)+6px),black_calc(var(--dock)+64px)_calc(100%-36px),transparent)] [container-type:size] focus-visible:-outline-offset-2 motion-safe:scroll-smooth"
    >
      <h1 id="conversation-heading" className="sr-only">Conversation</h1>
      <p role="status" className="sr-only">{finished && asked ? 'Answer ready' : ''}</p>
      <div ref={content} className="mx-auto w-full max-w-[712px] px-4 sm:px-6">
        {turns.map((turn, index) => (
          <section key={turn[0].id} className="pt-7 pb-10 last:min-h-[100cqh] last:pb-[calc(var(--dock)+56px)] lg:pt-14">
            {turn.map((message) =>
              message.role === 'user' ? (
                <h2
                  key={message.id}
                  data-question
                  data-glide
                  className={`w-fit whitespace-pre-wrap [overflow-wrap:anywhere] ${
                    message.text.length > 160 ? 'text-lg leading-normal font-medium' : 'text-[24px] leading-[1.3] font-[640] tracking-[-0.018em] text-balance [font-stretch:106%] sm:text-[28px]'
                  }`}
                >
                  {message.text}
                </h2>
              ) : (
                <Answer
                  key={message.id}
                  message={message}
                  busy={message === latest && answering}
                  searched={turn[0].scope?.length || documents.length}
                  documents={documents}
                  activeCitation={activeCitation}
                  onOpenSource={onOpenSource}
                  onRegenerate={message === latest && !answering ? onRegenerate : undefined}
                />
              ),
            )}
            {index === turns.length - 1 && !answering && latest.role === 'user' && (
              <div role="status" className="appear mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-48 flex-1 text-muted">No answer was saved yet. If it is still being written, it will appear here.</p>
                <Button variant="secondary" onClick={onRegenerate}>Try again</Button>
              </div>
            )}
            {index === turns.length - 1 && <SuggestedQuestions questions={followUps} onAsk={onAsk} className={`${AFTER_PROOF} mt-3 -ml-4`} />}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Comes in once the passage above it has been found and pulled out, so nothing visible is pushed down. */
const AFTER_PROOF = 'appear [animation-delay:900ms]!';

/** Closes bold text that is still being written, so its asterisks do not flash by. */
const closeBold = (text: string) => {
  const written = text.replace(/\*+$/, '');
  return written.split('**').length % 2 ? written : `${written.trimEnd()}**`;
};

type AnswerContext = { messageId: string; citations: Citation[]; activeCitation?: string; onOpenSource: OpenSource };
const CitationContext = createContext<AnswerContext | null>(null);

type AnswerProps = {
  message: Message;
  busy: boolean;
  /** How many files the question looks through. */
  searched: number;
  documents: string[];
  activeCitation?: string;
  onOpenSource: OpenSource;
  onRegenerate?: () => void;
};

const Answer = memo(function Answer({ message, busy, searched, documents, activeCitation, onOpenSource, onRegenerate }: AnswerProps) {
  const { id, text, sources = [], analysis, error } = message;
  const [fresh] = useState(busy);
  // Charts come last in the stream. Shown together with their source, so the page settles once.
  const charts = busy ? [] : (message.charts ?? []);
  const { markdown, citations } = extractCitations(busy ? closeBold(text) : text, documents);
  const uncited = busy || !analysis ? [] : sources.filter((name) => !citations.some(({ file }) => file === name));
  // A chart is a picture of its rows already.
  const proofs = busy || charts.length ? [] : citations.filter(({ file }, index) => citations.findIndex((other) => other.file === file) === index).slice(0, 2);

  if (busy && !text) {
    const reading = sources.length === 1 ? sources[0] : countFiles(sources.length);
    return (
      // Waits for the question, which is still on its way up.
      <div role="status" className="appear mt-5 text-[17px] text-muted [animation-delay:420ms]!">
        <p className="breathe">{sources.length ? `Reading ${reading}` : `Searching ${countFiles(searched)}`}</p>
      </div>
    );
  }

  return (
    <CitationContext value={{ messageId: id, citations, activeCitation, onOpenSource }}>
      <article aria-label="Answer" className="mt-5" aria-busy={busy}>
        {text && (
          <div className="answer">
            <ReactMarkdown components={MARKDOWN} remarkPlugins={[remarkTable]}>{markdown}</ReactMarkdown>
          </div>
        )}
        {charts.map((chart, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- base64 PNG from the backend, nothing to optimize
          <img
            key={index}
            data-glide="scale"
            src={`data:image/png;base64,${chart}`}
            alt={`Chart generated from ${sources.join(', ') || 'your data'}`}
            className="grow mt-6 h-auto max-h-[max(240px,41cqh)] w-auto max-w-full"
          />
        ))}
        {proofs.map(({ file, claim }) => {
          const citation = { id: `${id}:${citations.findIndex((other) => other.file === file)}`, claim };
          return <EvidenceStrip key={file} name={file} citation={citation} active={activeCitation === citation.id} fresh={fresh} onOpen={onOpenSource} />;
        })}
        {error && (
          <div role="alert" data-glide className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-danger-tint px-4 py-3 text-[15px] first:mt-0">
            <CircleAlert size={18} className="text-danger-text" />
            <div className="min-w-48 flex-1">
              <p className="font-semibold">This answer could not be finished.</p>
              <p className="text-muted [overflow-wrap:anywhere]">{error}</p>
            </div>
            {onRegenerate && <Button variant="secondary" onClick={onRegenerate}>Try again</Button>}
          </div>
        )}
        {!busy && !error && (
          <div data-glide className={`${AFTER_PROOF} mt-3 -ml-2 flex items-center`}>
            {uncited.length > 0 && (
              <p className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pl-2 text-muted">
                From
                {uncited.map((name, index) => <SourceChip key={name} name={name} id={`${id}:source:${index}`} claim={text} />)}
              </p>
            )}
            <CopyButton text={text} />
            {onRegenerate && (
              <IconButton label="Regenerate answer" onClick={onRegenerate}>
                <RotateCcw size={16} />
              </IconButton>
            )}
          </div>
        )}
      </article>
    </CitationContext>
  );
});

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      label={copied ? 'Copied' : 'Copy answer'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // The browser blocked the clipboard. The icon not changing is the feedback.
        }
      }}
    >
      {copied ? <Check size={16} className="text-ink" /> : <Copy size={16} />}
    </IconButton>
  );
}

// Defined once so chips keep their identity, and focus, while the answer streams in.
const MARKDOWN = { code: InlineCode, a: ExternalLink, img: ImageText, pre: CodeBlock, table: Table };

function InlineCode({ children }: ComponentProps<'code'>) {
  const context = useContext(CitationContext);
  const index = /^cite:(\d+)$/.exec(String(children))?.[1];
  const citation = index && context?.citations[Number(index)];
  if (!citation) return <code>{children}</code>;
  return <SourceChip name={citation.file} id={`${context.messageId}:${index}`} claim={citation.claim} />;
}

function ExternalLink({ href, children }: ComponentProps<'a'>) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}

/** Loading an image would let text planted in a document send data to another site. Charts do not come through here. */
function ImageText({ alt }: ComponentProps<'img'>) {
  return alt || 'Image';
}

// These two scroll sideways, which the keyboard can only do when they take the focus.
function CodeBlock({ children }: ComponentProps<'pre'>) {
  return <pre tabIndex={0}>{children}</pre>;
}

function Table({ children }: ComponentProps<'table'>) {
  return <div role="region" aria-label="Table" tabIndex={0} className="table-scroll"><table>{children}</table></div>;
}

function SourceChip({ name, id, claim }: { name: string; id: string; claim: string }) {
  const context = useContext(CitationContext);
  const active = context?.activeCitation === id;
  return (
    <button
      type="button"
      data-glide
      aria-label={`Open source ${name}`}
      aria-current={active || undefined}
      title={`Open ${name}`}
      onClick={(event) => context?.onOpenSource(name, event.currentTarget, { id, claim })}
      className={`relative inline-flex max-w-full items-center gap-1.5 rounded-[6px] px-2 py-0.5 align-[-0.2em] text-sm leading-5 font-medium transition-colors duration-200 after:absolute after:-inset-2.5 pointer-fine:after:hidden ${
        active ? 'bg-evidence text-on-evidence' : 'bg-raised text-ink hover:bg-hover'
      }`}
    >
      {!active && <FileGlyph name={name} />}
      <FileName name={name} />
    </button>
  );
}
