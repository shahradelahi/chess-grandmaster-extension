import { getBrowserApi } from './browser';

export interface GrandmasterConfig {
  version: number;
  depth: number;
  multiPv: number;
  winChance: number;
  minDepthChance: number;
  bigBrainChance: number;
  slowScale: number;

  // Colors
  hintColorFrom: string;
  hintColorTo: string;
  arrowColor: string;
  arrowOpacity: number;

  // Visuals
  alwaysShowOverlay: boolean;
  showPonderMove: boolean;
  ponderMoveArrowColor: string;
  ponderMoveArrowOpacity: number;
  ponderMoveArrowStyle: 'classic' | 'slim' | 'bold';
  arrowStyle: 'classic' | 'slim' | 'bold';
}

export const DEFAULT_CONFIG: GrandmasterConfig = {
  version: 1,
  depth: 20,
  multiPv: 3,
  winChance: 100,
  minDepthChance: 10,
  bigBrainChance: 5,
  slowScale: 1.0,
  hintColorFrom: '#ffff00',
  hintColorTo: '#00ff00',
  arrowColor: '#ffaa00',
  arrowOpacity: 0.8,
  alwaysShowOverlay: false,
  showPonderMove: true,
  ponderMoveArrowColor: '#92C55D',
  ponderMoveArrowOpacity: 0.7,
  ponderMoveArrowStyle: 'slim',
  arrowStyle: 'classic',
};

/**
 * centralized logic for Engine Constraints.
 * Prevents browser crashes by limiting the Depth/MultiPV product.
 */
export const EngineConstraints = {
  MAX_BUDGET: 35,
  MIN_BUDGET: 8,

  /**
   * Calculates the maximum allowed depth for a given MultiPV value.
   */
  getMaxDepthForMultiPV(multiPv: number): number {
    // Formula: MaxDepth = MAX_BUDGET - (MultiPV * 5)
    return Math.max(1, this.MAX_BUDGET - multiPv * 5);
  },

  /**
   * Calculates the maximum safe MultiPV for a given target depth.
   */
  getMaxMultiPVForDepth(depth: number): number {
    return Math.max(1, Math.floor((this.MAX_BUDGET - depth) / 5));
  },

  /**
   * Validates and clamps a config object to ensure it is safe.
   */
  enforce(config: GrandmasterConfig): GrandmasterConfig {
    const safeConfig = { ...config };
    const maxDepth = this.getMaxDepthForMultiPV(safeConfig.multiPv);

    if (safeConfig.depth > maxDepth) {
      safeConfig.depth = maxDepth;
    }
    return safeConfig;
  },
};

export class ConfigManager {
  #config: GrandmasterConfig;
  #storageKey = 'gm_config';

  constructor(initialConfig?: GrandmasterConfig) {
    this.#config = EngineConstraints.enforce(initialConfig || { ...DEFAULT_CONFIG });
  }

  get current(): GrandmasterConfig {
    return { ...this.#config };
  }

  /**
   * Loads config from chrome.storage.local (Async)
   * Only works in extension context (content script, popup).
   */
  public async loadFromStorage(): Promise<GrandmasterConfig> {
    const api = getBrowserApi();
    if (api?.storage?.local) {
      return new Promise((resolve) => {
        api.storage.local.get([this.#storageKey], (result: any) => {
          if (result[this.#storageKey]) {
            this.#config = this.#migrate(result[this.#storageKey]);
          }
          this.#config = EngineConstraints.enforce(this.#config);
          resolve(this.current);
        });
      });
    }
    return this.current;
  }

  /**
   * Saves config to chrome.storage.local or dispatches event to content script.
   */
  public async save(updates: Partial<GrandmasterConfig>): Promise<GrandmasterConfig> {
    this.#config = EngineConstraints.enforce({ ...this.#config, ...updates });

    const api = getBrowserApi();
    if (api?.storage?.local) {
      await api.storage.local.set({ [this.#storageKey]: this.#config });
    } else {
      window.dispatchEvent(
        new CustomEvent('gm_save_config', {
          detail: JSON.parse(JSON.stringify(this.#config)),
        })
      );
    }

    return this.current;
  }

  /**
   * Syncs config from script tag data attributes (Page context only)
   */
  public loadFromScriptTag(): GrandmasterConfig {
    const script = document.querySelector('script[data-config]');
    if (script) {
      const configStr = script.getAttribute('data-config');
      if (configStr) {
        try {
          this.#config = this.#migrate(JSON.parse(configStr));
          this.#config = EngineConstraints.enforce(this.#config);
        } catch (e) {
          console.error('[Grandmaster] Failed to parse config from script tag', e);
        }
      }
    }
    return this.current;
  }

  #migrate(saved: any): GrandmasterConfig {
    const config = { ...saved };
    const currentVersion = DEFAULT_CONFIG.version;

    // cleanup removed keys
    if ('autoDelay' in config) delete config.autoDelay;

    if (!config.version || config.version < currentVersion) {
      console.info(
        `[Grandmaster] Migrating config from v${config.version || 0} to v${currentVersion}`
      );
      config.version = currentVersion;
    }

    return { ...DEFAULT_CONFIG, ...config };
  }
}
