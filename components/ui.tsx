import type { ComponentProps } from 'react';
import { fileKind, type FileKind } from '@/lib/files';

export function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden>
      <path className="fill-paper" d="M6 1h8.6L21 7.4V20a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Z" />
      <path className="fill-on-paper/25" d="M14.6 1 21 7.4h-4.4a2 2 0 0 1-2-2V1Z" />
      <path className="fill-evidence" d="M1 11.5h22v6H1z" />
      <path className="stroke-on-paper" strokeWidth="1.8" d="M6.5 8h5M6.5 14.5h11M6.5 20.2h6" />
    </svg>
  );
}

type IconButtonProps = ComponentProps<'button'> & { label: string };

export function IconButton({ label, className = '', ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-8 shrink-0 place-items-center rounded-control text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-50 pointer-coarse:size-11 ${className}`}
      {...props}
    />
  );
}

const BUTTON_STYLES = {
  primary: 'bg-paper text-on-paper hover:bg-paper-hover',
  secondary: 'border border-line-strong/60 hover:bg-hover',
  danger: 'bg-danger text-on-danger hover:bg-danger-hover',
};

export function Button({ variant = 'primary', className = '', ...props }: ComponentProps<'button'> & { variant?: keyof typeof BUTTON_STYLES }) {
  return (
    <button
      type="button"
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-control px-3.5 font-semibold whitespace-nowrap transition-colors disabled:opacity-60 pointer-coarse:h-11 ${BUTTON_STYLES[variant]} ${className}`}
      {...props}
    />
  );
}

const GLYPHS: Record<FileKind, string> = {
  pdf: 'text-file-pdf',
  doc: 'text-file-doc',
  sheet: 'text-file-sheet',
  csv: 'text-file-sheet',
  text: 'text-muted',
  other: 'text-muted',
};

/** A small sheet in the color of its type. The extension in the name says the same. */
export function FileGlyph({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 13 16" className={`h-4 w-[13px] shrink-0 ${GLYPHS[fileKind(name)]}`} aria-hidden>
      <path fill="currentColor" d="M2 0h6.5L13 4.5V14a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2Z" />
      <path className="fill-base/45" d="M8.5 0 13 4.5h-3A1.5 1.5 0 0 1 8.5 3V0Z" />
    </svg>
  );
}

/** Truncates the middle of a long name, so its end and the extension stay readable. */
export function FileName({ name, className = '' }: { name: string; className?: string }) {
  const dot = name.lastIndexOf('.');
  // Letters that join, such as Arabic, must not be split.
  const cut = dot > 12 && /^[ -~]+$/.test(name) ? dot - 4 : dot;
  return (
    <span className={`flex min-w-0 whitespace-pre ${className}`} title={name}>
      <span className="truncate">{cut > 0 ? name.slice(0, cut) : name}</span>
      {cut > 0 && <span className="shrink-0">{name.slice(cut)}</span>}
    </span>
  );
}
