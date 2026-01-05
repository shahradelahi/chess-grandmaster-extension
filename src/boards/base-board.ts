import EventEmitter from 'eventemitter3';

import {
  Arrow,
  BoardAdapter,
  BoardEvents,
  ChessColor,
  GameSnapshot,
  HintColors,
  Piece,
} from '../board';
import { ArrowManager } from '../ui/arrow-manager';
import { BoardContainerManager } from '../ui/board-container';
import { debounce } from '../utils/debounce';

export abstract class BaseBoard extends EventEmitter<BoardEvents> implements BoardAdapter {
  protected abstract boardSelectors: string[];
  protected containerManager: BoardContainerManager | null = null;
  protected arrowManager: ArrowManager | null = null;

  // Observer State
  #boardObserver: MutationObserver | null = null;
  #currentObservedElement: Element | null = null;
  #connectionCheckTimer: number | null = null;

  #lastFen: string | null = null;
  #lastGameOver: boolean = false;
  private debouncedCheckState: () => void;

  constructor() {
    super();

    this.debouncedCheckState = debounce(() => this.checkStateChange(), 150);

    // Defer initialization
    setTimeout(() => {
      // Only initialize container if board exists to avoid console errors
      if (this.isBoardDetected()) {
        this.containerManager = new BoardContainerManager(this.boardSelectors);
        this.ensureVisuals();
      }
      this.initObserver();
      this.startConnectionCheck(); // Start the heartbeat
    }, 0);
  }

  /**
   * Abstract methods that platform-specific boards must implement
   */
  public abstract getPlayerColor(): ChessColor;
  public abstract getActiveColor(): ChessColor;
  public abstract isFlipped(): boolean;
  public abstract isGameStarted(): boolean;
  public abstract isGameOver(): boolean;
  public abstract isVsComputer(): boolean;
  public abstract isDraggingPiece(): boolean;
  public abstract makeMove(moveStr: string): Promise<boolean>;

  /**
   * Abstract method to read pieces from the specific DOM structure.
   */
  protected abstract readPiecesFromDOM(board: Element): Piece[];

  public getOpponentColor(): ChessColor {
    return this.getPlayerColor() === 'w' ? 'b' : 'w';
  }

  public isOurTurn(): boolean {
    return this.getActiveColor() === this.getPlayerColor();
  }

  public isBoardDetected(): boolean {
    return !!this.getBoardElement();
  }

  public getFEN(): string | null {
    const board = this.getBoardElement();
    if (!board) return null;

    const pieces = this.readPiecesFromDOM(board);
    const active = this.getActiveColor();

    return this.piecesToFEN(pieces, active);
  }

  /**
   * Helper to get the actual DOM element of the board
   */
  protected getBoardElement(): Element | null {
    for (const selector of this.boardSelectors) {
      const el = document.querySelector(selector);
      if (el) return el;
    }
    return null;
  }

  /* ========================================================================
   OBSERVER LOGIC
   ======================================================================== */

