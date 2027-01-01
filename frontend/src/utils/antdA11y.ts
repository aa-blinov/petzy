/**
 * Modal accessibility helper for bottom sheets and full-screen overlays (`.md-sheet`, `.app-modal`).
 *
 * Hides `#root` from screen readers while a modal layer is visible, traps `Tab` inside the top
 * modal, and restores focus to the opening element when the modal closes during keyboard navigation.
 */

const MODAL = '.app-modal, .md-sheet';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select, textarea, md-filled-button:not([disabled]), md-outlined-button:not([disabled]), md-text-button:not([disabled]), md-filled-tonal-button:not([disabled]), md-filter-chip:not([disabled]), md-icon-button:not([disabled]), md-switch:not([disabled]), md-checkbox:not([disabled]), md-slider:not([disabled]), [tabindex]:not([tabindex="-1"])';

const isShown = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const shownModals = () => Array.from(document.querySelectorAll<HTMLElement>(MODAL)).filter(isShown);
const focusablesIn = (modal: HTMLElement) => Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isShown);

let usingKeyboard = false;
let opener: HTMLElement | null = null;

function syncModal() {
  const root = document.getElementById('root');
  if (!root) return;
  const modals = shownModals();
  if (modals.length > 0) {
    if (root.getAttribute('aria-hidden') === 'true') return;
    opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    root.setAttribute('aria-hidden', 'true');
    if (usingKeyboard) {
      const top = modals[modals.length - 1];
      (focusablesIn(top)[0] ?? top).focus({ preventScroll: true });
    }
  } else if (root.hasAttribute('aria-hidden')) {
    root.removeAttribute('aria-hidden');
    if (usingKeyboard && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
  }
}

export function installAntdA11y() {
  let queued = false;
  const queueModalSync = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      syncModal();
    });
  };
  const nodeTouchesModal = (node: Node): boolean => {
    if (!(node instanceof Element)) return false;
    return node.matches(MODAL) || node.closest(MODAL) !== null || (node.childElementCount > 0 && node.querySelector(MODAL) !== null);
  };

  new MutationObserver((mutations) => {
    const root = document.getElementById('root');
    const modalOpen = root?.getAttribute('aria-hidden') === 'true';
    const relevant =
      modalOpen ||
      mutations.some((m) => {
        if (m.type === 'attributes') return nodeTouchesModal(m.target);
        for (const node of m.addedNodes) {
          if (nodeTouchesModal(node)) return true;
        }
        for (const node of m.removedNodes) {
          if (nodeTouchesModal(node)) return true;
        }
        return false;
      });
    if (relevant) queueModalSync();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });

  document.addEventListener('pointerdown', () => { usingKeyboard = false; }, true);
  document.addEventListener('keydown', (e) => {
    usingKeyboard = true;
    if (e.key !== 'Tab') return;
    const modals = shownModals();
    if (modals.length === 0) return;
    const top = modals[modals.length - 1];
    const items = focusablesIn(top);
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!top.contains(active)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }, true);
}
