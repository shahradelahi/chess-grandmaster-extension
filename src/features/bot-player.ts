import { BoardAdapter } from '../board';
import { EngineConstraints, GrandmasterConfig } from '../config';
import { AnalysisResult, StockfishClient } from '../stockfish';
import { store } from '../store';

export class BotPlayer {
  #board: BoardAdapter;
  #stockfish: StockfishClient;
  #timer: any | null = null;
  #isRunning = false;

  constructor(board: BoardAdapter, stockfish: StockfishClient) {
    this.#board = board;
    this.#stockfish = stockfish;
  }

  public get isRunning() {
    return this.#isRunning;
  }

  public start() {
    this.#isRunning = true;
  }

  public stop() {
    this.#isRunning = false;
    this.cancelPendingMove();
  }

  public cancelPendingMove() {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  public async playMove(
    fen: string,
    config: GrandmasterConfig,
    onAnalysis: (result: AnalysisResult) => void
  ) {
    // 1. Safety & Cleanup
    this.cancelPendingMove();
    if (!this.#isRunning) return;

    // 2. Determine Search Depth based on "Win Chance" & "Big Brain"
    const { depth } = this.#calculateMoveParams(config);

    // 3. Run Analysis (Hybrid Mode for better human-like lines)
    const analysis = await this.#stockfish.getHybridAnalysis(fen, depth, 3, true);

    if (!analysis || !this.#isRunning) return;

    // 4. Notify UI (Draw arrows)
    onAnalysis(analysis);

    // 5. Select Move based on personality (blunders, etc.)
    let selectedMove: string;
    const blunderRoll = Math.random() * 100;

    if (blunderRoll < config.minDepthChance) {
      const mistake = this.#findIntentionalMistake(analysis);
      selectedMove = mistake || this.#selectHumanLikeMove(analysis, this.#board.getPlayerColor());
    } else {
      selectedMove = this.#selectHumanLikeMove(analysis, this.#board.getPlayerColor());
    }

    // 6. Calculate Delay
    const delayMs = this.#calculateHumanizedDelay(analysis, config);

    // 7. Schedule Execution
    this.#timer = window.setTimeout(async () => {
      // Final check before moving
      if (this.#isRunning && store.state.game.isOurTurn) {
        await this.#board.makeMove(selectedMove);
      }
    }, delayMs);
  }

  /* ========================================================================
     HEURISTICS
     ======================================================================== */

  #calculateMoveParams(config: GrandmasterConfig): { depth: number } {
    const minDepth = EngineConstraints.MIN_BUDGET;

    // "Big Brain" Chance: occasional deep search
    if (Math.random() * 100 > 100 - config.bigBrainChance) {
      console.info('[Bot] 🧠 Big Brain Mode Triggered!');
      return { depth: EngineConstraints.MAX_BUDGET };
    }

    // Standard Depth based on Win Chance
    const configMax = Math.min(config.depth, EngineConstraints.MAX_BUDGET);
    const ratio = config.winChance / 100;
    const range = configMax - minDepth;
    const baseTarget = minDepth + range * ratio;
    const noise = Math.random() * 3 - 1.5;
    const finalDepth = Math.round(baseTarget + noise);

    return { depth: Math.max(minDepth, Math.min(configMax, finalDepth)) };
  }

  #findIntentionalMistake(analysis: AnalysisResult): string | null {
    const { lines } = analysis;
    if (lines.length < 2) return null;

    const bestLine = lines[0];
    const playerColor = this.#board.getPlayerColor();
    const advantage = playerColor === 'w' ? bestLine.score.value : -bestLine.score.value;

    // Only blunder if we are winning comfortably (> +3.0)
    if (advantage < 300) return null;

