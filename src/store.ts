import { DEFAULT_CONFIG, GrandmasterConfig } from './config';

export interface AppState {
  settings: GrandmasterConfig;
  game: {
    fen: string | null;
    isGameOver: boolean;
    isOurTurn: boolean;
    playerColor: 'w' | 'b';
    isFlipped: boolean;
    isDraggingPiece: boolean;
  };
  user: {
    profileId?: string;
  };
  system: {
    [key: string]: any;
    // System flags can go here (e.g. engine ready status)
  };
}

class Store {
  private static instance: Store;

  // Read-only access to state from outside, modify via methods
  public state: AppState;

  // Simple subscription mechanism
  private listeners: Set<(state: AppState) => void> = new Set();

  private constructor() {
    this.state = {
      settings: { ...DEFAULT_CONFIG },
      game: {
        fen: null,
        isGameOver: false,
        isOurTurn: false,
        playerColor: 'w',
        isFlipped: false,
        isDraggingPiece: false,
      },
      user: {},
      system: {},
    };
  }

  public static getInstance(): Store {
    if (!Store.instance) {
      Store.instance = new Store();
    }
    return Store.instance;
  }

  /* ========================================================================
     ACTIONS
     ======================================================================== */

  public updateSettings(partial: Partial<GrandmasterConfig>) {
    this.state.settings = { ...this.state.settings, ...partial };
    this.notify();
  }

  public updateGame(partial: Partial<AppState['game']>) {
    this.state.game = { ...this.state.game, ...partial };
    this.notify();
  }

  /* ========================================================================
     SUBSCRIPTION
     ======================================================================== */

  public subscribe(listener: (state: AppState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((listener) => listener(this.state));
  }
}

export const store = Store.getInstance();
