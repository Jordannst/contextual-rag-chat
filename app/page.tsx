'use client';

import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'framer-motion';
import { CircleAlert, Menu, SquarePen, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { flushSync } from 'react-dom';
import { Composer } from '@/components/composer';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Conversation, type Message } from '@/components/conversation';
import { DocumentPanel, type OpenDocument } from '@/components/document-panel';
import { EmptyPocket, Pocket, type Point, type PocketState } from '@/components/pocket';
import { Sidebar } from '@/components/sidebar';
import { StartHeading, SuggestedQuestions } from '@/components/start-screen';
import { IconButton } from '@/components/ui';
import * as api from '@/lib/api';
import { errorMessage, type Session } from '@/lib/api';
import { ACCEPT, countFiles, FORMATS, isSupported } from '@/lib/files';
import { carry, land, lift, type TextPlace } from '@/lib/fly';
import { glide } from '@/lib/glide';
import { forgetFile, readFile } from '@/lib/library';

type Notice = { text: string; error?: boolean };
type Confirmation = { title: string; body: string; run: () => Promise<void> };

/** Keeps the current list when nothing changed, so a reload does not render every answer again. */
const keepSame = <T,>(next: T) => (current: T | null) => (current && JSON.stringify(current) === JSON.stringify(next) ? current : next);

const fromStored = ({ id, role, content }: api.StoredMessage): Message => ({ id: String(id), role, text: content });

let lastId = 0;
/** Not crypto.randomUUID, which is missing when the app is opened over plain http from another computer. */
const newId = () => `new-${++lastId}`;

