export function getBrowserApi(): typeof chrome | typeof browser | null {
  return typeof browser !== 'undefined' ? browser : typeof chrome !== 'undefined' ? chrome : null;
}

export function getExpectedBrowserApi(): typeof chrome | typeof browser {
  const api = getBrowserApi();
  if (!api || !api.runtime) {
    throw new Error('Extension runtime API not found');
  }
  return api;
}

// Declaration for Firefox's specific global function
declare const cloneInto: (obj: any, targetScope: any, options?: any) => any;

// Helper to clone objects for Firefox page context
export const cloneToPage = (data: any) => {
  if (typeof cloneInto === 'function') {
    try {
      return cloneInto(data, document.defaultView || window);
    } catch (e) {
      console.warn('[Grandmaster] cloneInto failed, falling back to raw data', e);
    }
  }
  return data;
};
