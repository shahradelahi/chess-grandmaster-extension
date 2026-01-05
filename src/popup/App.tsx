import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { getExpectedBrowserApi } from '../browser';
import { DEFAULT_CONFIG, EngineConstraints, GrandmasterConfig } from '../config';
import { GMCommand, GMStatus } from '../types';
import { ColorPicker } from './components/ColorPicker';
import { Select } from './components/Select';
import { Slider } from './components/Slider';
import { Toggle } from './components/Toggle';

export function App() {
  const [activeTab, setActiveTab] = useState<'settings' | 'visuals' | 'diagnostics'>('settings');
  const [status, setStatus] = useState<GMStatus | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [terminalLines, setTerminalLines] = useState<{ depth: number; score: any; pv: string }[]>(
    []
  );
  const terminalRef = useRef<HTMLDivElement>(null);

  const config = status?.settings || DEFAULT_CONFIG;

  // 1. Sync Logic
  useEffect(() => {
    const api = getExpectedBrowserApi();

    const syncState = async () => {
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      try {
        const response = await api.tabs.sendMessage(tab.id, { type: 'GET_STATUS' });
        if (response && response.type === 'STATUS') {
          setStatus(response.payload);
          setIsConnected(true);
        }
      } catch (e) {
        setIsConnected(false);
      }
    };

    syncState();
    const interval = setInterval(syncState, 2000);

    let buffer: any[] = [];
    let frameId: number;

    const flush = () => {
      if (buffer.length > 0) {
        setTerminalLines((prev) => [...prev, ...buffer].slice(-50));
        buffer = [];
      }
      frameId = requestAnimationFrame(flush);
    };
    frameId = requestAnimationFrame(flush);

    const messageListener = (msg: any) => {
      if (msg.type === 'DIAGNOSTICS' && msg.payload) {
        buffer.push(msg.payload);
      }
    };
    api.runtime.onMessage.addListener(messageListener);

    return () => {
      clearInterval(interval);
      cancelAnimationFrame(frameId);
      api.runtime.onMessage.removeListener(messageListener);
    };
  }, []);

  // Auto-scroll terminal
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLines]);

  const sendCommand = async (cmd: GMCommand) => {
    const api = getExpectedBrowserApi();
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      try {
        const res = await api.tabs.sendMessage(tab.id, cmd);
        if (res && res.type === 'STATUS') setStatus(res.payload);
      } catch (e) {
        console.error('Failed to send command', e);
      }
    }
  };

  const updateSetting = (key: keyof GrandmasterConfig, val: any) => {
    const newConfig = { ...config, [key]: val };
    const safeConfig = EngineConstraints.enforce(newConfig);

    // Update local state immediately for responsiveness
    setStatus((prev) => (prev ? { ...prev, settings: safeConfig } : null));

    sendCommand({ type: 'UPDATE_SETTINGS', payload: { [key]: safeConfig[key] } });

    const api = getExpectedBrowserApi();
    if (api.storage?.local) {
      api.storage.local.set({ gm_config: safeConfig });
    }
  };

  const isOnline = isConnected && status?.isBoardDetected;

  return (
    <Fragment>
      {/* Header */}
      <div class='header'>
        <div class='title'>
          <span class='icon'>♛</span> Grandmaster
        </div>
        <div class={`status-badge ${isConnected ? 'online' : ''}`}>
          {isConnected ? 'ONLINE' : 'OFFLINE'}
        </div>
      </div>

      {/* Main Controls */}
      <div class='main-controls' style={{ display: isOnline ? 'block' : 'none' }}>
        <button
          class={`btn primary big-btn ${status?.isRunning ? 'active' : ''}`}
          onClick={() => sendCommand({ type: 'TOGGLE_AUTO' })}
        >
          <span class='icon'>{status?.isRunning ? '⏹' : '▶'}</span>
          {status?.isRunning ? ' Stop Auto' : ' Auto Play'}
        </button>

        <div class='grid-2 mt-2'>
          <button class='btn secondary' onClick={() => sendCommand({ type: 'SUGGEST_MOVE' })}>
            <span class='icon'>💡</span> Suggest
          </button>
          <button
            class={`btn secondary ${status?.isAutoHinting ? 'active' : ''}`}
            onClick={() => sendCommand({ type: 'TOGGLE_AUTO_HINT' })}
          >
            <span class='icon'>👁</span> Auto Hint
          </button>
        </div>

        <div class='toggle-row mt-3'>
          <span>Show In-Game Overlay</span>
          <label class='switch'>
            <input
              type='checkbox'
              checked={status?.isOverlayVisible}
              onChange={() => sendCommand({ type: 'TOGGLE_OVERLAY' })}
            />
            <span class='slider round'></span>
          </label>
        </div>
      </div>

      {/* Error State */}
      {!isOnline && (
        <div class='error-state'>
          <div class='error-icon'>♟</div>
          <p>{!isConnected ? 'Disconnected' : 'No Board Detected'}</p>
          <small>Open a game on Chess.com or Lichess</small>
        </div>
      )}

      {/* Tabs */}
      <div class='tabs'>
        <button
          class={`tab ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          Settings
        </button>
        <button
          class={`tab ${activeTab === 'visuals' ? 'active' : ''}`}
          onClick={() => setActiveTab('visuals')}
        >
          Visuals
        </button>
        <button
          class={`tab ${activeTab === 'diagnostics' ? 'active' : ''}`}
          onClick={() => setActiveTab('diagnostics')}
        >
          Terminal
        </button>
      </div>

      {/* Tab Content: Settings */}
      {activeTab === 'settings' && (
        <div class='tab-content active'>
          <Slider
            label='Max Depth'
            value={config.depth}
            min={1}
            max={EngineConstraints.getMaxDepthForMultiPV(config.multiPv)}
            step={1}
            tooltip='The maximum moves ahead the engine is allowed to calculate. Higher = Stronger but slower.'
            onChange={(v) => updateSetting('depth', v)}
          />
          <Slider
            label='Power Level'
            value={config.winChance}
            min={0}
            max={100}
            step={1}
            tooltip='Dynamically adjusts skill based on your winning probability. 100% = Full Engine Strength.'
            onChange={(v) => updateSetting('winChance', v)}
          />
          <Slider
            label='Lines (MultiPV)'
            value={config.multiPv}
            min={1}
            max={5}
            step={1}
            tooltip='Number of top moves to analyze simultaneously. More lines = heavier CPU usage.'
            onChange={(v) => updateSetting('multiPv', v)}
          />
          <Slider
            label='Play Speed'
            value={config.slowScale}
            min={0.1}
            max={3.0}
            step={0.1}
            tooltip='Adjusts the delay before the bot moves. 1.0 is standard human speed. Lower is faster.'
            onChange={(v) => updateSetting('slowScale', v)}
          />
          <div class='divider'></div>
          <Slider
            label='Big Brain Chance'
            value={config.bigBrainChance}
            min={0}
            max={100}
            step={1}
            tooltip='Chance for the bot to think longer (Deep Search) during critical moments.'
            onChange={(v) => updateSetting('bigBrainChance', v)}
          />
          <Slider
            label='Blunder Chance'
            value={config.minDepthChance}
            min={0}
            max={100}
            step={1}
            tooltip='Chance to intentionally play a sub-optimal move when you are winning by a large margin.'
            onChange={(v) => updateSetting('minDepthChance', v)}
          />
        </div>
      )}

      {/* Tab Content: Visuals */}
      {activeTab === 'visuals' && (
        <div class='tab-content active'>
          <div class='section-header'>Hints</div>
          <div class='grid-2'>
            <ColorPicker
              label='Source'
              value={config.hintColorFrom}
              onChange={(v) => updateSetting('hintColorFrom', v)}
            />
            <ColorPicker
              label='Dest'
              value={config.hintColorTo}
              onChange={(v) => updateSetting('hintColorTo', v)}
            />
          </div>

          <div class='divider'></div>

          <div class='section-header'>Best Move Arrow</div>
          <div class='grid-2'>
            <ColorPicker
              label='Color'
              value={config.arrowColor}
              onChange={(v) => updateSetting('arrowColor', v)}
            />
            <Select
              value={config.arrowStyle}
              options={[
                { label: 'Classic', value: 'classic' },
                { label: 'Slim', value: 'slim' },
                { label: 'Bold', value: 'bold' },
              ]}
              onChange={(v) => updateSetting('arrowStyle', v)}
            />
          </div>

          <Slider
            label='Opacity'
            value={config.arrowOpacity}
            min={0.1}
            max={1.0}
            step={0.1}
            onChange={(v) => updateSetting('arrowOpacity', v)}
          />

          <div class='divider'></div>

          <Toggle
            label='Ponder Arrow'
            checked={config.showPonderMove}
            tooltip='Shows the move the engine expects the opponent to play next.'
            onChange={(v) => updateSetting('showPonderMove', v)}
          />

          <div
            class='mt-2 transition-fade'
            style={{
              opacity: config.showPonderMove ? 1 : 0.5,
              pointerEvents: config.showPonderMove ? 'all' : 'none',
            }}
          >
            <div class='grid-2'>
              <ColorPicker
                label='Color'
                value={config.ponderMoveArrowColor}
                onChange={(v) => updateSetting('ponderMoveArrowColor', v)}
              />
              <Select
                value={config.ponderMoveArrowStyle}
                options={[
                  { label: 'Classic', value: 'classic' },
                  { label: 'Slim', value: 'slim' },
                  { label: 'Bold', value: 'bold' },
                ]}
                onChange={(v) => updateSetting('ponderMoveArrowStyle', v)}
              />
            </div>
            <Slider
              label='Opacity'
              value={config.ponderMoveArrowOpacity}
              min={0.1}
              max={1.0}
              step={0.1}
              onChange={(v) => updateSetting('ponderMoveArrowOpacity', v)}
            />
          </div>
        </div>
      )}

      {/* Tab Content: Diagnostics */}
      {activeTab === 'diagnostics' && (
        <div class='tab-content active'>
          <div class='terminal-window' ref={terminalRef}>
            {terminalLines.length === 0 && (
              <div class='terminal-line placeholder'>Engine idle...</div>
            )}
            {terminalLines.map((line, i) => {
              const scoreVal =
                line.score?.type === 'mate'
                  ? `#${line.score.value}`
                  : (line.score?.value / 100).toFixed(2);
              return (
                <div class='terminal-line' key={i}>
                  <span class='depth'>[D{line.depth}]</span>
                  <span class='score'>{scoreVal}</span>
                  <span class='pv'>{line.pv}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Fragment>
  );
}
