import type { Orientation } from '../model/types.ts';

export type DragTargetState = 'valid' | 'invalid' | 'neutral';

export type DragPayload =
  | { readonly kind: 'length-group'; readonly orientation: Orientation; readonly length: number; readonly label: string }
  | { readonly kind: 'composed-bubble'; readonly bubbleId: string; readonly orientation: Orientation; readonly slots: readonly number[]; readonly label: string }
  | { readonly kind: 'bubble-slot'; readonly bubbleId: string; readonly slotIndex: number; readonly length: number; readonly label: string }
  | { readonly kind: 'word'; readonly wordId: string; readonly orientation: Orientation; readonly text: string; readonly label: string }
  | { readonly kind: 'cluster'; readonly anchorWordId: string; readonly label: string }
  | { readonly kind: 'bubble'; readonly bubbleId: string; readonly orientation: Orientation; readonly slots: readonly number[]; readonly label: string };

export type DragHandlers = {
  readonly onStart?: (payload: DragPayload) => void;
  readonly classifyTarget?: (payload: DragPayload, target: HTMLElement) => DragTargetState;
  readonly onHover?: (payload: DragPayload, target: HTMLElement | null, state: DragTargetState) => void;
  readonly onDrop?: (payload: DragPayload, target: HTMLElement | null, state: DragTargetState) => void;
  readonly onCancel?: (payload: DragPayload) => void;
};

let activeGhost: HTMLElement | null = null;
let currentHoverEl: HTMLElement | null = null;
let suppressNextClickUntil = 0;

export function shouldSuppressClick(): boolean {
  return Date.now() < suppressNextClickUntil;
}

function clearTargetClasses(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove('is-drop-hover', 'is-drop-valid', 'is-drop-invalid');
}

function removeGhost(): void {
  if (activeGhost) {
    activeGhost.remove();
    activeGhost = null;
  }
  clearTargetClasses(currentHoverEl);
  currentHoverEl = null;
}

function findDropTarget(x: number, y: number, selector: string): HTMLElement | null {
  const els = document.elementsFromPoint(x, y);
  for (const el of els) {
    if (el instanceof HTMLElement) {
      if (el.matches(selector)) return el;
      const closest = el.closest<HTMLElement>(selector);
      if (closest) return closest;
    }
  }
  return null;
}

export function bindPointerDrag(
  element: HTMLElement,
  payload: DragPayload,
  dropSelector: string,
  handlers: DragHandlers,
): void {
  element.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    const target = ev.target as HTMLElement | null;
    if (target && target !== element && target.closest('button, input, textarea, select')) {
      return;
    }

    const startX = ev.clientX;
    const startY = ev.clientY;
    let dragging = false;
    let lastTarget: HTMLElement | null = null;
    let lastState: DragTargetState = 'neutral';

    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      element.classList.remove('is-dragging-src');
      removeGhost();
    };

    const onMove = (moveEv: PointerEvent): void => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 6) return;
        dragging = true;
        element.classList.add('is-dragging-src');
        const ghost = document.createElement('div');
        ghost.className = `drag-ghost drag-kind-${payload.kind}`;
        if (
          payload.kind === 'word' ||
          payload.kind === 'bubble' ||
          payload.kind === 'length-group' ||
          payload.kind === 'composed-bubble'
        ) {
          ghost.classList.add(payload.orientation === 'H' ? 'is-h' : 'is-v');
        }
        ghost.textContent = payload.label;
        ghost.style.left = `${moveEv.clientX}px`;
        ghost.style.top = `${moveEv.clientY}px`;
        document.body.appendChild(ghost);
        activeGhost = ghost;
        handlers.onStart?.(payload);
      }

      if (activeGhost) {
        activeGhost.style.left = `${moveEv.clientX}px`;
        activeGhost.style.top = `${moveEv.clientY}px`;
      }

      const dropEl = findDropTarget(moveEv.clientX, moveEv.clientY, dropSelector);
      const nextState: DragTargetState = dropEl
        ? (handlers.classifyTarget?.(payload, dropEl) ?? 'valid')
        : 'neutral';

      if (dropEl !== lastTarget || nextState !== lastState) {
        if (lastTarget && lastTarget !== dropEl) clearTargetClasses(lastTarget);
        if (dropEl) {
          clearTargetClasses(dropEl);
          if (nextState === 'valid') dropEl.classList.add('is-drop-valid');
          else if (nextState === 'invalid') dropEl.classList.add('is-drop-invalid');
          else dropEl.classList.add('is-drop-hover');
        }
        if (activeGhost) {
          activeGhost.classList.toggle('is-ghost-invalid', nextState === 'invalid');
        }
        lastTarget = dropEl;
        lastState = nextState;
        currentHoverEl = dropEl;
        handlers.onHover?.(payload, dropEl, nextState);
      }
    };

    const onUp = (upEv: PointerEvent): void => {
      if (!dragging) {
        cleanup();
        return;
      }
      suppressNextClickUntil = Date.now() + 180;
      const dropEl = findDropTarget(upEv.clientX, upEv.clientY, dropSelector);
      const finalState: DragTargetState = dropEl
        ? (handlers.classifyTarget?.(payload, dropEl) ?? 'valid')
        : 'neutral';
      cleanup();
      handlers.onDrop?.(payload, dropEl, finalState);
    };

    const onCancel = (): void => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) handlers.onCancel?.(payload);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  });
}
