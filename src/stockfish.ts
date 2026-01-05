import { LRUCache } from '@se-oss/lru';

import { EngineConstraints } from './config';
import { EngineRequest, EngineResponse } from './types';

export interface AnalysisLine {
  move: string;
  pv: string;
  score: { type: 'cp' | 'mate'; value: number };
  mateIn?: number;
  depth: number;
}

export interface AnalysisResult {
  bestMove: string;
  ponderMove?: string;
  lines: AnalysisLine[];
  provider: 'local' | 'hybrid' | 'cache';
}

export function sortAnalysisLines(lines: AnalysisLine[]): AnalysisLine[] {
  return [...lines].sort((a, b) => {
    const scoreA =
      a.score.type === 'mate'
        ? a.score.value > 0
          ? 100000 - a.score.value
          : -100000 - a.score.value
        : a.score.value;
    const scoreB =
      b.score.type === 'mate'
        ? b.score.value > 0
          ? 100000 - b.score.value
          : -100000 - b.score.value
        : b.score.value;
    return scoreB - scoreA;
  });
}

/**
 * CLIENT: Runs in the Page Context (Grandmaster).
 * Sends commands to the Content Script -> Background.
 */
export class StockfishClient {
  private currentResolver: ((result: AnalysisResult | null) => void) | null = null;
  private currentAnalysisState: Map<number, any> = new Map();
  private _isSearching = false;
  private cache: LRUCache<string, any>;

  constructor() {
    this.cache = new LRUCache<string, any>({ max: 500, ttl: 1000 * 60 * 20 });

    // Listen for responses forwarded by Content Script
    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.source === 'GM_CONTENT' && event.data.type === 'ENGINE_RES') {
        this.handleEngineResponse(event.data.data);
      }
    });
  }

  public get isSearching() {
    return this._isSearching;
  }

  public async getHybridAnalysis(
    fen: string,
    depth: number,
    multipv: number,
    fillShallow: boolean
  ): Promise<AnalysisResult | null> {
    const maxAllowedDeepMpv = EngineConstraints.getMaxMultiPVForDepth(depth);
    const needsShallowFill = fillShallow && multipv > maxAllowedDeepMpv;

    if (!needsShallowFill) {
      const safeMpv = Math.min(multipv, maxAllowedDeepMpv);
      return this.analyzeRemote(fen, depth, safeMpv);
    }

    const deepResult = await this.analyzeRemote(fen, depth, maxAllowedDeepMpv);
    if (!deepResult) return null;

    const shallowDepth = Math.max(8, Math.floor(depth / 2));
    const shallowMpvNeeded = multipv - maxAllowedDeepMpv;

    const shallowResult = await this.analyzeRemote(fen, shallowDepth, shallowMpvNeeded);
    if (!shallowResult) return deepResult;

    const finalLines: AnalysisLine[] = [...deepResult.lines];
    const deepMoves = new Set(deepResult.lines.map((l) => l.move));

    for (const shallowLine of shallowResult.lines) {
      if (!deepMoves.has(shallowLine.move)) {
        finalLines.push(shallowLine);
      }
    }

    const sortedLines = sortAnalysisLines(finalLines);

    return {
      provider: 'hybrid',
      bestMove: deepResult.bestMove,
      ponderMove: deepResult.ponderMove,
      lines: sortedLines.slice(0, multipv),
    };
  }

  private async analyzeRemote(
    fen: string,
    depth: number,
    multipv: number
  ): Promise<AnalysisResult | null> {
    // 1. Cache Check
    const cached = this.cache.get(fen);
    if (cached && cached.depth >= depth && cached.multipv >= multipv) {
      return { ...cached.result, provider: 'cache' };
    }

    if (this._isSearching) await this.stopSearch();

    return new Promise((resolve) => {
      this.currentResolver = (result) => {
        if (result) {
          this.cache.set(fen, { result, depth, multipv });
        }
        resolve(result);
      };

      this.currentAnalysisState.clear();
      this._isSearching = true;

      // SEND COMMAND TO BRIDGE
      this.sendToBackend({
        type: 'ENGINE_GO',
        payload: { fen, depth, multipv },
      });
    });
  }

  public async stopSearch(): Promise<void> {
    if (!this._isSearching) return;
    this.sendToBackend({ type: 'ENGINE_STOP' });
    this._isSearching = false;
    if (this.currentResolver) {
      this.currentResolver(null);
      this.currentResolver = null;
    }
  }

  private sendToBackend(req: EngineRequest) {
    window.postMessage(
      {
        source: 'GM_PAGE',
        type: 'ENGINE_REQ',
        data: req,
      },
      '*'
    );
  }

  public terminate() {
    this.stopSearch();
  }

  private handleEngineResponse(res: EngineResponse) {
    if (!this._isSearching) return;

    if (res.type === 'ENGINE_INFO') {
      const info = res.payload;
      // Broadcast for Terminal UI
      window.dispatchEvent(new CustomEvent('gm_diagnostics', { detail: info }));

      const pvIndex = info.multipv || 1;
      this.currentAnalysisState.set(pvIndex, info);
    }

    if (res.type === 'ENGINE_BEST_MOVE') {
      const { bestMove, ponderMove } = res.payload;

      const rawLines: AnalysisLine[] = Array.from(this.currentAnalysisState.values()).map(
        (info) => ({
          move: info.pv.split(' ')[0],
          pv: info.pv,
          score: info.score,
          depth: info.depth,
          mateIn: info.score.type === 'mate' ? info.score.value : undefined,
        })
      );
      const lines = sortAnalysisLines(rawLines);

      const result: AnalysisResult = {
        provider: 'local', // It's effectively local calculation
        bestMove,
        ponderMove,
        lines,
      };

      this._isSearching = false;
      if (this.currentResolver) {
        this.currentResolver(result);
        this.currentResolver = null;
      }
    }
  }
}

