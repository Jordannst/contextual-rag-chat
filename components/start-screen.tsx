import { ArrowRight } from 'lucide-react';
import type { TextPlace } from '@/lib/fly';

/** The place of a line of text on the screen, for the question that flies from there. */
export function placeOf(text: HTMLElement, inset = { x: 0, y: 0 }): TextPlace {
  const { left, top } = text.getBoundingClientRect();
  const { fontSize, lineHeight } = getComputedStyle(text);
  return { left: left + inset.x, middle: top + inset.y + parseFloat(lineHeight) / 2, size: parseFloat(fontSize) };
}

export function StartHeading({ dragging, empty, error }: { dragging: boolean; empty: boolean; error?: string }) {
  return (
    <div className="px-4 text-center">
      <h1 className="text-[46px] leading-[1.08] font-[640] tracking-[-0.03em] text-balance [font-stretch:112%] max-sm:text-[36px]">
        {dragging ? 'Drop to add them' : 'Ask your files'}
      </h1>
      <p className="mt-3 text-[17px] text-balance text-muted">
        {dragging || empty ? 'PDF, DOCX, TXT, CSV, XLSX or XLS' : error || 'Every answer shows the page it came from.'}
      </p>
    </div>
  );
}

type SuggestedQuestionsProps = { questions: string[]; disabled?: boolean; onAsk: (question: string, from: TextPlace) => void; className?: string };

export function SuggestedQuestions({ questions, disabled, onAsk, className }: SuggestedQuestionsProps) {
  if (!questions.length) return null;
  return (
    <section data-glide aria-label="Suggested questions" className={className}>
      <ul key={questions.join()} className="appear">
        {questions.map((question) => (
          <li key={question}>
            <button
              type="button"
              disabled={disabled}
              onClick={(event) => onAsk(question, placeOf(event.currentTarget.firstElementChild as HTMLElement))}
              className="group flex min-h-11 w-full items-center gap-3 rounded-control px-4 py-2 text-left text-[16px] text-soft transition-colors enabled:hover:bg-raised enabled:hover:text-ink disabled:text-muted"
            >
              <span className="flex-1">{question}</span>
              <ArrowRight size={17} className="text-muted transition-[translate,color] group-enabled:group-hover:translate-x-0.5 group-enabled:group-hover:text-ink" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
