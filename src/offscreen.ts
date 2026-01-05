import { EngineResponse } from './types';

const WORKER_URL = 'stockfish/stockfish-17.1-lite.js';

let worker: Worker | null = null;

function initWorker() {
  if (worker) return;
  worker = new Worker(WORKER_URL);

  worker.onmessage = (e) => {
    // Forward Worker messages to Background
    const msg = e.data;
    if (typeof msg === 'string') {
      handleWorkerLine(msg);
    }
  };
}

function handleWorkerLine(line: string) {
  let response: EngineResponse | null = null;

  if (line.startsWith('info') && line.includes('pv')) {
    const info = parseUCIInfo(line);
    if (info) response = { type: 'ENGINE_INFO', payload: info };
  } else if (line.startsWith('bestmove')) {
    const parts = line.split(' ');
    response = {
      type: 'ENGINE_BEST_MOVE',
      payload: { bestMove: parts[1], ponderMove: parts[3] },
    };
  } else if (line === 'readyok') {
    response = { type: 'ENGINE_READY' };
  }

  if (response) {
    chrome.runtime.sendMessage({
      source: 'GM_OFFSCREEN',
      type: 'ENGINE_RES',
      data: response,
    });
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target === 'OFFSCREEN') {
    if (!worker) initWorker();

    const cmd = msg.payload;
    if (cmd === 'init') worker?.postMessage('uci');
    else worker?.postMessage(cmd);
  }
});

function parseUCIInfo(line: string): any {
  try {
    const parts = line.split(' ');
    const result: any = {};
    let i = 1;
    while (i < parts.length) {
      switch (parts[i]) {
        case 'depth':
          result.depth = parseInt(parts[i + 1], 10);
          i += 2;
          break;
        case 'multipv':
          result.multipv = parseInt(parts[i + 1], 10);
          i += 2;
          break;
        case 'score':
          result.score = { type: parts[i + 1], value: parseInt(parts[i + 2], 10) };
          i += 3;
          break;
        case 'pv':
          result.pv = parts.slice(i + 1).join(' ');
          i = parts.length;
          break;
        default:
          i++;
      }
    }
    if (!result.score || !result.pv) return null;
    return result;
  } catch (e) {
    return null;
  }
}
