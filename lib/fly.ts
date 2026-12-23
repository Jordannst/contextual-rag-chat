const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const stopped = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A picture of an element that lies on top of everything, in the same place. */
function copyOf(element: HTMLElement, { left, top, width, height }: DOMRect) {
  const copy = element.cloneNode(true) as HTMLElement;
  // A cloned canvas is empty.
  const canvases = element.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((canvas, index) => canvas.getContext('2d')?.drawImage(canvases[index], 0, 0));
  copy.querySelector('.textLayer')?.remove();
  copy.inert = true;
  copy.dataset.settled = '';
  Object.assign(copy.style, {
    position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    margin: '0', zIndex: '40', pointerEvents: 'none', transformOrigin: '0 0', visibility: 'visible',
  });
  document.body.append(copy);
  return copy;
}

const hide = (element: HTMLElement, duration: number) => element.animate({ opacity: [0, 0] }, duration);

/** The part of a page that its window shows, as a clip of the page itself. */
function clipOf(page: DOMRect, view: DOMRect, scale: number) {
  const side = (distance: number) => `${Math.max(0, distance) / scale}px`;
  return `inset(${side(view.top - page.top)} ${side(page.right - view.right)} ${side(page.bottom - view.bottom)} ${side(view.left - page.left)})`;
}

let held: { copy: HTMLElement; page: DOMRect; view: DOMRect } | null = null;

/** Picks a page up from the place where it lies now. Without a place to land, the copy goes away by itself. */
export function lift(page: HTMLElement | null | undefined, view: Element | null | undefined) {
  held?.copy.remove();
  held = null;
  if (!page || !view || stopped()) return;
  const [from, window] = [page.getBoundingClientRect(), view.getBoundingClientRect()];
  const copy = copyOf(page, from);
  copy.style.clipPath = clipOf(from, window, 1);
  // Full light again while it is on its way.
  const shade = page.querySelector('.page-shade');
  if (shade) copy.querySelector('.page-shade')?.animate({ opacity: [getComputedStyle(shade).opacity, '0'] }, 320);
  page.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }], 1200);
  held = { copy, page: from, view: window };
  setTimeout(() => held?.copy === copy && lift(null, null), 900);
}

/** Lays the page down in its new place, which shows it when the copy arrives and `ready` is done. False when no page was picked up. */
export function land(page: HTMLElement, view: Element, ready?: Promise<unknown>): boolean {
  if (!held) return false;
  const { copy, page: from, view: window } = held;
  held = null;
  const [to, target] = [page.getBoundingClientRect(), view.getBoundingClientRect()];
  const scale = to.width / from.width;
  const flight = copy.animate(
    {
      transform: ['none', `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${scale})`],
      clipPath: [clipOf(from, window, 1), clipOf(to, target, scale)],
    },
    { duration: 640, easing: EASE, fill: 'forwards' },
  );
  const cover = hide(page, 5000);
  // A page that never gets drawn must not leave its copy behind.
  const limit = new Promise((resolve) => setTimeout(resolve, 3000));
  Promise.all([flight.finished, Promise.race([ready, limit])]).finally(() => {
    cover.cancel();
    copy.remove();
  });
  return true;
}

/** Pulls a page out of its file in the pocket, up to the strip that shows a part of it. */
export function pull(strip: HTMLElement, file: string) {
  const sheet = document.querySelector<HTMLElement>(`.pocket-sheet[title="${CSS.escape(file)}"]`);
  const page = strip.querySelector('[data-page]')?.getBoundingClientRect();
  if (!sheet || !page || stopped()) return;
  const [from, to] = [sheet.getBoundingClientRect(), strip.getBoundingClientRect()];
  const scale = sheet.offsetWidth / page.width;
  const x = (from.left + from.right) / 2 - to.left - ((page.left + page.right) / 2 - to.left) * scale;
  const y = (from.top + from.bottom) / 2 - to.top - ((page.top + page.bottom) / 2 - to.top) * scale;
  strip.animate(
    {
      transform: [`translate(${x}px, ${y}px) scale(${scale})`, 'none'],
      // The whole page at first, then only the lines that matter.
      clipPath: [`inset(${page.top - to.top}px ${to.right - page.right}px ${to.bottom - page.bottom}px ${page.left - to.left}px round 24px)`, 'inset(0px round 7px)'],
    },
    { duration: 900, easing: 'cubic-bezier(0.5, 0, 0.1, 1)' },
  );
}

/** Where a line of text starts, and how large it is. */
export type TextPlace = { left: number; middle: number; size: number };

/** Carries a question from where it was written to its place above the answer. */
export function carry(from: TextPlace, heading: HTMLElement | null | undefined, scroller: Element | null | undefined) {
  if (!heading || !scroller || stopped()) return;
  const { fontSize, lineHeight } = getComputedStyle(heading);
  // Text that wraps in another way would jump, so it simply rises.
  if (heading.clientHeight > parseFloat(lineHeight) * 1.5) {
    heading.animate({ opacity: [0, 1], translate: ['0 40px', '0 0'] }, { duration: 520, easing: EASE });
    return;
  }
  const box = heading.getBoundingClientRect();
  // The chat scrolls to its end at the same time.
  const top = box.top - (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
  const copy = copyOf(heading, new DOMRect(box.left, top, box.width, box.height));
  const scale = from.size / parseFloat(fontSize);
  const half = (parseFloat(lineHeight) * scale) / 2;
  const flight = copy.animate(
    { transform: [`translate(${from.left - box.left}px, ${from.middle - half - top}px) scale(${scale})`, 'none'] },
    { duration: 720, easing: EASE },
  );
  const cover = hide(heading, 5000);
  flight.finished.finally(() => {
    cover.cancel();
    copy.remove();
  });
}
