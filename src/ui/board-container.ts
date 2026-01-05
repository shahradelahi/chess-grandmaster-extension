import { GM_TAG } from '../constants';
import { debounce } from '../utils/debounce';
import { createStealthHost, GM_HOST_SYMBOL } from './utils';

/**
 * Manages a pass-through overlay for injecting visuals on top of a target element.
 * The overlay is injected into the document body to avoid DOM conflicts and detection.
 * It observes the target element for any changes in size or position and syncs the overlay.
 */
export class BoardContainerManager {
  private boardSelectors: string[];
  private boardElement: HTMLElement | null = null;
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private visualOverlay: HTMLElement | null = null;
  private blockOverlay: HTMLElement | null = null;
  private evalContainer: HTMLElement | null = null;
  private evalWhite: HTMLElement | null = null;
  private evalBlack: HTMLElement | null = null;

  // Observers for tracking board changes
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;

  // Debounced update functions to optimize performance
  private debouncedUpdatePos: () => void;
  private debouncedScan: () => void;

  constructor(boardSelector: string | string[]) {
    this.boardSelectors = Array.isArray(boardSelector) ? boardSelector : [boardSelector];

    this.debouncedUpdatePos = debounce(this.updatePosition.bind(this), 200);

    this.debouncedScan = debounce(this.scanAndFixHighZIndex.bind(this), 1000);

    this.mount();

    window.addEventListener('resize', this.debouncedUpdatePos, { passive: true });
    window.addEventListener('scroll', this.debouncedUpdatePos, { passive: true });
  }

  /**
   * Returns the overlay element that other modules can inject visuals into.
   */
  public getOverlayElement(): HTMLElement | null {
    return this.visualOverlay;
  }

  /**
   * Toggles the input blocking overlay.
   */
  public toggleInputBlock(active: boolean): void {
    if (this.blockOverlay) {
      this.blockOverlay.style.display = active ? 'block' : 'none';
    }
  }

  /**
   * Temporarily hides the blocker (useful when the bot needs to click).
   */
  public setBlockerVisibility(visible: boolean): void {
    if (this.blockOverlay && this.blockOverlay.style.display !== 'none') {
      this.blockOverlay.style.visibility = visible ? 'visible' : 'hidden';
    }
  }

  /**
   * Hides the evaluation bar.
   */
  public hideEvaluation(): void {
    this.evalContainer?.classList.remove('visible');
  }

  /**
   * Updates the evaluation bar with the given score and active turn.
   */
  public updateEvaluation(
    score: { type: 'cp' | 'mate'; value: number },
    activeColor: 'w' | 'b',
    isFlipped: boolean
  ): void {
    if (!this.evalContainer || !this.evalWhite || !this.evalBlack) return;

    // Make the bar visible if it wasn't
    this.evalContainer.classList.add('visible');

    // Normalize score to be relative to White (since bar represents White advantage)
    let whiteRelativeScore = score.value;
    if (activeColor === 'b') {
      whiteRelativeScore = -score.value;
    }

    let whitePercent = 50;

    if (score.type === 'mate') {
      whitePercent = whiteRelativeScore > 0 ? 100 : 0;
    } else {
      // Use the reliable sigmoid function to map centipawns to a percentage
      whitePercent = 50 * (2 / (1 + Math.exp(-0.0035 * whiteRelativeScore)));
    }

    const blackPercent = 100 - whitePercent;

    // This is the key logic for respecting board orientation
    if (isFlipped) {
      // White is on top
      this.evalWhite.style.top = '0';
      this.evalWhite.style.bottom = 'auto';
      this.evalWhite.style.height = `${whitePercent}%`;

      this.evalBlack.style.bottom = '0';
      this.evalBlack.style.top = 'auto';
      this.evalBlack.style.height = `${blackPercent}%`;
    } else {
      // White is on the bottom (standard)
      this.evalWhite.style.bottom = '0';
      this.evalWhite.style.top = 'auto';
      this.evalWhite.style.height = `${whitePercent}%`;

      this.evalBlack.style.top = '0';
      this.evalBlack.style.bottom = 'auto';
      this.evalBlack.style.height = `${blackPercent}%`;
    }
  }

  /**
   * Initializes the manager, creates the host and shadow root, and starts observing the target board element.
   */
  private mount(): void {
    this.boardElement = this.findBoardElement();

    if (!this.boardElement) {
      console.debug(
        `${GM_TAG} Target board element not found on initial mount. Selectors: ${this.boardSelectors.join(', ')}`
      );
    }

    // 1. Create the Host element
    if (!this.host) {
      const { host, shadow } = createStealthHost({
        position: 'absolute',
        zIndex: '9990',
        pointerEvents: 'none',
      });

      this.host = host;
      this.shadow = shadow;

      // 2. Create the Visual Overlay inside Shadow DOM
      this.visualOverlay = document.createElement('div');
      this.visualOverlay.className = 'gm-visual-overlay';
      this.visualOverlay.style.display = 'block';
      this.visualOverlay.style.position = 'absolute';
      this.visualOverlay.style.top = '0';
      this.visualOverlay.style.left = '0';
      this.visualOverlay.style.width = '100%';
      this.visualOverlay.style.height = '100%';
      this.shadow.appendChild(this.visualOverlay);

      // 3. Create the Block Overlay inside Shadow DOM
      this.blockOverlay = document.createElement('div');
      this.blockOverlay.className = 'gm-block-overlay';
      this.blockOverlay.style.display = 'none';
      this.blockOverlay.style.position = 'absolute';
      this.blockOverlay.style.top = '0';
      this.blockOverlay.style.left = '0';
      this.blockOverlay.style.width = '100%';
      this.blockOverlay.style.height = '100%';
      this.shadow.appendChild(this.blockOverlay);

      // 4. Create the Evaluation Bar
      this.evalContainer = document.createElement('div');
      this.evalContainer.className = 'gm-eval-container';

      this.evalWhite = document.createElement('div');
      this.evalWhite.className = 'gm-eval-white';

      this.evalBlack = document.createElement('div');
      this.evalBlack.className = 'gm-eval-black';

      this.evalContainer.appendChild(this.evalWhite);
      this.evalContainer.appendChild(this.evalBlack);
      this.shadow.appendChild(this.evalContainer);
    }

    // 5. Perform initial positioning and start observing
    this.updatePosition();
    this.startObservers();
  }