  /**
   * specific element instance checking to handle SPA navigation/DOM replacement
   */
  private startConnectionCheck() {
    if (this.#connectionCheckTimer) clearInterval(this.#connectionCheckTimer);

    // Check every second if the board element has been swapped out
    this.#connectionCheckTimer = window.setInterval(() => {
      const currentEl = this.getBoardElement();

      // If we didn't have a container manager but now we have a board, init it
      if (currentEl && !this.containerManager) {
        this.containerManager = new BoardContainerManager(this.boardSelectors);
        this.ensureVisuals();
      }

      // If the element in the DOM is different from what we are observing
      if (currentEl !== this.#currentObservedElement) {
        if (currentEl) {
          // New board detected
          console.debug('[Grandmaster] Board element replaced. Re-initializing observer.');
          this.initObserver();
        } else {
          // Board disappeared (navigating?), clear ref
          this.#currentObservedElement = null;
        }
      }
    }, 1000);
  }

  private initObserver() {
    const boardEl = this.getBoardElement();

    if (this.#currentObservedElement === boardEl && boardEl !== null) return;

    if (this.#boardObserver) this.#boardObserver.disconnect();

    if (!boardEl) {
      this.#currentObservedElement = null;
      return;
    }

    this.#currentObservedElement = boardEl;
    this.#boardObserver = new MutationObserver(() => {
      this.debouncedCheckState();
    });

    // We watch childList (pieces added/removed) and attributes (style/class changes for moves)
    this.#boardObserver.observe(boardEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });

    this.debouncedCheckState();
  }

  private checkStateChange() {
    const currentFen = this.getFEN();
    const isGameOver = this.isGameOver();

    // FEN usually includes move counters.
    // If the board position + active color changed, we emit.
    if (currentFen !== this.#lastFen || isGameOver !== this.#lastGameOver) {
      this.#lastFen = currentFen;
      this.#lastGameOver = isGameOver;

      const playerColor = this.getPlayerColor();
      const activeColor = this.getActiveColor();

      const snapshot: GameSnapshot = {
        fen: currentFen,
        isGameOver,
        isOurTurn: activeColor === playerColor,
        playerColor,
        isFlipped: this.isFlipped(),
        isDraggingPiece: this.isDraggingPiece(),
      };

      this.emit('update', snapshot);
    }
  }

  /* ========================================================================
     SHARED VISUALS (Arrows, Hints, Overlays)
     ======================================================================== */

  protected ensureVisuals() {
    if (!this.containerManager) return;

    const overlay = this.containerManager.getOverlayElement();
    if (overlay && !this.arrowManager) {
      this.arrowManager = new ArrowManager(overlay);
    }
  }

  public showArrow(arrow: Arrow) {
    this.ensureVisuals();
    if (this.arrowManager) {
      this.arrowManager.draw(arrow, this.isFlipped());
    }
  }

  public clearArrows(keepBest: boolean = false) {
    if (this.arrowManager) {
      this.arrowManager.clearArrows(keepBest);
    }
  }

  public showHint(from: string, to: string, colors?: HintColors) {
    this.ensureVisuals();
    if (this.arrowManager) {
      this.arrowManager.clearHints();

      const isFlipped = this.isFlipped();
      const cFrom = colors?.from || '#ffff00';
      const cTo = colors?.to || '#00ff00';

      if (from) this.arrowManager.drawHint(from, cFrom, isFlipped, 'from');
      if (to) this.arrowManager.drawHint(to, cTo, isFlipped, 'to');
    }
  }

  public clearHints() {
    if (this.arrowManager) {
      this.arrowManager.clearHints();
    }
  }

  public updateEvaluation(score: { type: 'cp' | 'mate'; value: number }, isFlipped: boolean) {
    if (this.containerManager) {
      this.containerManager.updateEvaluation(score, this.getActiveColor(), isFlipped);
    }
  }

  public hideEvaluation() {
    if (this.containerManager) {
      this.containerManager.hideEvaluation();
    }
  }

  /* ========================================================================
     BLOCK OVERLAY (Auto-play)
     ======================================================================== */

  public createBlockOverlay() {
    if (this.containerManager) {
      this.containerManager.toggleInputBlock(true);
    }
  }

  public destroyBlockOverlay() {
    if (this.containerManager) {
      this.containerManager.toggleInputBlock(false);
    }
  }

  public destroy() {
    if (this.#boardObserver) {
      this.#boardObserver.disconnect();
      this.#boardObserver = null;
    }
    if (this.#connectionCheckTimer) {
      clearInterval(this.#connectionCheckTimer);
      this.#connectionCheckTimer = null;
    }
    this.removeAllListeners();
    if (this.containerManager) {
      this.containerManager.toggleInputBlock(false);
      this.containerManager.hideEvaluation();
    }
    if (this.arrowManager) {
      this.arrowManager.clearArrows();
      this.arrowManager.clearHints();
    }
  }

  /* ========================================================================
     SHARED UTILS
     ======================================================================== */

  /**
   * Converts a list of Pieces into a FEN string.
   */
  protected piecesToFEN(pieces: Piece[], activeColor: string): string {
    const grid: (string | null)[][] = Array.from({ length: 8 }, () => Array(8).fill(null));

    pieces.forEach((p) => {
      if (p.col >= 0 && p.col <= 7 && p.row >= 0 && p.row <= 7) {
        grid[p.row][p.col] = p.color === 'w' ? p.type.toUpperCase() : p.type.toLowerCase();
      }
    });

    const rows = grid.map((row) => {
      let empty = 0;
      let res = '';
      row.forEach((cell) => {
        if (!cell) empty++;
        else {
          if (empty > 0) res += empty;
          empty = 0;
          res += cell;
        }
      });
      if (empty > 0) res += empty;
      return res;
    });

    return `${rows.join('/')} ${activeColor} - - 0 1`;
  }
}
