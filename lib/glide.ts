import { flushSync } from 'react-dom';

const TIMING = { id: 'glide', duration: 640, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
const BLOCKS = '[data-glide], .answer > *';

/**
 * Applies a change that gives the chat another width, then slides every block from its old place to its new one.
 * The text wraps once instead of on every frame, so a citation stays under the pointer that clicked it.
 * `data-glide="width"` and `"scale"` also carry over the old size. `measure` runs while everything stands in its new place.
 */
export function glide(root: HTMLElement | null, change: () => void, measure?: () => void) {
  const blocks = [...(root?.querySelectorAll<HTMLElement>(BLOCKS) ?? [])];
  const before = blocks.map((block) => block.getBoundingClientRect());
  const scroller = root?.querySelector('[data-glide=scroller]');
  const atEnd = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 8;
  flushSync(change);
  // The chat stays at its end by itself, but only after the new places are measured.
  if (atEnd) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
  measure?.();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  for (const animation of blocks.flatMap((block) => block.getAnimations())) if (animation.id === TIMING.id) animation.cancel();
  const after = blocks.map((block) => block.getBoundingClientRect());
  const moves = new Map(blocks.map((block, index) => [block, { x: before[index].x - after[index].x, y: before[index].y - after[index].y }]));

  blocks.forEach((block, index) => {
    const [from, to] = [before[index].width, after[index].width];
    if (!block.isConnected || !to) return;
    if (block.dataset.glide === 'scroller') {
      // Reaches under the panel for the moment, or it would cut off the blocks that still stick out.
      const room = from - to;
      if (room > 0) block.animate({ marginRight: [`${-room}px`, `${-room}px`], paddingRight: [`${room}px`, `${room}px`] }, TIMING);
      return;
    }
    const move = moves.get(block) ?? { x: 0, y: 0 };
    // A block inside another one already moves along with it.
    const outer = moves.get(block.parentElement?.closest<HTMLElement>(BLOCKS) ?? block);
    const [x, y] = outer && outer !== move ? [move.x - outer.x, move.y - outer.y] : [move.x, move.y];
    if (!x && !y && from === to) return;
    block.animate(
      {
        translate: [`${x}px ${y}px`, '0px 0px'],
        ...(block.dataset.glide === 'width' && { width: [`${from}px`, `${to}px`] }),
        ...(block.dataset.glide === 'scale' && { scale: [`${from / to}`, '1'], transformOrigin: ['0 0', '0 0'] }),
      },
      TIMING,
    );
  });
}
