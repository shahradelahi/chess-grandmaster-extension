import delay from '@se-oss/delay';

import { ChessColor, Piece } from '../../board';
import { GM_PLAY_SYMBOL } from '../../symbols';
import { getSquareCoordinates } from '../../utils/chess';
import { getRandomOffset } from '../../utils/graphics';
import { BaseBoard } from '../base-board';

export class ChessBoard extends BaseBoard {
  protected boardSelectors: string[] = ['wc-chess-board', '.board'];

  /* ========================================================================
     STATE READING (Platform Specific)
     ======================================================================== */

  public isFlipped(): boolean {
    const board = this.getBoardElement();
    if (!board) return false;
    return board.classList.contains('flipped');
  }

  public getPlayerColor(): ChessColor {
    const bottomPlayer = document.querySelector(
      '#board-layout-player-bottom wc-captured-pieces[player-color]'
    );
    if (bottomPlayer) {
      const colorAttr = bottomPlayer.getAttribute('player-color');
      if (colorAttr === '1') return 'w';
      if (colorAttr === '2') return 'b';
    }
    return this.isFlipped() ? 'b' : 'w';
  }

  public getActiveColor(): ChessColor {
    const activeClock = document.querySelector('.clock-player-turn');
    if (activeClock) {
      if (activeClock.classList.contains('clock-white')) return 'w';
      if (activeClock.classList.contains('clock-black')) return 'b';
    }

    if (
      !document.querySelector('#board-layout-player-bottom') &&
      !document.querySelector('#board-layout-player-top')
    ) {
      return this.isFlipped() ? 'b' : 'w';
    }

    // Heuristic fallback for analysis board
    const board = this.getBoardElement();
    if (!board) return this.isFlipped() ? 'b' : 'w';

    const highlights = Array.from(board.querySelectorAll('.highlight'));
    if (highlights.length === 0) return 'w';

    // Heuristic: Try to determine turn based on last moved piece highlight
    let lastMovedColor: ChessColor | null = null;
    for (const hl of highlights) {
      const sqClass = Array.from(hl.classList).find((c) => /^square-\d{2}$/.test(c));
      if (!sqClass) continue;

      const piece = board.querySelector(`.piece.${sqClass}`);
      if (piece) {
        const classes = Array.from(piece.classList);
        if (classes.some((c) => /^w[prnbqk]$/.test(c))) lastMovedColor = 'w';
        else if (classes.some((c) => /^b[prnbqk]$/.test(c))) lastMovedColor = 'b';
        if (lastMovedColor) break;
      }
    }

    // If white last moved, it's black's turn
    if (lastMovedColor === 'w') return 'b';
    if (lastMovedColor === 'b') return 'w';

    // Default fallback
    return this.isFlipped() ? 'b' : 'w';
  }

  public isGameStarted(): boolean {
    const botPlayBtn = document.querySelector('[data-cy="bot-selection-cta-button"]');
    if (botPlayBtn) return false;

    const livePlayBtn = document.querySelector('.ui_v5-button-primary.ui_v5-button-large');
    if (livePlayBtn && livePlayBtn.textContent?.includes('Play')) return false;

    const board = this.getBoardElement();
    if (!board) return false;

    // Simple check: are there pieces?
    return board.querySelectorAll('.piece').length > 2;
  }

  public isGameOver(): boolean {
    if (document.querySelector('.game-over-modal-content')) return true;
    if (document.querySelector('.game-result-component')) return true;
    return false;
  }

  public isDraggingPiece(): boolean {
    const board = this.getBoardElement();
    return !!board?.querySelector('.piece.dragging');
  }

  public isVsComputer(): boolean {
    if (window.location.pathname.includes('/play/computer')) return true;

    if (document.querySelector('.user-tagline-bot')) return true;

    return false;
  }

  /* ========================================================================
     FEN PARSING
     ======================================================================== */

