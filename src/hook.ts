import { ChessComWebSocket } from './boards/chess/websocket';
import { LichessWebSocket } from './boards/lichess/websocket';
import { CHESS_COM_HOSTNAME, LICHESS_ORG_HOSTNAME } from './constants';

(function () {
  const host = window.location.hostname;

  if (host.includes(LICHESS_ORG_HOSTNAME)) {
    console.log('[Grandmaster] Installing Lichess WebSocket Hook...');
    (window as any).WebSocket = LichessWebSocket;
  } else if (host.includes(CHESS_COM_HOSTNAME)) {
    console.log('[Grandmaster] Installing Chess.com WebSocket Hook...');
    (window as any).WebSocket = ChessComWebSocket;
  }
})();
