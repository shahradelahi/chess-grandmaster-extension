import { injectStylesToShadowRoot } from '../utils/dom';

export const GM_HOST_SYMBOL = Symbol('GM_HOST');

export interface StealthHostOptions {
  position?: 'fixed' | 'absolute';
  zIndex?: string;
  pointerEvents?: 'none' | 'all' | 'auto';
  fullScreen?: boolean;
}

export interface StealthHostResult {
  host: HTMLElement;
  shadow: ShadowRoot;
}

/**
 * Creates a stealthy host element with a closed Shadow DOM.
 * This is used to inject extension UI without being easily detectable by page scripts.
 */
export function createStealthHost(options: StealthHostOptions = {}): StealthHostResult {
  const host = document.createElement('div');

  // Tag the host element
  (host as any)[GM_HOST_SYMBOL] = true;

  // Stealth: Use a random ID to prevent detection by ID scraping
  host.id = Math.random().toString(36).substring(2, 15);

  host.style.position = options.position || 'absolute';
  host.style.zIndex = options.zIndex || '99999';
  host.style.pointerEvents = options.pointerEvents || 'none';
  host.style.top = '0';
  host.style.left = '0';

  if (options.fullScreen) {
    host.style.width = '100vw';
    host.style.height = '100vh';
  } else {
    host.style.width = '0';
    host.style.height = '0';
  }

  (document.body || document.documentElement).appendChild(host);

  // Stealth: Use closed mode so page scripts cannot access the shadow root
  const shadow = host.attachShadow({ mode: 'closed' });

  injectStylesToShadowRoot(shadow);

  return { host, shadow };
}
