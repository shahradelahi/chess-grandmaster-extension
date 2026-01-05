import type { LichessWebSocket } from './boards/lichess/websocket';
import type { Grandmaster } from './grandmaster';
import { GM_NEXT_MOVE_SYMBOL, GM_PLAY_SYMBOL, GM_SOCKET_HUB_SYMBOL, GM_SYMBOL } from './symbols';

declare global {
  interface Window {
    [GM_SYMBOL]?: Grandmaster;
    [GM_SOCKET_HUB_SYMBOL]?: Set<LichessWebSocket>;
    /**
     * Direct bridge to the Chess.com WebSocket hook.
     * Queues a move to be injected into the next outgoing packet.
     */
    [GM_PLAY_SYMBOL]?: (move: string) => void;
    [GM_NEXT_MOVE_SYMBOL]?: string | null;
  }
  interface ImportMetaEnv {
    IS_MARKETPLACE: boolean;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}