  protected readPiecesFromDOM(board: Element): Piece[] {
    const map: Record<string, Piece['type']> = {
      p: 'p',
      n: 'n',
      b: 'b',
      r: 'r',
      q: 'q',
      k: 'k',
    };
    const domPieces = Array.from(board.querySelectorAll('.piece'));
    const results: Piece[] = [];

    for (const el of domPieces) {
      const cls = Array.from(el.classList);
      const pCode = cls.find((c) => /^[wb][prnbqk]$/.test(c));
      const sCode = cls.find((c) => /^square-(\d)(\d)$/.test(c));

      if (!pCode || !sCode) continue;

      const [, fStr, rStr] = sCode.match(/^square-(\d)(\d)$/) || [];
      const col = parseInt(fStr) - 1;
      const rank = parseInt(rStr);
      const row = 8 - rank;

      if (col >= 0 && col <= 7 && row >= 0 && row <= 7) {
        results.push({
          color: pCode[0] as ChessColor,
          type: map[pCode[1]],
          col,
          row,
        });
      }
    }
    return results;
  }

  /* ========================================================================
     MOVE EXECUTION (Hybrid: Direct Hook + Click Trigger)
     ======================================================================== */

  public async makeMove(moveStr: string): Promise<boolean> {
    // 1. SIGNAL THE HOOK (Direct Call)
    if (typeof (window as any)[GM_PLAY_SYMBOL] === 'function') {
      (window as any)[GM_PLAY_SYMBOL](moveStr);
    } else {
      console.warn('[Grandmaster] gm_play hook not found. Move execution might fail.');
    }

    // 2. TRIGGER THE UI (Dummy clicks)
    // This is still needed because Chess.com's UI needs to "believe" a user interaction happened
    // to update the visuals immediately, even though the socket payload is hijacked.
    const from = moveStr.slice(0, 2);
    const to = moveStr.slice(2, 4);
    const promotion = moveStr.slice(4) || null;

    if (!(await this.clickSquare(from))) return false;
    await delay(100 + Math.random() * 50);
    if (!(await this.clickSquare(to))) return false;

    if (promotion) {
      await delay(300);
      const activeColor = this.getActiveColor();
      const promoSelector = `.promotion-piece.${activeColor}${promotion}`;
      const promoPiece = document.querySelector(promoSelector);
      if (promoPiece) {
        const rect = promoPiece.getBoundingClientRect();
        const x = rect.left + rect.width / 2 + getRandomOffset(rect.width);
        const y = rect.top + rect.height / 2 + getRandomOffset(rect.height);
        await this.clickAtCoords(x, y);
      }
    }
    return true;
  }

  private async clickSquare(squareAlg: string): Promise<boolean> {
    const coords = this.getSquareClickCoords(squareAlg);
    if (!coords) return false;
    await this.clickAtCoords(coords.x, coords.y);
    return true;
  }

  private async clickAtCoords(x: number, y: number) {
    if (this.containerManager) this.containerManager.setBlockerVisibility(false);
    const element = document.elementFromPoint(x, y);
    if (this.containerManager) this.containerManager.setBlockerVisibility(true);

    if (!element) return;

    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1,
    };
    element.dispatchEvent(new PointerEvent('pointerdown', { ...opts, isPrimary: true }));
    element.dispatchEvent(new MouseEvent('mousedown', opts));
    await delay(40);
    element.dispatchEvent(new PointerEvent('pointerup', { ...opts, isPrimary: true }));
    element.dispatchEvent(new MouseEvent('mouseup', opts));
    element.dispatchEvent(new MouseEvent('click', opts));
  }

  private getSquareClickCoords(square: string) {
    const board = this.getBoardElement();
    if (!board) return null;

    const coords = getSquareCoordinates(square, this.isFlipped());
    if (!coords) return null;

    const rect = board.getBoundingClientRect();
    const squareWidth = rect.width / 8;
    const squareHeight = rect.height / 8;

    return {
      x: rect.left + coords.col * squareWidth + squareWidth / 2 + getRandomOffset(squareWidth),
      y: rect.top + coords.row * squareHeight + squareHeight / 2 + getRandomOffset(squareHeight),
    };
  }
}
