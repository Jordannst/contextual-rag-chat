/** The answer text a citation stands for. */
export type CitedClaim = { id: string; claim: string };

/** Says what happened with the highlight: aloud when it worked, on screen when nothing matched. */
export function EvidenceStatus({ found }: { found: boolean | null }) {
  return (
    <p role="status" className={found === false ? 'shrink-0 px-5 pt-3 text-muted' : 'sr-only'}>
      {found === null ? '' : found ? 'The matching passage is highlighted.' : 'No passage closely matches this answer, so nothing is highlighted.'}
    </p>
  );
}

/** Scrolls the highlight into the middle of the document, unless it is already in view. */
export function revealEvidence(mark: HTMLElement | null) {
  const scroller = mark?.closest('[data-document]');
  if (!mark || !scroller) return;
  const view = scroller.getBoundingClientRect();
  const { top, bottom } = mark.getBoundingClientRect();
  if (top > view.top + 40 && bottom < view.bottom - 40) return;
  scroller.scrollBy({ top: (top + bottom - view.top - view.bottom) / 2, behavior: 'instant' });
}
