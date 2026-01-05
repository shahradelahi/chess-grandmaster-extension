import { getExpectedBrowserApi } from './browser';
import { StockfishBackend } from './stockfish';
import { BridgeMessage } from './types';

const api = getExpectedBrowserApi();

const ENGINE_PATH = './stockfish/stockfish-17.1-lite.js';

let engine: StockfishBackend | null = null;
let activeTabId: number | null = null;

function getEngine() {
  if (!engine) {
    console.log('[BG] Spawning Stockfish...');
    engine = new StockfishBackend(ENGINE_PATH, (response) => {
      // Broadcast result back to the active tab
      if (activeTabId !== null) {
        api.tabs
          .sendMessage(activeTabId, {
            source: 'GM_BACKGROUND',
            type: 'ENGINE_RES',
            data: response,
          })
          .catch(() => {
            // Tab probably closed
            activeTabId = null;
          });
      }
    });
  }
  return engine;
}

api.runtime.onInstalled.addListener(() => {
  console.log('Grandmaster installed.');
});

// Message Listener
api.runtime.onMessage.addListener((msg: BridgeMessage, sender) => {
  if (msg.type === 'ENGINE_REQ' && msg.source === 'GM_CONTENT') {
    // Update active tab ID so we know where to send answers
    if (sender.tab?.id) {
      activeTabId = sender.tab.id;
    }

    getEngine().processCommand(msg.data);
  }

  // Handle responses from Offscreen
  if (msg.source === 'GM_OFFSCREEN' && msg.type === 'ENGINE_RES') {
    getEngine().handleOffscreenMessage(msg.data);
  }
});

// Keep Alive
api.alarms.create('keep-alive', { periodInMinutes: 0.5 });
api.alarms.onAlarm.addListener(() => {
  // No-op to keep SW alive
});
