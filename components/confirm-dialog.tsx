'use client';

import { useEffect, useRef } from 'react';
import { Button } from './ui';

type ConfirmDialogProps = { title: string; body: string; onConfirm: () => void; onClose: () => void };

export function ConfirmDialog({ title, body, onConfirm, onClose }: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      className="rise m-auto w-[min(420px,calc(100vw-32px))] rounded-box bg-raised p-0 text-ink shadow-float backdrop:bg-scrim"
    >
      <div className="p-6">
        <h2 id="confirm-title" className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">{title}</h2>
        <p id="confirm-body" className="mt-2 text-[15px] text-pretty text-muted">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              dialog.current?.close();
              onConfirm();
            }}
          >
            Delete
          </Button>
        </div>
      </div>
    </dialog>
  );
}
