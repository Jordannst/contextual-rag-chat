'use client';

import { Plus } from 'lucide-react';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Cover } from './paper';

const MOST = 7;
/** Small differences, so the sheets look put down by hand. */
const JITTER = [-1.1, 0.9, -0.4, 1.3, -0.8];

export type PocketState = 'rest' | 'drop' | 'read' | 'search' | 'found';
export type Point = { x: number; y: number };

type PocketProps = {
  files: string[];
  state: PocketState;
  /** At the bottom of a chat, where only the edges stick out. */
  docked: boolean;
  /** The file that is being read, or the files behind the latest answer. */
  lit: string[];
  /** Files the question is limited to. Empty means all. */
  scope: string[];
  /** Where new files were dropped. */
  from?: Point;
  added: string[];
  onOpen: (name: string, trigger: HTMLElement) => void;
};

/** How far a sheet stands out of the pocket, in sheet widths, and how much the dark covers it. */
function pose(state: PocketState, docked: boolean, isLit: boolean, inScope: boolean): [lift: number, fog: number] {
  if (state === 'drop') return [docked ? 0.6 : 0.98, 0.3];
  if (state === 'search') return inScope ? [0.78, 0] : [0.14, 0.7];
  if (state === 'found') return isLit ? [1.12, 0] : [0.16, 0.6];
  if (state === 'read') return isLit ? [docked ? 0.95 : 1.3, 0] : [docked ? 0.16 : 0.96, 0.58];
  if (docked) return isLit ? [0.32, 0] : [0.19, 0.45];
  return [1.14, 0];
}

/** The files, standing in the question box. The sidebar lists the same files for the keyboard and for screen readers. */
export function Pocket({ files, state, docked, lit, scope, from, added, onOpen }: PocketProps) {
  const chosen = new Set([...new Set([...lit, ...added, ...files])].slice(0, MOST));
  const shown = files.filter((name) => chosen.has(name));
  return (
    <div aria-hidden data-glide data-state={state} className="pocket">
      {shown.map((name, index) => {
        const fromMiddle = index - (shown.length - 1) / 2;
        const isLit = lit.includes(name);
        const [lift, fog] = pose(state, docked, isLit, !scope.length || scope.includes(name));
        return (
          <PocketSheet
            key={name}
            name={name}
            order={added.includes(name) ? added.indexOf(name) : index}
            from={added.includes(name) ? from : undefined}
            lit={isLit && state !== 'rest'}
            onOpen={onOpen}
            style={{
              '--index': index,
              '--steps': Math.max(1, shown.length - 1),
              '--from-middle': fromMiddle,
              '--lift': lift - fromMiddle ** 2 * (docked ? 0.008 : 0.022),
              '--tilt': `${fromMiddle * (docked ? 1.4 : 2.4) + JITTER[index % JITTER.length]}deg`,
              '--fog': fog,
              '--part': state === 'drop' ? `${fromMiddle > 0 ? 44 : -44}px` : '0px',
              zIndex: isLit ? 10 : index,
            } as CSSProperties}
          >
            <Cover name={name} />
          </PocketSheet>
        );
      })}
    </div>
  );
}

type PocketSheetProps = { name: string; order: number; from?: Point; lit: boolean; style: CSSProperties; children: ReactNode; onOpen: PocketProps['onOpen'] };

function PocketSheet({ name, order, from, lit, style, children, onOpen }: PocketSheetProps) {
  const sheet = useRef<HTMLButtonElement>(null);
  const start = useRef({ from, order });

  // Comes from the place where it was dropped, or up from the pocket.
  useLayoutEffect(() => {
    const element = sheet.current;
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { from, order } = start.current;
    const { left, top, width, height } = element.getBoundingClientRect();
    const [x, y] = from ? [from.x - left - width / 2 + order * 26, from.y - top - height / 2 + order * 10] : [0, height];
    element.animate(
      { translate: [`${x}px ${y}px`, '0px 0px'], rotate: [from ? `${order * 7 - 5}deg` : '0deg', '0deg'] },
      { duration: from ? 820 : 900, delay: order * 60, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
    );
  }, []);

  return (
    <button ref={sheet} type="button" tabIndex={-1} title={name} data-lit={lit || undefined} className="pocket-sheet" style={style} onClick={(event) => onOpen(name, event.currentTarget)}>
      {children}
    </button>
  );
}

/** Three empty places that ask for the first files. */
export function EmptyPocket({ dragging, onAdd }: { dragging: boolean; onAdd: () => void }) {
  return (
    <div className="pocket">
      {[-1, 1, 0].map((fromMiddle) => (
        <button
          key={fromMiddle}
          type="button"
          aria-hidden={fromMiddle !== 0}
          tabIndex={fromMiddle ? -1 : 0}
          onClick={onAdd}
          className={`pocket-sheet grid! place-content-center justify-items-center gap-2 border-[1.5px] border-dashed bg-page! text-center! text-ink! shadow-none! after:hidden ${dragging ? 'border-ink' : 'border-line-strong'}`}
          style={{ '--index': 0, '--steps': 2, '--from-middle': fromMiddle * (dragging ? 1 : 0.62), '--lift': fromMiddle ? 1.04 : 1.14, '--tilt': `${fromMiddle * 6}deg`, zIndex: fromMiddle ? 0 : 1 } as CSSProperties}
        >
          {fromMiddle === 0 && <><Plus size={22} /><span className="font-semibold">Add files</span></>}
        </button>
      ))}
    </div>
  );
}
