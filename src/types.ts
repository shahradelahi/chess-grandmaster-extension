import { GrandmasterConfig } from './config';

export type GMCommand =
  | { type: 'GET_STATUS' }
  | { type: 'TOGGLE_AUTO' }
  | { type: 'TOGGLE_AUTO_HINT' }
  | { type: 'TOGGLE_OVERLAY' }
  | { type: 'SUGGEST_MOVE' }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<GrandmasterConfig> };

export interface GMStatus {
  isConnected: boolean;
  isBoardDetected: boolean;
  isRunning: boolean;
  isAutoHinting: boolean;
  isOverlayVisible: boolean;
  fen: string | null;
  settings: GrandmasterConfig;
  supported: boolean;
}

export type GMResponse = { type: 'STATUS'; payload: GMStatus } | { type: 'PONG' };

/* ========================================================================
   ENGINE PROTOCOL
   ======================================================================== */

export type EngineRequest =
  | { type: 'ENGINE_INIT' }
  | { type: 'ENGINE_GO'; payload: { fen: string; depth: number; multipv: number } }
  | { type: 'ENGINE_STOP' };

export type EngineResponse =
  | { type: 'ENGINE_READY' }
  | { type: 'ENGINE_INFO'; payload: any } // The parsed UCI info object
  | { type: 'ENGINE_BEST_MOVE'; payload: { bestMove: string; ponderMove?: string } };

// Wrapper for the Bridge (Window <-> Content <-> Background)
export type BridgeMessage =
  | {
      source: 'GM_PAGE' | 'GM_CONTENT';
      type: 'ENGINE_REQ';
      data: EngineRequest;
    }
  | {
      source: 'GM_BACKGROUND' | 'GM_CONTENT' | 'GM_OFFSCREEN';
      type: 'ENGINE_RES';
      data: EngineResponse;
    };