export default function Home() {
  const [documents, setDocuments] = useState<string[] | null>(null);
  const [documentsError, setDocumentsError] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [suggestions, setSuggestions] = useState<string[] | null>(null);

  const [sessionId, setSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [answering, setAnswering] = useState(false);
  const [scope, setScope] = useState<string[]>([]);

  /** Files that are on their way in, and the one that is being read. They are in the pocket before the backend has them. */
  const [arriving, setArriving] = useState<{ names: string[]; from?: Point }>({ names: [] });
  const [reading, setReading] = useState<{ name: string; label: string } | null>(null);
  const [justAdded, setJustAdded] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);

  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const reduced = useReducedMotion();
  const main = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const documentTrigger = useRef<HTMLElement | null>(null);
  const answerRequest = useRef<AbortController | null>(null);
  const sessionRequest = useRef<AbortController | null>(null);
  const refreshes = useRef({ sent: 0, shown: 0 });
  const suggestionTurn = useRef(0);
  /** The chat on screen, or the one that is being opened. */
  const activeSession = useRef<number | null>(null);

  const started = messages.length > 0;
  const latest = messages.at(-1);
  const files = [...new Set([...(documents ?? []), ...arriving.names])];
  const empty = documents !== null && !files.length;

  /** Reloads the files and chats in the sidebar. */
  const refresh = useCallback(async () => {
    const turn = ++refreshes.current.sent;
    const [files, chats] = await Promise.allSettled([api.getDocuments(), api.getSessions()]);
    // A slow older response would bring back what was deleted in the meantime.
    if (turn < refreshes.current.shown) return;
    refreshes.current.shown = turn;
    if (files.status === 'fulfilled') {
      setDocuments(keepSame(files.value));
      // Files can disappear through a delete or a sync. A later file with the same name is not part of the old choice.
      setScope((current) => (current.every((name) => files.value.includes(name)) ? current : current.filter((name) => files.value.includes(name))));
    }
    setDocumentsError(files.status === 'rejected' ? errorMessage(files.reason) : '');
    if (chats.status === 'fulfilled') setSessions(keepSame(chats.value));
  }, []);

  const loadSuggestions = useCallback(async () => {
    const turn = ++suggestionTurn.current;
    const questions = await api.getSuggestions().catch(() => []);
    // They take long to write, so an older answer can arrive after a newer one.
    if (turn === suggestionTurn.current) setSuggestions(questions);
  }, []);

  useEffect(() => {
    refresh();
    loadSuggestions();
    const poll = setInterval(refresh, 5000);
    return () => clearInterval(poll);
  }, [refresh, loadSuggestions]);

  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    activeSession.current = sessionId;
  }, [sessionId]);

  // The backend finishes and stores an answer after the reader has left the chat, so it can still arrive here.
  const unanswered = !answering && messages.at(-1)?.role === 'user';
  useEffect(() => {
    if (!unanswered || sessionId === null) return;
    const controller = new AbortController();
    const poll = setInterval(async () => {
      const stored = await api.getSessionMessages(sessionId, controller.signal).catch(() => []);
      if (!controller.signal.aborted && stored.at(-1)?.role === 'model') setMessages(stored.map(fromStored));
    }, 3000);
    return () => {
      controller.abort();
      clearInterval(poll);
    };
  }, [unanswered, sessionId]);

  // The chat ends above the question box, which grows with the question.
  useEffect(() => {
    const element = dock.current;
    if (!element) return;
    const observer = new ResizeObserver(() => element.parentElement?.style.setProperty('--dock', `${element.offsetHeight}px`));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The drawer only exists on small screens.
  useEffect(() => {
    const desktop = matchMedia('(min-width: 1024px)');
    const close = () => setNavOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  const closeNav = useCallback(() => {
    flushSync(() => setNavOpen(false));
    menuButton.current?.focus();
  }, []);

  const closeDocument = useCallback(() => {
    // The page goes back into the answer it was taken from.
    const strip = main.current?.querySelector(`[data-strip="${openDocument?.citation?.id}"]`);
    const [page, view] = [strip?.querySelector<HTMLElement>('[data-page]'), strip?.querySelector('[data-view]')];
    const opened = main.current?.querySelector<HTMLElement>(`[data-document] [data-page="${page?.dataset.page}"]`);
    if (page && view && opened) lift(opened, opened.closest('[data-document]'));
    glide(main.current, () => setOpenDocument(null), () => page && view && land(page, view));
    const trigger = documentTrigger.current;
    trigger?.focus({ preventScroll: true });
    // The trigger may sit in the closed drawer.
    if (document.activeElement !== trigger) menuButton.current?.focus();
  }, [openDocument]);

  useEffect(() => {
    if (!openDocument && !navOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open], :popover-open')) return;
      if (navOpen) closeNav();
      else closeDocument();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, [openDocument, navOpen, closeNav, closeDocument]);

  const showDocument = useCallback((name: string, trigger: HTMLElement, citation?: OpenDocument['citation']) => {
    if (citation && citation.id === openDocument?.citation?.id) return closeDocument();
    documentTrigger.current = trigger;
    const strip = trigger.closest('[data-strip]');
    lift(strip?.querySelector<HTMLElement>('[data-page]'), strip?.querySelector('[data-view]'));
    glide(main.current, () => {
      setNavOpen(false);
      setOpenDocument({ name, citation });
    });
  }, [openDocument, closeDocument]);

  /** Closes a document that belongs to the answer being left, and one that covers the chat. */
  const leaveDocument = () =>
    setOpenDocument((current) => (current?.citation || !matchMedia('(min-width: 1280px)').matches ? null : current));

  const download = async (name: string) => {
    try {
      // The API is another origin, where the download attribute alone would navigate away.
      const url = URL.createObjectURL(await api.getFile(name));
      Object.assign(document.createElement('a'), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      setNotice({ text: `${name} could not be downloaded. ${errorMessage(error)}`, error: true });
    }
  };

  /* Chat */

  const cancelRequests = () => {
    answerRequest.current?.abort();
    sessionRequest.current?.abort();
  };

  const ask = async (question: Message, files: string[], previous: Message[]) => {
    cancelRequests();
    const { signal } = (answerRequest.current = new AbortController());
    const answerId = newId();
    const update = (change: (answer: Message) => Partial<Message>) =>
      setMessages((all) => all.map((message) => (message.id === answerId ? { ...message, ...change(message) } : message)));

    setMessages([...previous, question, { id: answerId, role: 'model', text: '' }]);
    setAnswering(true);
    try {
      let empty = true;
      const events = api.streamChat(
        {
          question: question.text,
          history: previous.filter(({ text }) => text).map(({ role, text }) => ({ role, content: text })),
          ...(files.length > 0 && { selectedFiles: files }),
          ...(sessionId !== null && { sessionId }),
        },
        signal,
      );
      for await (const event of events) {
        if (signal.aborted) return;
        if (event.type === 'metadata') {
          update(() => ({ sources: event.sources ?? [], analysis: event.analysis }));
          if (event.sessionId && sessionId === null) {
            setSessionId(event.sessionId);
            refresh();
          }
        } else if (event.type === 'chunk') {
          empty = false;
          update(({ text }) => ({ text: text + event.chunk }));
        } else if (event.type === 'chart') {
          empty = false;
          update(({ charts = [] }) => ({ charts: [...charts, event.chartData] }));
        }
      }
      if (empty) throw new Error('The server sent no answer.');
    } catch (error) {
      if (!signal.aborted) update(() => ({ error: errorMessage(error) }));
    } finally {
      if (!signal.aborted) setAnswering(false);
    }
  };

  const send = (text: string, from: TextPlace) => {
    flushSync(() => {
      ask({ id: newId(), role: 'user', text, scope }, scope, messages);
    });
    const heading = [...(main.current?.querySelectorAll<HTMLElement>('[data-question]') ?? [])].at(-1);
    carry(from, heading, heading?.closest('[data-glide=scroller]'));
    // The button that was pressed is gone or disabled now.
    focusComposer();
  };

  const regenerate = () => {
    const index = messages.findLastIndex(({ role }) => role === 'user');
    if (index < 0) return;
    const askedIn = messages[index].scope ?? scope;
    const files = askedIn.filter((name) => !documents || documents.includes(name));
    if (askedIn.length && !files.length) {
      setNotice({ text: 'The files this question was about have been deleted. Ask it again to search in other files.', error: true });
      return;
    }
    glide(main.current, leaveDocument);
    ask(messages[index], files, messages.slice(0, index));
    focusComposer();
  };

  const newChat = () => {
    cancelRequests();
    setAnswering(false);
    setSessionId(null);
    setMessages([]);
    leaveDocument();
  };

  /** Not on touch screens, where focus would raise the keyboard over the answer. */
  const focusComposer = () => {
    if (matchMedia('(pointer: fine)').matches) composer.current?.focus();
  };

  const startNewChat = () => {
    flushSync(newChat);
    if (navOpen) closeNav();
    focusComposer();
  };

  const openSession = async (id: number) => {
    sessionRequest.current?.abort();
    activeSession.current = id;
    if (id !== sessionId) {
      const { signal } = (sessionRequest.current = new AbortController());
      try {
        const stored = await api.getSessionMessages(id, signal);
        if (signal.aborted) return;
        // Only now, so an answer that is still being written survives a chat that cannot be opened.
        cancelRequests();
        setAnswering(false);
        setMessages(stored.map(fromStored));
        setSessionId(id);
      } catch (error) {
        if (signal.aborted) return;
        activeSession.current = sessionId;
        setNotice({ text: `This chat could not be opened. ${errorMessage(error)}`, error: true });
        return;
      }
    }
    leaveDocument();
    if (navOpen) closeNav();
  };

  const confirmDeleteSession = (session: Session) =>
    setConfirmation({
      title: 'Delete this chat?',
      body: `"${session.title}" and its answers will be removed. You cannot undo this.`,
      run: async () => {
        await api.deleteSession(session.id);
        if (session.id === activeSession.current) newChat();
        await refresh();
      },
    });

  /* Files */

  const confirmDeleteDocument = (name: string) =>
    setConfirmation({
      title: `Delete ${name}?`,
      body: 'Answers will no longer use this file. You cannot undo this.',
      run: async () => {
        await api.deleteDocument(name);
        forgetFile(name);
        setOpenDocument((current) => (current?.name === name ? null : current));
        await refresh();
        loadSuggestions();
      },
    });

  const confirm = async () => {
    try {
      await confirmation?.run();
      sidebar.current?.focus();
    } catch (error) {
      setNotice({ text: `Nothing was deleted. ${errorMessage(error)}`, error: true });
    }
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const { added_count: added = 0, deleted_count: removed = 0 } = await api.syncDocuments();
      const changes = [added && `${countFiles(added)} added`, removed && `${countFiles(removed)} removed`].filter(Boolean);
      setNotice({ text: changes.length ? `Files synced: ${changes.join(', ')}.` : 'Files are up to date.' });
      await refresh();
      if (changes.length) loadSuggestions();
    } catch (error) {
      setNotice({ text: `Files could not be synced. ${errorMessage(error)}`, error: true });
    } finally {
      setSyncing(false);
    }
  };

  /** Uploads one file at a time. In a chat, the next questions are limited to the new files. */
  const addFiles = async (added: File[], from?: Point) => {
    const stored: string[] = [];
    const failures: string[] = [];
    setNotice(null);
    setJustAdded([]);
    for (const file of added) {
      // The sheet shows this version, not one that was read before.
      forgetFile(file.name);
      readFile(file.name, file).catch(() => {});
    }
    setArriving({ names: added.map(({ name }) => name), from });
    for (const [index, file] of added.entries()) {
      setReading({ name: file.name, label: added.length > 1 ? `${file.name}, ${index + 1} of ${added.length}` : file.name });
      try {
        stored.push(await api.uploadFile(file));
        setJustAdded([...stored]);
        await refresh();
      } catch (error) {
        failures.push(`${file.name}: ${errorMessage(error)}`);
        forgetFile(file.name);
        setArriving(({ names }) => ({ names: names.filter((name) => name !== file.name) }));
      }
    }
    setReading(null);
    setArriving({ names: [] });
    if (started) setScope((current) => [...new Set([...current, ...stored])]);
    if (stored.length) loadSuggestions();
    if (failures.length) setNotice({ text: `Not uploaded. ${failures.join(' ')}`, error: true });
    focusComposer();
  };

  /** Keeps the formats the backend can read and says which files were left out. */
  const receive = (received: File[], from?: Point) => {
    const accepted = received.filter(({ name }) => isSupported(name));
    if (accepted.length) addFiles(accepted, from);
    const rejected = received.filter((file) => !accepted.includes(file)).map(({ name }) => name);
    if (rejected.length) setNotice({ text: `${rejected.join(', ')} not added. Use ${FORMATS}.`, error: true });
  };

  const pick = () => {
    setNavOpen(false);
    picker.current?.click();
  };

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  const waiting = answering && latest?.role === 'model' && !latest.text && !latest.charts;
  const sources = messages.findLast(({ role }) => role === 'model')?.sources ?? [];
  const pocket: PocketState = dragging ? 'drop' : reading ? 'read' : waiting ? (sources.length ? 'found' : 'search') : 'rest';

  return (
    <MotionConfig transition={{ duration: reduced ? 0 : 0.22, ease: [0.22, 0.8, 0.3, 1] }}>
      <div
        className="flex h-dvh overflow-hidden"
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          if (!reading) setDragging(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          if (!reading) receive([...event.dataTransfer.files], { x: event.clientX, y: event.clientY });
        }}
      >
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(event) => {
            receive([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />

        <Sidebar
          ref={sidebar}
          open={navOpen}
          documents={documents}
          documentsError={documentsError}
          openDocument={openDocument?.name}
          justAdded={justAdded}
          uploading={reading !== null}
          syncing={syncing}
          sessions={sessions}
          sessionId={sessionId}
          onClose={closeNav}
          onNewChat={startNewChat}
          onAddFiles={pick}
          onSync={sync}
          onRetry={refresh}
          onOpenDocument={showDocument}
          onDeleteDocument={confirmDeleteDocument}
          onOpenSession={openSession}
          onDeleteSession={confirmDeleteSession}
        />
        {navOpen && <div aria-hidden className="appear fixed inset-0 z-20 bg-scrim lg:hidden" onClick={closeNav} />}

        <main
          ref={main}
          inert={navOpen}
          className="relative flex min-w-0 flex-1 flex-col overflow-clip bg-page lg:my-2 lg:mr-2 lg:rounded-[14px] lg:shadow-[0_0_0_1px_var(--line)]"
        >
          <div className="flex h-14 shrink-0 items-center gap-1 px-2 lg:hidden">
            <IconButton
              ref={menuButton}
              label="Open sidebar"
              aria-expanded={navOpen}
              onClick={() => {
                flushSync(() => setNavOpen(true));
                sidebar.current?.focus();
              }}
            >
              <Menu size={20} />
            </IconButton>
            <p className="flex-1 truncate text-center font-semibold">Contextual RAG Chat</p>
            <IconButton label="Start a new chat" onClick={startNewChat}>
              <SquarePen size={18} />
            </IconButton>
          </div>

          {/* Leaves room for a document on wide screens, and hides under it on others. */}
          <div className={`relative min-h-0 flex-1 [container-type:size] ${openDocument ? 'max-xl:invisible xl:mr-[44vw]' : ''}`}>
            {started && (
              <Conversation
                messages={messages}
                answering={answering}
                documents={documents ?? []}
                suggestions={reading ? [] : (suggestions ?? [])}
                activeCitation={openDocument?.citation?.id}
                onOpenSource={showDocument}
                onRegenerate={regenerate}
                onAsk={send}
              />
            )}
            <div ref={dock} className="dock" data-open={started ? undefined : ''}>
              <div className="mx-auto w-full max-w-[712px] px-4 pb-3 sm:px-6">
                <div className="relative">
                  <AnimatePresence initial={false}>
                    {!started && (
                      <motion.div
                        key="heading"
                        data-glide
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.12 } }}
                        className="absolute inset-x-0 bottom-[calc(100%+var(--sheet)*1.14+38px)]"
                      >
                        <StartHeading dragging={dragging} empty={empty} error={documents ? '' : documentsError} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {empty && !started ? (
                    <EmptyPocket dragging={dragging} onAdd={pick} />
                  ) : (
                    <Pocket
                      files={files}
                      state={pocket}
                      docked={started}
                      lit={reading ? [reading.name] : sources}
                      scope={waiting ? (messages.findLast(({ role }) => role === 'user')?.scope ?? []) : []}
                      added={arriving.names}
                      from={arriving.from}
                      onOpen={showDocument}
                    />
                  )}
                  <Composer
                    ref={composer}
                    documents={documents ?? []}
                    scope={scope}
                    answering={answering}
                    dragging={dragging}
                    reading={reading?.label ?? ''}
                    onScopeChange={setScope}
                    onAdd={pick}
                    onSend={send}
                  />
                  {!started && suggestions && (
                    <SuggestedQuestions questions={suggestions} disabled={reading !== null} onAsk={send} className="absolute inset-x-0 top-full pt-4" />
                  )}
                </div>
                <p className={`mt-2.5 text-center text-xs text-muted transition-opacity duration-300 ${started ? '' : 'opacity-0'}`}>AI can make mistakes. Check the source.</p>
              </div>
            </div>
          </div>

          <AnimatePresence>
            {openDocument && <DocumentPanel document={openDocument} onClose={closeDocument} onDownload={download} />}
          </AnimatePresence>
        </main>

        <p role="status" className="sr-only">{justAdded.length && !reading ? `${countFiles(justAdded.length)} added` : ''}</p>

        {/* Outside the page, which a document or the drawer can cover. */}
        {notice && (
          <div
            role={notice.error ? 'alert' : 'status'}
            className="rise fixed inset-x-0 top-4 z-40 mx-auto flex w-fit max-w-[min(560px,calc(100%-32px))] items-center gap-2.5 rounded-[12px] bg-raised py-1.5 pr-1.5 pl-4 shadow-float"
          >
            {notice.error && <CircleAlert size={17} className="text-danger-text" />}
            <p className="min-w-0 py-1 [overflow-wrap:anywhere]">{notice.text}</p>
            <IconButton label="Dismiss message" onClick={() => setNotice(null)}>
              <X size={16} />
            </IconButton>
          </div>
        )}

        {confirmation && (
          <ConfirmDialog title={confirmation.title} body={confirmation.body} onConfirm={confirm} onClose={() => setConfirmation(null)} />
        )}
      </div>
    </MotionConfig>
  );
}
