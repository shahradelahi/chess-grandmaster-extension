import EventEmitter from 'eventemitter3';

import { ChessBoard } from './boards/chess/board';
import { LichessBoard } from './boards/lichess/board';
import { CHESS_COM_HOSTNAME, GM_TAG, LICHESS_ORG_HOSTNAME } from './constants';

/* ========================================================================
   SHARED TYPES & INTERFACE
   ======================================================================== */

export type ChessColor = 'w' | 'b';

export interface Piece {
  color: ChessColor;
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  col: number; // 0-7
  row: number; // 0-7
}

export interface HintColors {
  from: string;
  to: string;
}

export interface Arrow {
  from: string;
  to: string;
  color?: string; // Optional color for the arrow
  opacity?: number; // Optional opacity for the arrow
  style?: 'classic' | 'slim' | 'bold'; // Style of the arrow
  isBest?: boolean; // Indicates if this is the primary engine line
  isSharedTarget?: boolean; // Indicates if multiple arrows point to this square
  lineNumber?: number; // The line number to display
  analysis?: {
    depth: number;
    score: { type: 'cp' | 'mate'; value: number };
    pv: string;
  }; // Analysis details for the tooltip
}

/**
 * Represents a complete snapshot of the board state at a specific moment.
 */
export interface GameSnapshot {
  fen: string | null;
  isGameOver: boolean;
  isOurTurn: boolean;
  playerColor: ChessColor;
  isFlipped: boolean;
  isDraggingPiece: boolean;
}

export interface BoardEvents {
  update: (snapshot: GameSnapshot) => void;
}

/**
 * All Board Adapters must implement this interface.
 */
export interface BoardAdapter extends EventEmitter<BoardEvents> {
  getPlayerColor(): ChessColor;
  getOpponentColor(): ChessColor;
  isFlipped(): boolean;
  getActiveColor(): ChessColor;
  getFEN(): string | null;
  isGameStarted(): boolean;
  isGameOver(): boolean;
  makeMove(moveStr: string): Promise<boolean>;
  isDraggingPiece(): boolean;
  isVsComputer(): boolean;
  isOurTurn(): boolean;
  isBoardDetected(): boolean; // <--- Checks if the DOM element exists

  // UI Helpers
  showHint(from: string, to: string, colors?: HintColors): void;
  clearHints(): void;
  showArrow(arrow: Arrow): void;
  /**
   * Clears arrows from the board.
   * @param keepBest If true, retains the arrow marked as 'isBest'
   */
  clearArrows(keepBest?: boolean): void;
  updateEvaluation(score: { type: 'cp' | 'mate'; value: number }, isFlipped: boolean): void;
  hideEvaluation(): void;
  createBlockOverlay(): void;
  destroyBlockOverlay(): void;
  destroy(): void;
}

/* ========================================================================
   FACTORY (Replaces the Board Class)
   ======================================================================== */

export function createBoard(): BoardAdapter {
  const hostname = window.location.hostname;

  if (hostname.includes(CHESS_COM_HOSTNAME)) {
    console.info(`${GM_TAG} Detected Platform: Chess.com`);
    return new ChessBoard();
  } else if (hostname.includes(LICHESS_ORG_HOSTNAME)) {
    console.info(`${GM_TAG} Detected Platform: Lichess.org`);
    return new LichessBoard();
  } else {
    throw new Error(`${GM_TAG} Unsupported Platform`);
  }
}
