import { cloneToPage, getExpectedBrowserApi } from './browser';
import { ConfigManager } from './config';
import { IS_MARKETPLACE } from './constants';
import { GMCommand } from './types';

(async function () {
  const api = getExpectedBrowserApi();
  const configManager = new ConfigManager();
  const config = await configManager.loadFromStorage();

  console.log('[Grandmaster] Content Script Loaded. Initializing Bridge...');

  // 1. Inject Styles
  const injectStyles = (fileName: string) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = api.runtime.getURL(fileName);
    (document.head || document.documentElement).appendChild(link);
  };
  injectStyles('styles.css');

  // 2. Inject Hook (for WebSocket interception)
  if (!IS_MARKETPLACE) {
    const script = document.createElement('script');
    script.src = api.runtime.getURL('hook.js');
    (document.head || document.documentElement).appendChild(script);
  }

  // 3. Inject Main Script (Grandmaster)
  const stylesUrl = api.runtime.getURL('styles.css');
  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.src = api.runtime.getURL('grandmaster.js');
  script.setAttribute('data-config', JSON.stringify(config));
  script.setAttribute('data-styles-url', stylesUrl);
  (document.head || document.documentElement).appendChild(script);

  /* ========================================================================
     THE BRIDGE: Extension <-> Page
     ======================================================================== */

  // 1. PAGE -> BACKGROUND (Request)
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;

    if (event.data.source === 'GM_PAGE' && event.data.type === 'ENGINE_REQ') {
      // Forward to Background
      const sendMessage = api.runtime.sendMessage as any;
      sendMessage({
        source: 'GM_CONTENT',
        type: 'ENGINE_REQ',
        data: event.data.data,
      });
    }
  });

  // 2. BACKGROUND -> PAGE (Response)
  api.runtime.onMessage.addListener((msg: any) => {
    if (msg.source === 'GM_BACKGROUND' && msg.type === 'ENGINE_RES') {
      // Forward to Page
      window.postMessage(
        cloneToPage({
          source: 'GM_CONTENT',
          type: 'ENGINE_RES',
          data: msg.data,
        }),
        '*'
      );
    }
  });

  // A. Listen for messages from Popup/Background
  api.runtime.onMessage.addListener((message: GMCommand, _sender, sendResponse) => {
    const postData = { source: 'GM_EXTENSION', payload: message };
    window.postMessage(cloneToPage(postData), '*');

    if (message.type === 'GET_STATUS') {
      const responseHandler = (e: Event) => {
        const customEvent = e as CustomEvent;
        if (customEvent.detail && customEvent.detail.type === 'STATUS_RESPONSE') {
          sendResponse({ type: 'STATUS', payload: customEvent.detail.payload });
          window.removeEventListener('gm_bridge_response', responseHandler);
        }
      };
      window.addEventListener('gm_bridge_response', responseHandler);

      const eventDetail = cloneToPage({ type: 'GET_STATUS' });
      window.dispatchEvent(new CustomEvent('gm_bridge_request', { detail: eventDetail }));

      return true; // Keep channel open
    }

    // For other commands (Toggle, Settings), we assume success and return OK.
    sendResponse({ type: 'ACK' });
    return false;
  });

  // B. Listen for Settings Saves from Page (Persistence)
  window.addEventListener('gm_save_config', (async (e: CustomEvent) => {
    if (e.detail) {
      await configManager.save(e.detail);
    }
  }) as EventListener);

  // C. Forward Diagnostics (Engine Lines) from Page to Runtime
  window.addEventListener('gm_diagnostics', ((e: CustomEvent) => {
    try {
      const sendMessage = api.runtime.sendMessage as (...args: any) => any;
      sendMessage({ type: 'DIAGNOSTICS', payload: e.detail });
    } catch (err) {
      /* ignore */
    }
  }) as EventListener);
})();
