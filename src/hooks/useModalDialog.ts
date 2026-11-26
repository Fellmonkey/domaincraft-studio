import { useCallback, useEffect, useRef } from 'react';

// Native <dialog> plumbing shared by modal overlays (entity search, starter
// picker, generate drawer): showModal() provides top layer, inert page,
// focus containment, Esc and focus return; light dismiss comes from
// closedby="any" with a pointer fallback where unsupported.
//
// Modes:
// - uncontrolled (default): the dialog opens on mount; unmount closes it.
// - controlled (`controlledOpen` given): the effect keeps the element in
//   sync with the boolean — showModal on open, close() on close — so the
//   component can stay mounted (and keep its state) between opens.
// Programmatic closes go through the returned close() so focus return and
// the close event run the native path instead of abrupt node removal.
export function useModalDialog(onClose: () => void, controlledOpen?: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const close = useCallback(() => {
    const dialog = ref.current;
    if (dialog && dialog.open) dialog.close();
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (controlledOpen === undefined && !dialog.open) dialog.showModal();
    // No unmount cleanup close(): React removes the node anyway, and firing
    // close() here would emit `close` during StrictMode remount cleanup,
    // flipping the open flag off permanently. Programmatic closes go
    // through the returned close() so the native path runs first.
  }, [controlledOpen]);

  useEffect(() => {
    if (controlledOpen === undefined) return;
    const dialog = ref.current;
    if (!dialog) return;
    if (controlledOpen && !dialog.open) dialog.showModal();
    if (!controlledOpen && dialog.open) dialog.close();
  }, [controlledOpen]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const outside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const down = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const up = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', down);
    dialog.addEventListener('pointerup', up);
    return () => {
      dialog.removeEventListener('pointerdown', down);
      dialog.removeEventListener('pointerup', up);
    };
  }, []);

  return {
    ref,
    close,
    dialogProps: {
      onClose: () => onCloseRef.current(),
      ...({ closedby: 'any' } as Record<string, string>),
    },
  };
}
