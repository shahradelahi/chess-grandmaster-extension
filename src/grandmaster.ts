import { BoardAdapter, createBoard, GameSnapshot } from './board';
import { ConfigManager, GrandmasterConfig } from './config';
import { IS_MARKETPLACE } from './constants';
import { BotPlayer } from './features/bot-player';
import { AnalysisResult, StockfishClient } from './stockfish';
import { store } from './store';
import { GM_SYMBOL } from './symbols';
import { GMCommand, GMStatus } from './types';
import { FloatingMenu } from './ui/menu';

export class Grandmaster {
  #board: BoardAdapter;
  #configManager: ConfigManager;
  #stockfish: StockfishClient;
  #ui: FloatingMenu;
  #botPlayer: BotPlayer;

  #autoHintRunning = false;
  #evalHideTimer: any = null;

  #onDiagnostics = (e: any) => this.handleEngineDiagnostics(e.detail);
  #onBridgeRequest = (e: Event) => {
    const customEvent = e as CustomEvent;
    if (customEvent && customEvent.detail) {
      this.handleCommand(customEvent.detail as GMCommand);
    }
  };
  #onMessage = (event: MessageEvent) => {
    if (event.source !== window || !event.data || event.data.source !== 'GM_EXTENSION') return;
    this.handleCommand(event.data.payload);
  };
  #onKeyDown = (e: KeyboardEvent) => {
    // Ignore if typing in chat or input
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      return;

    // PANIC BUTTON: Escape -> Stop Everything
    if (e.key === 'Escape') {
      if (this.#botPlayer.isRunning || this.#autoHintRunning) {
        this.stopAuto();
        this.stopAutoHint();
        this.clearArrows();
        console.warn('[Grandmaster] 🛑 PANIC STOP TRIGGERED');
      }
      return;
    }

    // Only process other shortcuts if not in Marketplace safe-mode lock
    if (IS_MARKETPLACE && !this.isSafeContext()) return;

    switch (e.key.toLowerCase()) {
      case 's': // 'S' for Suggest
        if (store.state.game.isOurTurn) {
          this.handleSuggest();
        }
        break;
      case 'a': // 'A' for Auto Play (Toggle)
        if (!IS_MARKETPLACE) this.toggleAuto();
        break;
      case 'h': // 'H' for Hint (Toggle)
        this.toggleAutoHint();
        break;
      case 'd': // 'D' for Debug/Overlay
        this.toggleOverlay();
        break;
    }
  };

  #onBoardUpdate = (snapshot: GameSnapshot) => this.onGameStateChange(snapshot);

  constructor() {
    this._cleanupPreviousInstance();
    window[GM_SYMBOL] = this;

    // 1. Config Loading
    this.#configManager = new ConfigManager();
    this.#configManager.loadFromScriptTag();
    store.updateSettings(this.#configManager.current);

    // 2. Board Detection
    this.#board = createBoard();

    // 3. Engine & Bot Init
    this.#stockfish = new StockfishClient();
    this.#botPlayer = new BotPlayer(this.#board, this.#stockfish);

    // 4. UI Init (Hidden by default in Popup-First architecture)
    this.#ui = new FloatingMenu({
      onSuggest: () => this.handleSuggest(),
      onToggleAuto: () => this.toggleAuto(),
      onToggleAutoHint: () => this.toggleAutoHint(),
      onClose: () => this.toggleOverlay(false),
    });

    // 5. Global Listeners
    this.#board.on('update', this.#onBoardUpdate);

    window.addEventListener('gm_diagnostics', this.#onDiagnostics);

    // 6. Messaging Bridge
    // Listen for requests coming from Content Script via CustomEvent
    window.addEventListener('gm_bridge_request', this.#onBridgeRequest);

    // Listen for direct postMessages
    window.addEventListener('message', this.#onMessage);

    // 7. Persistence Check
    if (this.settings.alwaysShowOverlay) {
      if (this.#board.isBoardDetected()) {
        this.#ui.mount();
        if (IS_MARKETPLACE) {
          this.#ui.updateMarketplaceStatus(this.isSafeContext());
        }
      }
    }

    // 8. Keyboard Shortcuts
    this.bindKeyboardShortcuts();

    console.info(`[Grandmaster] Initialized.`);

    if (IS_MARKETPLACE) {
      this.#ui.updateMarketplaceStatus(this.isSafeContext());
    }
  }

  private _cleanupPreviousInstance() {
    const prev = window[GM_SYMBOL];
    if (prev) {
      try {
        if (typeof prev.destroy === 'function') prev.destroy();
      } catch (err) {
        console.warn('[Grandmaster] Error destroying previous:', err);
      }
    }
  }

  get settings(): GrandmasterConfig {
    return store.state.settings;
  }

  /* ========================================================================
     MESSAGING BRIDGE
     ======================================================================== */

  private handleCommand(cmd: GMCommand) {
    // Defensive coding against restricted objects in Firefox
    if (!cmd) return;

    try {
      // Accessing property on restricted object might throw, so we wrap in try/catch or just check safely
      // However, content script should have cloned it.
      const type = cmd.type;

      switch (type) {
        case 'GET_STATUS':
          this.broadcastStatus();
          break;
        case 'TOGGLE_AUTO':
          this.toggleAuto();
          this.broadcastStatus();
          break;
        case 'TOGGLE_AUTO_HINT':
          this.toggleAutoHint();
          this.broadcastStatus();
          break;
        case 'TOGGLE_OVERLAY':
          this.toggleOverlay();
          this.broadcastStatus();
          break;
        case 'SUGGEST_MOVE':
          this.handleSuggest();
          break;
        case 'UPDATE_SETTINGS':
          if (cmd.payload) this.updateConfig(cmd.payload);
          this.broadcastStatus();
          break;
      }
    } catch (err) {
      console.warn('[Grandmaster] Failed to handle command:', err);
    }
  }

  private broadcastStatus() {
    const status: GMStatus = {
      isConnected: true,
      isBoardDetected: this.#board.isBoardDetected(),
      supported: true,
      isRunning: this.#botPlayer.isRunning,
      isAutoHinting: this.#autoHintRunning,
      isOverlayVisible: this.#ui.isVisible,
      settings: store.state.settings,
      fen: store.state.game.fen,
    };

    window.dispatchEvent(
      new CustomEvent('gm_bridge_response', {
        detail: { type: 'STATUS_RESPONSE', payload: status },
      })
    );
  }

  /* ========================================================================
     CORE LOGIC
     ======================================================================== */

  public drawArrow(
    from: string,
    to: string,
    type: 'best' | 'ponder' | 'normal',
    lineNumber?: number,
    analysis?: any,
    isSharedTarget?: boolean
  ) {
    if (type === 'ponder' && !this.settings.showPonderMove) return;

    let arrowColor = this.settings.arrowColor;
    let arrowStyle = this.settings.arrowStyle;
    let arrowOpacity = this.settings.arrowOpacity;

    if (type === 'ponder') {
      arrowColor = this.settings.ponderMoveArrowColor;
      arrowStyle = this.settings.ponderMoveArrowStyle;
      arrowOpacity = this.settings.ponderMoveArrowOpacity;
    } else if (type === 'normal') {
      arrowOpacity = Math.max(0.2, arrowOpacity - 0.2);
    }

    this.#board.showArrow({
      from,
      to,
      color: arrowColor,
      style: arrowStyle,
      opacity: arrowOpacity,
      isBest: type === 'best',
      isSharedTarget,
      lineNumber,
      analysis,
    });
  }

  public clearArrows() {
    this.#board.clearArrows();
  }

  #drawAnalysis(result: AnalysisResult) {
    const { lines } = result;
    const bestLine = lines[0];
    if (!bestLine) return;

    this.#board.clearArrows();
    this.#board.clearHints();

    const destCounts = new Map<string, number>();
    lines.forEach((line) => {
      if (line.move.length >= 4) {
        const to = line.move.slice(2, 4);
        destCounts.set(to, (destCounts.get(to) || 0) + 1);
      }
    });

    if (bestLine.move.length >= 4) {
      this.#board.showHint(bestLine.move.slice(0, 2), bestLine.move.slice(2, 4), {
        from: this.settings.hintColorFrom,
        to: this.settings.hintColorTo,
      });
    }

    lines.forEach((line, index) => {
      if (line.move.length >= 4) {
        const to = line.move.slice(2, 4);
        const isShared = (destCounts.get(to) || 0) > 1;

        this.drawArrow(
          line.move.slice(0, 2),
          to,
          index === 0 ? 'best' : 'normal',
          index,
          line,
          isShared
        );
      }
    });

    if (result.ponderMove && result.ponderMove.length >= 4) {
      this.drawArrow(result.ponderMove.slice(0, 2), result.ponderMove.slice(2, 4), 'ponder');
    }
  }

  private async onGameStateChange(snapshot: GameSnapshot = store.state.game) {
    if (IS_MARKETPLACE) {
      const isSafe = this.isSafeContext();
      this.#ui.updateMarketplaceStatus(isSafe);
      if (this.#autoHintRunning && !isSafe) {
        this.stopAutoHint();
        return;
      }
    }

    if (snapshot !== store.state.game) {
      store.updateGame(snapshot);
    }

    // Attempt to mount UI if board just appeared and setting is on
    if (this.#board.isBoardDetected() && this.settings.alwaysShowOverlay && !this.#ui.isVisible) {
      this.#ui.mount();
    }

    const { fen, isOurTurn, isGameOver, isDraggingPiece } = store.state.game;

    if (isDraggingPiece) return;

    if (isGameOver) {
      this.stopAuto();
      return;
    }

    if (this.#autoHintRunning) {
      if (isOurTurn && fen) {
        this.runAnalysisAndDraw(fen);
      } else {
        if (!this.settings.showPonderMove) {
          this.clearArrows();
          this.#board.clearHints();
        }
      }
    }

    if (isOurTurn && fen) {
      this.#botPlayer.playMove(fen, this.settings, (analysis) => {
        this.#drawAnalysis(analysis);
      });
    } else {
      this.#botPlayer.cancelPendingMove();
    }
  }

  private async runAnalysisAndDraw(fen: string) {
    if (this.#stockfish.isSearching) await this.#stockfish.stopSearch();

    try {
      const result = await this.#stockfish.getHybridAnalysis(
        fen,
        this.settings.depth,
        this.settings.multiPv,
        false
      );
      if (result && store.state.game.isOurTurn) {
        this.#drawAnalysis(result);
      }
    } catch (e) {
      console.error(e);
    }
  }

  private handleEngineDiagnostics(info: any) {
    if (info?.multipv !== 1 || !info.score) return;

    if (this.#evalHideTimer) clearTimeout(this.#evalHideTimer);

    this.#board.updateEvaluation(info.score, store.state.game.isFlipped);

    this.#evalHideTimer = setTimeout(() => {
      this.#board.hideEvaluation();
    }, 15000);
  }

  /* ========================================================================
     ACTIONS
     ======================================================================== */

  private bindKeyboardShortcuts() {
    window.addEventListener('keydown', this.#onKeyDown);
  }

  public toggleOverlay(forceState?: boolean) {
    const shouldShow = forceState !== undefined ? forceState : !this.#ui.isVisible;
    if (shouldShow) {
      if (this.#board.isBoardDetected()) {
        this.#ui.mount();
        if (IS_MARKETPLACE) this.#ui.updateMarketplaceStatus(this.isSafeContext());
      } else {
        console.debug('[Grandmaster] Cannot show overlay: Board not detected.');
      }
    } else {
      this.#ui.destroy();
    }

    if (this.settings.alwaysShowOverlay !== shouldShow) {
      this.updateConfig({ alwaysShowOverlay: shouldShow });
    }
  }

  public toggleAutoHint() {
    if (IS_MARKETPLACE && !this.isSafeContext()) {
      alert('Chess Coach: Auto Hint is limited by Fair Play policy.');
      this.stopAutoHint();
      return;
    }
    if (this.#autoHintRunning) this.stopAutoHint();
    else this.startAutoHint();
  }

  public startAutoHint() {
    if (this.#autoHintRunning) return;
    this.#autoHintRunning = true;
    this.#ui.setAutoHintState(true);
    this.onGameStateChange();
  }

  public stopAutoHint() {
    if (!this.#autoHintRunning) return;
    this.#autoHintRunning = false;
    this.#ui.setAutoHintState(false);
    this.#stockfish.stopSearch();
    this.clearArrows();
    this.#board.hideEvaluation();
  }

  public toggleAuto() {
    if (IS_MARKETPLACE) return;
    if (this.#botPlayer.isRunning) this.stopAuto();
    else this.startAuto();
  }

  public startAuto() {
    this.#botPlayer.start();
    this.#ui.setAutoState(true);
    this.#board.createBlockOverlay();
    this.onGameStateChange();
  }

  public stopAuto() {
    this.#botPlayer.stop();
    this.#ui.setAutoState(false);
    this.#board.destroyBlockOverlay();
    this.#stockfish.stopSearch();
    this.#board.hideEvaluation();
  }

  public async handleSuggest() {
    if (IS_MARKETPLACE && !this.isSafeContext()) {
      alert('Suggestion unavailable due to Fair Play.');
      return;
    }

    if (!store.state.game.isOurTurn) return;
    const fen = store.state.game.fen;
    if (!fen) return;

    this.#ui.setSuggestLoading(true);
    this.#board.clearHints();
    this.#board.clearArrows();

    try {
      const result = await this.#stockfish.getHybridAnalysis(
        fen,
        this.settings.depth,
        this.settings.multiPv,
        false
      );
      if (result) this.#drawAnalysis(result);
    } catch (e) {
      console.error(e);
    } finally {
      this.#ui.setSuggestLoading(false);
    }
  }

  private isSafeContext(): boolean {
    if (!IS_MARKETPLACE) return true;
    const path = window.location.pathname;
    const host = window.location.hostname;

    if (host.includes('chess.com')) {
      return (
        path.includes('/play/computer') || path.includes('/analysis') || path.includes('/puzzles')
      );
    }
    if (host.includes('lichess.org')) {
      return path.includes('/analysis') || this.#board.isVsComputer();
    }
    return false;
  }

  public destroy() {
    this.stopAuto();
    this.stopAutoHint();

    window.removeEventListener('gm_diagnostics', this.#onDiagnostics);
    window.removeEventListener('gm_bridge_request', this.#onBridgeRequest);
    window.removeEventListener('message', this.#onMessage);
    window.removeEventListener('keydown', this.#onKeyDown);

    if (this.#evalHideTimer) clearTimeout(this.#evalHideTimer);

    this.#board.destroy();
    this.#stockfish.terminate();
    this.#ui.destroy();

    if (window[GM_SYMBOL] === this) delete window[GM_SYMBOL];
  }

  public reload() {
    const wasRunning = this.#botPlayer.isRunning;
    this.stopAuto();
    this.stopAutoHint();
    this.#ui.destroy();
    if (this.#ui.isVisible) this.#ui.mount();
    if (wasRunning && !IS_MARKETPLACE) this.startAuto();
  }

  public updateConfig(newConfig: Partial<GrandmasterConfig> = {}) {
    const oldShowPonder = this.settings.showPonderMove;
    store.updateSettings(newConfig);

    window.dispatchEvent(new CustomEvent('gm_save_config', { detail: newConfig }));

    if (oldShowPonder !== this.settings.showPonderMove) {
      if (!this.settings.showPonderMove) this.#board.clearArrows(true);
    }
  }
}

const init = () => {
  if (!document.body) {
    setTimeout(init, 100);
    return;
  }
  const gm = window[GM_SYMBOL];
  if (!gm) new Grandmaster();
  else gm.reload();
};
setTimeout(init, 2000);
