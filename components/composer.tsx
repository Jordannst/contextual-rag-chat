'use client';

import { ArrowUp, Check, ChevronDown, Files, LoaderCircle, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type Ref } from 'react';
import { countFiles } from '@/lib/files';
import type { TextPlace } from '@/lib/fly';
import { placeOf } from './start-screen';
import { FileGlyph, FileName, IconButton } from './ui';

type ComposerProps = {
  ref: Ref<HTMLTextAreaElement>;
  documents: string[];
  scope: string[];
  answering: boolean;
  dragging: boolean;
  /** The file that is being read right now, for example "Office_Lease.pdf, 1 of 2". */
  reading: string;
  onScopeChange: (scope: string[]) => void;
  onAdd: () => void;
  onSend: (question: string, from: TextPlace) => void;
};

export function Composer({ ref, documents, scope, answering, dragging, reading, onScopeChange, onAdd, onSend }: ComposerProps) {
  const [text, setText] = useState('');
  const form = useRef<HTMLFormElement>(null);
  // A question sent during an upload would search without the new file.
  const canSend = text.trim() !== '' && !answering && !reading;

  // Grow with the text. CSS field-sizing would do this, but Firefox does not support it yet.
  useEffect(() => {
    const area = form.current?.querySelector('textarea');
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);

  const send = () => {
    const area = form.current?.querySelector('textarea');
    if (!canSend || !area) return;
    onSend(text.trim(), placeOf(area, { x: 20, y: 17 }));
    setText('');
  };

  return (
    <form
      ref={form}
      data-glide="width"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className={`relative z-1 rounded-box bg-raised shadow-[0_0_0_1px_var(--line),0_-16px_32px_-6px_oklch(0.08_0.006_285/0.7),0_18px_40px_-20px_oklch(0.05_0.005_285/0.9)] transition-shadow duration-200 focus-within:shadow-[0_0_0_1px_var(--line-strong),0_-16px_32px_-6px_oklch(0.08_0.006_285/0.7),0_18px_40px_-20px_oklch(0.05_0.005_285/0.9)] ${
        dragging ? 'shadow-[0_0_0_1.5px_var(--ink)]!' : ''
      }`}
    >
      <label htmlFor="question" className="sr-only">Ask a question about your files</label>
      <textarea
        ref={ref}
        id="question"
        rows={1}
        value={text}
        placeholder="Ask a question about your files"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send();
        }}
        className="block max-h-40 w-full resize-none bg-transparent px-5 pt-[17px] pb-2 text-[17px] leading-6 outline-none placeholder:text-muted"
      />
      <div className="flex items-center gap-1 px-2.5 pb-2.5">
        <IconButton label="Add files" onClick={onAdd} disabled={reading !== ''}>
          <Plus size={20} />
        </IconButton>
        {reading ? (
          <p role="status" className="appear flex h-8 min-w-0 items-center gap-2 px-2 pointer-coarse:h-11">
            <LoaderCircle size={16} className="text-muted motion-safe:animate-spin" />
            <span className="truncate">Reading {reading}</span>
          </p>
        ) : (
          <ScopeMenu documents={documents} scope={scope} onChange={onScopeChange} />
        )}
        <span className="flex-1" />
        <button
          type="submit"
          aria-label="Send"
          title="Send"
          disabled={!canSend}
          className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-paper text-on-paper transition-[background-color,color] duration-200 hover:bg-paper-hover disabled:bg-hover disabled:text-muted pointer-coarse:size-11"
        >
          <ArrowUp size={20} strokeWidth={2.25} />
        </button>
      </div>
    </form>
  );
}

function ScopeMenu({ documents, scope, onChange }: { documents: string[]; scope: string[]; onChange: (scope: string[]) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const limited = scope.length > 0;
  const label = scope.length === 1 ? scope[0] : limited ? countFiles(scope.length) : documents.length > 1 ? `All ${countFiles(documents.length)}` : documents.length ? '1 file' : 'No files';

  // The native popover handles Escape, outside clicks and focus. Only its position is ours: above the question box.
  const place = () => {
    const form = button.current?.closest('form');
    if (!button.current || !form || !menu.current) return;
    const { top } = form.getBoundingClientRect();
    menu.current.style.left = `${Math.max(12, Math.min(button.current.getBoundingClientRect().left, innerWidth - 332))}px`;
    menu.current.style.bottom = `${innerHeight - top + 8}px`;
    menu.current.style.maxHeight = `${Math.min(360, top - 20)}px`;
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget="scope-menu"
        aria-label={`Search in: ${label}`}
        disabled={documents.length === 0}
        className="flex h-8 min-w-0 items-center gap-2 rounded-control px-2 font-medium text-soft transition-colors hover:bg-hover hover:text-ink disabled:opacity-50 pointer-coarse:h-11"
      >
        {scope.length === 1 ? <FileGlyph name={label} /> : <Files size={16} className="text-muted" />}
        {scope.length === 1 ? <FileName name={label} className="max-w-[220px]" /> : <span>{label}</span>}
        <ChevronDown size={15} className="text-muted" />
      </button>

      <div
        ref={menu}
        id="scope-menu"
        popover="auto"
        role="group"
        aria-label="Search in"
        onBeforeToggle={(event) => event.newState === 'open' && place()}
        className="appear fixed inset-auto m-0 w-80 max-w-[calc(100vw-24px)] overflow-y-auto rounded-[14px] bg-raised p-1.5 text-ink shadow-float"
      >
        <p aria-hidden className="px-2.5 pt-1.5 pb-1.5 text-[13px] text-muted">Search in</p>
        <ScopeOption label="All files" checked={!limited} onChange={() => onChange([])}>
          <span className="flex-1 font-semibold">All files</span>
          <span className="pr-1 text-muted">{documents.length}</span>
        </ScopeOption>
        <div className="mx-2.5 my-1 h-px bg-line" />
        {documents.map((name) => (
          <ScopeOption
            key={name}
            label={name}
            checked={scope.includes(name)}
            included={!limited}
            onChange={() => onChange(scope.includes(name) ? scope.filter((file) => file !== name) : [...scope, name])}
          >
            <FileGlyph name={name} />
            <FileName name={name} className="flex-1" />
          </ScopeOption>
        ))}
      </div>
    </>
  );
}

type ScopeOptionProps = {
  label: string;
  checked: boolean;
  /** Searched because of "All files", without being picked itself. Shown as a pale check. */
  included?: boolean;
  onChange: () => void;
  children: React.ReactNode;
};

function ScopeOption({ label, checked, included, onChange, children }: ScopeOptionProps) {
  return (
    <label className="flex h-9 items-center gap-2.5 rounded-control px-2.5 transition-colors hover:bg-hover has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ink pointer-coarse:h-11">
      <span className="relative grid size-[18px] shrink-0 place-items-center">
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          onChange={onChange}
          className="absolute inset-0 appearance-none rounded-[5px] border-[1.5px] border-line-strong outline-none checked:border-paper checked:bg-paper"
        />
        {(checked || included) && <Check size={13} className={`pointer-events-none relative stroke-3 ${checked ? 'text-on-paper' : 'text-line-strong'}`} />}
      </span>
      {children}
    </label>
  );
}