  /**
   * Cleans up all DOM elements, observers, and event listeners.
   */
  public destroy(): void {
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.mutationObserver) this.mutationObserver.disconnect();

    window.removeEventListener('resize', this.debouncedUpdatePos);
    window.removeEventListener('scroll', this.debouncedUpdatePos);

    if (this.host) this.host.remove();

    this.host = null;
    this.shadow = null;
    this.visualOverlay = null;
    this.blockOverlay = null;
    this.boardElement = null;
    this.resizeObserver = null;
    this.mutationObserver = null;
  }

  /**
   * Sets up or resets the observers on the current boardElement.
   */
  private startObservers(): void {
    // Disconnect any existing observers before attaching new ones.
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.mutationObserver) this.mutationObserver.disconnect();

    if (!this.boardElement) {
      // If no board, observe the root for changes, hoping the board appears.
      const root = document.body || document.documentElement;
      this.mutationObserver = new MutationObserver(() => {
        this.debouncedUpdatePos();
      });
      this.mutationObserver.observe(root, { childList: true, subtree: true });
      return;
    }

    // A. Observe size changes of the board element
    this.resizeObserver = new ResizeObserver(this.debouncedUpdatePos);
    this.resizeObserver.observe(this.boardElement);

    // B. Observe DOM mutations that might affect position OR Z-Index
    this.mutationObserver = new MutationObserver(() => {
      this.debouncedUpdatePos(); // Board might have moved in DOM
      this.debouncedScan(); // New popups might have appeared (Z-Index conflict)
    });

    // Observe a higher-level container to detect if the board itself is replaced.
    const parent =
      this.boardElement.closest('#board-layout-main') || document.body || document.documentElement;
    this.mutationObserver.observe(parent, { childList: true, subtree: true });

    // Perform an initial scan once observer starts
    this.debouncedScan();
  }

  /**
   * Recalculates the board's position and updates the host's styles to match.
   */
  private updatePosition(): void {
    if (!this.boardElement || !this.boardElement.isConnected) {
      this.boardElement = this.findBoardElement();

      if (this.boardElement) {
        this.startObservers();
      } else {
        if (this.host) {
          this.host.style.display = 'none';
        }
        return;
      }
    }

    if (!this.host) return;

    const rect = this.boardElement.getBoundingClientRect();
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    this.host.style.left = `${rect.left + scrollX}px`;
    this.host.style.top = `${rect.top + scrollY}px`;
    this.host.style.width = `${rect.width}px`;
    this.host.style.height = `${rect.height}px`;
    this.host.style.display = 'block';
  }

  /**
   * Helper to find the board element among candidate selectors.
   */
  private findBoardElement(): HTMLElement | null {
    for (const selector of this.boardSelectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) return el;
    }
    return null;
  }

  /**
   * Scans specific DOM layers for elements with Z-Index higher than our overlay
   * and forcefully downgrades them.
   * Optimized to batch reads and writes to avoid layout thrashing.
   */
  private scanAndFixHighZIndex(): void {
    const MY_Z = 9990;
    const SAFE_Z = '5000';

    // 1. Collect all candidate elements to check
    const candidates: HTMLElement[] = [];

    // A. Specific known offenders
    document.querySelectorAll('.__ns__pop2top').forEach((el) => candidates.push(el as HTMLElement));

    // B. The body itself
    if (document.body) candidates.push(document.body);

    // C. Direct children of body (skipping scripts/styles)
    const bodyChildren = (document.body || document.documentElement).children;
    for (let i = 0; i < bodyChildren.length; i++) {
      const child = bodyChildren[i];
      if (child.tagName !== 'SCRIPT' && child.tagName !== 'STYLE' && child.tagName !== 'LINK') {
        candidates.push(child as HTMLElement);
      }
    }

    // D. Board Parents
    if (this.boardElement) {
      let curr = this.boardElement.parentElement;
      while (curr && curr !== (document.body || document.documentElement)) {
        candidates.push(curr as HTMLElement);
        curr = curr.parentElement;
      }
    }

    // 2. READ PHASE: Identify which elements actually need fixing
    // Reading computed styles here is safe as long as we don't write in the loop
    const toFix: HTMLElement[] = [];

    for (const el of candidates) {
      if (el === this.host) continue;

      // Skip our own elements tagged with GM_HOST_SYMBOL
      if ((el as any)[GM_HOST_SYMBOL]) continue;

      // Fast path: check inline style
      if (el.style.zIndex === SAFE_Z) continue;

      const comp = window.getComputedStyle(el);
      const z = parseInt(comp.zIndex);

      if (!isNaN(z) && z >= MY_Z) {
        toFix.push(el);
      }
    }

    // 3. WRITE PHASE: Apply fixes
    // This will trigger a Layout/Reflow, but only once after all reads are done
    for (const el of toFix) {
      el.style.setProperty('z-index', SAFE_Z, 'important');
    }
  }
}
