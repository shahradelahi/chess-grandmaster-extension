import { ChessColor, Piece } from '../../board';
import { GM_SOCKET_HUB_SYMBOL } from '../../symbols';
import { BaseBoard } from '../base-board';
import { LichessWebSocket } from './websocket';

export class LichessBoard extends BaseBoard {
  protected boardSelectors = ['cg-board', '.board'];

  /* ========================================================================
     STATE READING
     ======================================================================== */

  public isFlipped(): boolean {
    const wrap = document.querySelector('.cg-wrap');
    if (wrap && wrap.classList.contains('orientation-black')) return true;

    // Fallback: check file markers
    const files = document.querySelector('.files');
    if (files && files.firstElementChild?.textContent === 'h') return true;

    return false;
  }

  public getPlayerColor(): ChessColor {
    return this.isFlipped() ? 'b' : 'w';
  }

  public getActiveColor(): ChessColor {
    // 1. Standard Live Game Check
    const message = document.querySelector('.round__app .message');
    if (message && message.textContent && message.textContent.toLowerCase().includes('your turn')) {
      return this.getPlayerColor();
    }

    // 2. Puzzle Mode Check
    const puzzleInstruction = document.querySelector('.puzzle__feedback .instruction');
    if (puzzleInstruction && puzzleInstruction.textContent) {
      const text = puzzleInstruction.textContent.toLowerCase();
      // Puzzles have two main active states:
      // A. "Your turn" (Initial state)
      // B. "Best move! Keep going..." (Intermediate state after a correct move)
      if (text.includes('your turn') || text.includes('keep going')) {
        return this.getPlayerColor();
      }
    }

    // 3. Clock Checks
    const whiteClock = document.querySelector('.rclock-white');
    const blackClock = document.querySelector('.rclock-black');
    if (whiteClock?.classList.contains('running')) return 'w';
    if (blackClock?.classList.contains('running')) return 'b';

    const bottomClock = document.querySelector('.rclock-bottom>.rclock-turn__text');
    if (bottomClock !== null) return this.getPlayerColor();
    const topClock = document.querySelector('.rclock-top>.rclock-turn__text');
    if (topClock !== null) return this.getOpponentColor();

    return 'w';
  }

  public isGameStarted(): boolean {
    const board = this.getBoardElement();
    if (!board) return false;
    return board.querySelectorAll('piece').length > 2;
  }

  public isGameOver(): boolean {
    if (document.querySelector('.result-wrap')) return true;
    if (document.querySelector('.meta .status')) return true;
    return false;
  }

  public isDraggingPiece(): boolean {
    const board = this.getBoardElement();
    return !!board?.querySelector('piece.dragging');
  }

  public isVsComputer(): boolean {
    // 1. Check for "AI" or "Stockfish" in opponent name
    const opponent = document.querySelector('.ruser-top .user-link');
    if (opponent?.textContent?.toLowerCase().includes('stockfish')) return true;
    if (opponent?.textContent?.toLowerCase().includes('ai level')) return true;

    // 2. Check for "Training" / "Puzzle" breadcrumbs
    if (document.querySelector('body.puzzle')) return true;

    return false;
  }

  /* ========================================================================
     FEN PARSING
     ======================================================================== */

  protected readPiecesFromDOM(board: Element): Piece[] {
    const pieces: Piece[] = [];
    const domPieces = Array.from(board.querySelectorAll('piece'));
    const isFlipped = this.isFlipped();
    const boardRect = board.getBoundingClientRect();
    const sqSize = boardRect.width / 8;

    const map: Record<string, Piece['type']> = {
      pawn: 'p',
      knight: 'n',
      bishop: 'b',
      rook: 'r',
      queen: 'q',
      king: 'k',
    };

    domPieces.forEach((el) => {
      const cls = Array.from(el.classList);
      const color = cls.includes('white') ? 'w' : 'b';
      const typeKey = Object.keys(map).find((k) => cls.includes(k));
      if (!typeKey) return;
      const type = map[typeKey];

      const inlineTransform = el.getAttribute('style');
      let x = 0,
        y = 0;

      if (inlineTransform) {
        const match = inlineTransform.match(/translate\(([\d.]+)px(?:,\s*([\d.]+)px)?\)/);
        if (match) {
          x = parseFloat(match[1]);
          y = match[2] ? parseFloat(match[2]) : 0;
        }
      }

      let col = Math.round(x / sqSize);
      let row = Math.round(y / sqSize);

      if (isFlipped) {
        col = 7 - col;
        row = 7 - row;
      }

      pieces.push({ color, type, col, row });
    });

    return pieces;
  }

  /* ========================================================================
     MOVE EXECUTION (WebSocket)
     ======================================================================== */

  public async makeMove(moveStr: string): Promise<boolean> {
    const hub = (window as any)[GM_SOCKET_HUB_SYMBOL];
    if (!hub) {
      console.error('[LichessBoard] Socket Hub not initialized.');
      return false;
    }

    const gameSocket = Array.from(hub).find(
      (s: any) => s.isLichessPlay && s.readyState === WebSocket.OPEN
    ) as LichessWebSocket | undefined;

    if (gameSocket && typeof gameSocket.sendMove === 'function') {
      gameSocket.sendMove(moveStr);
      return true;
    }
    return false;
  }
}
