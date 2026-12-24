import { FolderSync, Plus, SquarePen, Trash2, X } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import type { Session } from '@/lib/api';
import { FileGlyph, FileName, IconButton, Logo } from './ui';

type SidebarProps = {
  ref: Ref<HTMLElement>;
  open: boolean;
  documents: string[] | null;
  documentsError: string;
  openDocument?: string;
  justAdded: string[];
  uploading: boolean;
  syncing: boolean;
  sessions: Session[];
  sessionId: number | null;
  onClose: () => void;
  onNewChat: () => void;
  onAddFiles: () => void;
  onSync: () => void;
  onRetry: () => void;
  onOpenDocument: (name: string, trigger: HTMLElement) => void;
  onDeleteDocument: (name: string) => void;
  onOpenSession: (id: number) => void;
  onDeleteSession: (session: Session) => void;
};

export function Sidebar({ ref, ...props }: SidebarProps) {
  const { documents, documentsError, sessions } = props;
  // Visibility only animates on the way out, because a drawer that is still hidden cannot take the focus.
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label="Files and chats"
      className={`z-30 flex w-[264px] shrink-0 flex-col bg-base outline-none max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:w-[304px] max-lg:duration-250 max-lg:ease-out ${
        props.open ? 'max-lg:shadow-float max-lg:transition-[translate]' : 'max-lg:invisible max-lg:-translate-x-full max-lg:transition-[translate,visibility]'
      }`}
    >
      <div className="flex h-16 shrink-0 items-center gap-2.5 pr-3 pl-4">
        <Logo />
        <span className="flex-1 text-[15px] font-[660] tracking-[-0.01em]">Contextual RAG Chat</span>
        <IconButton label="Close sidebar" className="lg:hidden" onClick={props.onClose}>
          <X size={18} />
        </IconButton>
      </div>

      <div className="px-2 pb-5">
        <button type="button" onClick={props.onNewChat} className="flex h-9 w-full items-center gap-2.5 rounded-control px-2 text-left font-medium transition-colors hover:bg-raised pointer-coarse:h-11">
          <SquarePen size={16} className="text-muted" />
          New chat
        </button>
      </div>

      <section aria-labelledby="files-heading" className="flex max-h-1/2 flex-col">
        <div className="flex h-8 shrink-0 items-center pr-3 pl-4">
          <h2 id="files-heading" className="text-muted">Files</h2>
          <span className="flex-1" />
          <IconButton label="Sync files" onClick={props.onSync} disabled={props.syncing}>
            <FolderSync size={17} className={props.syncing ? 'motion-safe:animate-pulse' : ''} />
          </IconButton>
          <IconButton label="Add files" onClick={props.onAddFiles} disabled={props.uploading}>
            <Plus size={18} />
          </IconButton>
        </div>
        <List>
          {documents?.map((name) => (
            <Row
              key={name}
              label={`Open ${name}`}
              deleteLabel={`Delete ${name}`}
              active={props.openDocument === name}
              className={props.justAdded.includes(name) ? 'just-added' : ''}
              onOpen={(trigger) => props.onOpenDocument(name, trigger)}
              onDelete={() => props.onDeleteDocument(name)}
            >
              <FileGlyph name={name} />
              <FileName name={name} className="flex-1" />
            </Row>
          ))}
        </List>
        {documentsError && !documents && (
          <div className="px-4 py-2 text-muted">
            <p>{documentsError}</p>
            <button type="button" className="mt-1 font-semibold text-ink underline underline-offset-3 pointer-coarse:py-3" onClick={props.onRetry}>Try again</button>
          </div>
        )}
        {documents?.length === 0 && <p className="px-4 py-1.5 text-muted">No files yet. Add one to start.</p>}
      </section>

      <section aria-labelledby="chats-heading" className="mt-6 flex min-h-0 flex-1 flex-col">
        <div className="flex h-8 shrink-0 items-center px-4">
          <h2 id="chats-heading" className="text-muted">Chats</h2>
        </div>
        <List>
          {sessions.map((session) => (
            <Row
              key={session.id}
              label={session.title}
              deleteLabel={`Delete chat: ${session.title}`}
              active={props.sessionId === session.id}
              onOpen={() => props.onOpenSession(session.id)}
              onDelete={() => props.onDeleteSession(session)}
            >
              <span className="flex-1 truncate" title={session.title}>{session.title}</span>
            </Row>
          ))}
        </List>
        {sessions.length === 0 && <p className="px-4 py-1.5 text-muted">Your questions will be kept here.</p>}
      </section>
    </aside>
  );
}

const List = ({ children }: { children: ReactNode }) => <ul className="min-h-0 space-y-0.5 overflow-y-auto px-2 py-0.5">{children}</ul>;

type RowProps = {
  label: string;
  deleteLabel: string;
  active: boolean;
  className?: string;
  children: ReactNode;
  onOpen: (trigger: HTMLElement) => void;
  onDelete: () => void;
};

function Row({ label, deleteLabel, active, className = '', children, onOpen, onDelete }: RowProps) {
  return (
    <li className={`group relative rounded-control transition-colors ${active ? 'bg-raised text-ink' : 'text-soft hover:bg-raised hover:text-ink'} ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-current={active || undefined}
        onClick={(event) => onOpen(event.currentTarget)}
        className="flex h-9 w-full items-center gap-2.5 rounded-control px-2 text-left group-focus-within:pr-10 group-hover:pr-10 focus-visible:-outline-offset-2 pointer-coarse:h-11 pointer-coarse:pr-12"
      >
        {children}
      </button>
      <IconButton
        label={deleteLabel}
        onClick={onDelete}
        className="absolute! top-1/2 right-1 size-7! -translate-y-1/2 opacity-0 group-hover:opacity-100 hover:bg-danger-tint! hover:text-danger-text! focus-visible:opacity-100 pointer-coarse:size-11! pointer-coarse:opacity-100"
      >
        <Trash2 size={15} />
      </IconButton>
    </li>
  );
}