/**
 * BACKEND: Runs in the Service Worker.
 * Hosts the Web Worker and parses UCI.
 */
export class StockfishBackend {
  private worker: Worker | null = null;
  private workerUrl: string;
  private onResponse: (res: EngineResponse) => void;
  private useOffscreen = false;
  private creatingOffscreen: Promise<void> | null = null; // Lock for race conditions

  constructor(workerUrl: string, onResponse: (res: EngineResponse) => void) {
    this.workerUrl = workerUrl;
    this.onResponse = onResponse;
    this.init();
  }

  private async init() {
    // 1. Try Native Worker (Firefox / Future Chrome)
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(this.workerUrl);
        this.worker.onmessage = (e) => this.handleWorkerMessage(e.data);
        this.worker.postMessage('uci');
        console.log('[BG] Using Native Worker');
        return;
      } catch (e) {
        console.warn('[BG] Native Worker failed, falling back to Offscreen', e);
      }
    }

    // 2. Fallback to Offscreen (Chrome)
    this.useOffscreen = true;
    try {
      await this.ensureOffscreen();
      chrome.runtime.sendMessage({ target: 'OFFSCREEN', payload: 'init' });
      console.log('[BG] Using Offscreen Document');
    } catch (e) {
      console.error('[BG] Failed to initialize Offscreen:', e);
    }
  }

  public async processCommand(req: EngineRequest) {
    if (!this.worker && !this.useOffscreen) await this.init();

    const send = async (cmd: string) => {
      if (this.worker) {
        this.worker.postMessage(cmd);
      } else if (this.useOffscreen) {
        await this.ensureOffscreen();
        chrome.runtime.sendMessage({ target: 'OFFSCREEN', payload: cmd });
      }
    };

    switch (req.type) {
      case 'ENGINE_INIT':
        await send('isready');
        break;
      case 'ENGINE_STOP':
        await send('stop');
        break;
      case 'ENGINE_GO':
        await send('stop'); // Safety stop
        await send(`position fen ${req.payload.fen}`);
        await send(`setoption name MultiPV value ${req.payload.multipv}`);
        await send(`go depth ${req.payload.depth}`);
        break;
    }
  }

  // --- Offscreen Management ---
  private async ensureOffscreen() {
    if (typeof chrome === 'undefined' || !chrome.offscreen) return;

    // 1. Check if context already exists (Chrome 116+)
    if ('getContexts' in chrome.runtime) {
      const contexts = await (chrome.runtime as any).getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL('offscreen.html')],
      });
      if (contexts.length > 0) return;
    } else {
      // Fallback for older versions or if getContexts is not available
      const hasDocument = await chrome.offscreen.hasDocument();
      if (hasDocument) return;
    }

    // 2. Prevent race conditions
    if (this.creatingOffscreen) {
      await this.creatingOffscreen;
      return;
    }

    // 3. Create with Lock
    this.creatingOffscreen = (async () => {
      try {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: [chrome.offscreen.Reason.WORKERS],
          justification: 'Chess Analysis Engine',
        });
      } catch (e: any) {
        if (!e.message.includes('Only a single offscreen')) {
          throw e;
        }
      } finally {
        this.creatingOffscreen = null;
      }
    })();

    await this.creatingOffscreen;
  }

  // --- Handlers ---

  // Handle messages coming from "src/offscreen.ts" via runtime.sendMessage
  public handleOffscreenMessage(msg: EngineResponse) {
    this.onResponse(msg);
  }

  // Handle messages coming from local native Worker
  private handleWorkerMessage(line: string) {
    if (typeof line !== 'string') return;

    if (line.startsWith('info') && line.includes('pv')) {
      const info = this.parseUCIInfo(line);
      if (info) this.onResponse({ type: 'ENGINE_INFO', payload: info });
    }

    if (line.startsWith('bestmove')) {
      const parts = line.split(' ');
      const bestMove = parts[1];
      const ponderMove = parts[3];
      this.onResponse({ type: 'ENGINE_BEST_MOVE', payload: { bestMove, ponderMove } });
    }

    if (line === 'readyok') {
      this.onResponse({ type: 'ENGINE_READY' });
    }
  }

  private parseUCIInfo(line: string): any {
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
}