    // Find a move that loses between 0.75 and 2.0 pawns
    for (let i = 1; i < lines.length; i++) {
      const candidate = lines[i];
      const cpLoss = bestLine.score.value - candidate.score.value;
      const normalizedCpLoss = playerColor === 'w' ? cpLoss : -cpLoss;

      if (normalizedCpLoss > 75 && normalizedCpLoss < 200) {
        const newAdvantage = advantage - normalizedCpLoss;
        // Ensure we are still winning (> +2.5) after the mistake
        if (newAdvantage > 250) {
          console.log(`[Bot] Playing human mistake: ${candidate.move} (Loss: ${normalizedCpLoss})`);
          return candidate.move;
        }
      }
    }
    return null;
  }

  #selectHumanLikeMove(analysis: AnalysisResult, playerColor: 'w' | 'b'): string {
    const { lines } = analysis;
    const bestLine = lines[0];
    if (!bestLine) return analysis.bestMove;

    const advantage = playerColor === 'w' ? bestLine.score.value : -bestLine.score.value;

    // 1. If winning huge (> +5.0), sometimes play sub-optimal safe moves
    if (advantage > 500) {
      if (lines[2]) return lines[2].move;
      if (lines[1]) return lines[1].move;
    }

    // 2. If best move is a critical tactic (diff > 1.5), playing it is forced/obvious
    const secondLine = lines[1];
    if (secondLine) {
      const scoreDiff = Math.abs(bestLine.score.value - secondLine.score.value);
      if (scoreDiff > 150) return bestLine.move;
    }

    // 3. Weighted Random for "Natural" feel
    const random = Math.random();
    if (random > 0.3) return bestLine.move; // 70% Best
    if (random > 0.1 && lines[1]) return lines[1].move; // 20% 2nd Best
    if (lines[2]) return lines[2].move; // 10% 3rd Best

    return bestLine.move;
  }

  #calculateHumanizedDelay(analysis: AnalysisResult, config: GrandmasterConfig): number {
    const { lines } = analysis;
    if (lines.length === 0) return 1000;

    const isLive = !!document.querySelector('.clock-player-turn');
    let baseDelay = isLive ? 2000 + Math.random() * 2000 : 1500 + Math.random() * 1500;

    const bestMove = lines[0];
    const secondBest = lines[1];

    // 1. Heuristic: Is it an "obvious" move or "tough" decision?
    if (secondBest) {
      const isBestMate = bestMove.score.type === 'mate';
      const isSecondMate = secondBest.score.type === 'mate';

      if (isBestMate && !isSecondMate) {
        // Mate vs CP is usually obvious
        baseDelay = 400 + Math.random() * 800;
        console.debug('[Bot] Obvious mate detected, moving fast.');
      } else if (!isBestMate && !isSecondMate) {
        const diff = Math.abs(bestMove.score.value - secondBest.score.value);
        if (diff > 250) {
          // If the best move is > 2.5 points better than the second best, move faster.
          baseDelay = 400 + Math.random() * 800;
          console.debug('[Bot] Obvious move detected, moving fast.');
        } else if (diff < 30) {
          // If moves are nearly equal, simulate "deep thought."
          baseDelay = isLive ? 5000 + Math.random() * 5000 : 3000 + Math.random() * 2000;
          console.debug('[Bot] Tough decision, simulating deep thought.');
        }
      }
    }

    // 2. Theory/Book Moves: Fast in the opening (first 8 full moves)
    // FEN: ... <halfmove clock> <fullmove number>
    const fenParts = store.state.game.fen?.split(' ') || [];
    const fullMoveNumber = parseInt(fenParts[fenParts.length - 1], 10) || 1;
    if (fullMoveNumber <= 8) {
      baseDelay = 300 + Math.random() * 500;
      console.debug(`[Bot] Opening theory (Move ${fullMoveNumber}), moving fast.`);
    }

    // 3. Scale by the user's "Slow Scale" setting
    let finalDelay = baseDelay * config.slowScale;

    // 4. Occasional "Long Think" for realism in live games
    if (isLive && Math.random() < 0.1) {
      finalDelay += 5000 + Math.random() * 10000;
      console.debug('[Bot] Simulating a very long think...');
    }

    // 5. Add "Micro-jitters" to prevent exact millisecond patterns
    const jitter = Math.random() * 300 - 150;

    return Math.max(200, Math.floor(finalDelay + jitter));
  }
}
