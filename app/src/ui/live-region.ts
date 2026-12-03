const REGION_ID = 'app-live-region';

function region(): HTMLElement {
  const existing = document.getElementById(REGION_ID);
  if (existing) return existing;
  const el = document.createElement('div');
  el.id = REGION_ID;
  el.className = 'visually-hidden';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  document.body.appendChild(el);
  return el;
}

/** Announce a message to assistive technology through the single polite live region. */
export function announce(text: string): void {
  const el = region();
  // Clear first so repeating the same text is announced again.
  el.textContent = '';
  el.textContent = text;
}
