import { GM_SOCKET_HUB_SYMBOL } from '../../symbols';

export const LICHESS_PLAY_REGEX = /lichess\.org\/play\/.*v\d+/;

const NativeWebSocket = window.WebSocket;

export class LichessWebSocket extends NativeWebSocket {
  public isLichessPlay = false;
  public ackOffset = 0;
  public lastSniffedAck = 0;
  #onmessage: ((this: WebSocket, ev: MessageEvent) => any) | null = null;

  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);

    const urlStr = url.toString();

    // 1. Identify if this is the game connection
    if (LICHESS_PLAY_REGEX.test(urlStr)) {
      this.isLichessPlay = true;
      console.log(
        '%c[Grandmaster] Lichess Play WebSocket Detected & Hijacked',
        'color: #0f0; font-weight: bold;'
      );
    }

    // 2. Add to Hub
    if (!(window as any)[GM_SOCKET_HUB_SYMBOL]) (window as any)[GM_SOCKET_HUB_SYMBOL] = new Set();
    (window as any)[GM_SOCKET_HUB_SYMBOL].add(this);

    // Remove from hub on close
    this.addEventListener('close', () => {
      (window as any)[GM_SOCKET_HUB_SYMBOL].delete(this);
    });
  }

  // --- Outgoing Interception ---
  public override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (!this.isLichessPlay || typeof data !== 'string') {
      return super.send(data);
    }

    let modifiedData = data;
    try {
      const msg = JSON.parse(data);
      // Sync sequence numbers (ack field 'a')
      if (msg.d && typeof msg.d.a === 'number') {
        this.lastSniffedAck = msg.d.a;
        if (this.ackOffset > 0) {
          msg.d.a += this.ackOffset;
          modifiedData = JSON.stringify(msg);
        }
      }
    } catch (e) {
      /* ignore */
    }

    super.send(modifiedData);
  }

  // --- Incoming Interception ---
  public override get onmessage(): ((this: WebSocket, ev: MessageEvent) => any) | null {
    return this.#onmessage;
  }

  public override set onmessage(callback: ((this: WebSocket, ev: MessageEvent) => any) | null) {
    if (!this.isLichessPlay) {
      super.onmessage = callback;
      return;
    }

    this.#onmessage = (event: MessageEvent) => {
      let data = event.data;
      if (typeof data === 'string' && this.ackOffset > 0) {
        try {
          const msg = JSON.parse(data);
          if (msg.t === 'ack' && typeof msg.d === 'number') {
            msg.d -= this.ackOffset; // Shift back for the client
            data = JSON.stringify(msg);
          }
        } catch (e) {
          /* ignore */
        }
      }

      const newEvent = new MessageEvent('message', {
        data,
        origin: event.origin,
        lastEventId: event.lastEventId,
        source: event.source,
        ports: (event as any).ports ? [...(event as any).ports] : [],
      });

      if (callback) callback.call(this, newEvent);
    };

    super.onmessage = this.#onmessage;
  }

  /**
   * Specialized move injection for Lichess
   */
  public sendMove(uci: string): void {
    if (!this.isLichessPlay) return;

    const nextServerAck = this.lastSniffedAck + this.ackOffset;
    this.ackOffset++;

    const payload = {
      t: 'move',
      d: {
        u: uci,
        b: 1,
        l: Math.floor(Math.random() * 100) + 60,
        a: nextServerAck,
      },
    };

    console.log(`%c[Grandmaster] Injecting Move: ${uci} | Seq: ${nextServerAck}`, 'color: #0ff');
    super.send(JSON.stringify(payload));
  }

  override get toString() {
    return '[native code]';
  }
}
