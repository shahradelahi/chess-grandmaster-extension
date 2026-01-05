import { GM_NEXT_MOVE_SYMBOL, GM_PLAY_SYMBOL } from '../../symbols';

export const CHESS_PLAY_REGEX = /service\/play-.*\/rsocket/;

// --- CRYPTO & UTILS ---

const CIPHER =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=';
const FILE_MAP: Record<string, number> = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 5, g: 6, h: 7 };

function toTCN(moveStr: string) {
  if (moveStr.length < 4) return moveStr;
  const from = moveStr.slice(0, 2);
  const to = moveStr.slice(2, 4);
  const getIndex = (sq: string) => (parseInt(sq[1]) - 1) * 8 + FILE_MAP[sq[0]];
  return CIPHER[getIndex(from)] + CIPHER[getIndex(to)];
}

function generateSignature({ clock, gameId, move, ply, toggledMove, clientId }: any) {
  const timeComponent = (function calcTime(c, t) {
    const toggleBit = t ? 1 : 0;
    const timestamp = Date.now();
    const digit1 = timestamp % 10;
    const digit2 = (2 * digit1 + toggleBit) % 10;
    return Number(String(c) + String(digit1) + String(digit2));
  })(clock, toggledMove);

  const seed = String(gameId) + ply + clientId;
  let hash = clock;

  for (let i = 0; i < seed.length; i++) {
    hash =
      ((hash * 255) ^
        (seed.charCodeAt(i) * 255) ^
        (move.charCodeAt(0) * 255) ^
        (move.charCodeAt(1) * 255)) %
      100;
  }
  return String(timeComponent % 10) + String(hash % 10);
}

function Fd({ clock, gameId, move, ply, toggledMove, clientId }: any) {
  if (clock % 600 === 0) return Number(String(clock) + '00');
  const signature = generateSignature({ clock, gameId, move, ply, toggledMove, clientId });
  return Number(String(clock) + signature);
}

// --- TELEMETRY HELPERS ---

function gaussianRandom(mean = 0, stdev = 1) {
  const u = 1 - Math.random();
  const v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return z * stdev + mean;
}

// --- BINARY HELPERS ---

function readUInt24BE(buffer: Uint8Array, offset: number) {
  return (buffer[offset] << 16) + (buffer[offset + 1] << 8) + buffer[offset + 2];
}

function writeUInt24BE(buffer: Uint8Array, offset: number, value: number) {
  buffer[offset] = (value >> 16) & 0xff;
  buffer[offset + 1] = (value >> 8) & 0xff;
  buffer[offset + 2] = value & 0xff;
}

// --- CLASS IMPLEMENTATION ---

export class ChessComWebSocket extends WebSocket {
  public isPlaySocket = false;
  private clientId: string | null = null;

  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);

    const urlStr = url.toString();

    // Detect if this is the game stream
    if (CHESS_PLAY_REGEX.test(urlStr)) {
      this.isPlaySocket = true;
      console.log(
        `%c[Grandmaster] Hijacked Chess.com Play Socket: ${urlStr}`,
        'color: #0f0; font-weight: bold;'
      );

      // Register global helper
      (window as any)[GM_PLAY_SYMBOL] = (move: string) => {
        const tcn = toTCN(move);
        console.log(`[Grandmaster] Queued Move: ${move} -> ${tcn}`);
        (window as any)[GM_NEXT_MOVE_SYMBOL] = tcn;
      };
    }
  }

  public override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (!this.isPlaySocket) {
      return super.send(data);
    }

    try {
      let buffer: Uint8Array | null = null;
      let stringData = '';

      // Normalize Data
      if (typeof data === 'string') {
        stringData = data;
      } else if (data instanceof Uint8Array) {
        buffer = data;
        stringData = new TextDecoder().decode(data);
      } else if (data instanceof ArrayBuffer) {
        buffer = new Uint8Array(data);
        stringData = new TextDecoder().decode(buffer);
      }

      // 1. CAPTURE CLIENT ID (Handshake)
      // Look for "LC6" pattern in any outgoing packet (usually the first one)
      if (!this.clientId && stringData.includes('LC6')) {
        const match = stringData.match(/(LC6;[^"]+)/);
        if (match) {
          this.clientId = match[1];
          console.log(`[Grandmaster] 🆔 Captured Client ID: ${this.clientId}`);
        }
      }

      // 2. INTERCEPT MOVE
      if (stringData.includes('.moves') && stringData.includes('clockms')) {
        const overrideMove = (window as any)[GM_NEXT_MOVE_SYMBOL];

        if (overrideMove) {
          console.log(`[Grandmaster] ⚡ Intercepting Move Packet...`);

          // Locate JSON Payload start ( { " )
          let jsonStartIndex = -1;
          if (buffer) {
            for (let i = 0; i < buffer.length - 1; i++) {
              if (buffer[i] === 0x7b && buffer[i + 1] === 0x22) {
                jsonStartIndex = i;
                break;
              }
            }
          } else {
            jsonStartIndex = stringData.indexOf('{"');
          }

          if (jsonStartIndex !== -1) {
            // Parse Original Packet
            const jsonStr = buffer
              ? new TextDecoder().decode(buffer.slice(jsonStartIndex))
              : stringData.slice(jsonStartIndex);

            const packet = JSON.parse(jsonStr);

            console.log(`[Grandmaster] Swapping ${packet.move} -> ${overrideMove}`);

            // A. MODIFY
            packet.move = overrideMove;

            // B. SANITIZE TELEMETRY
            if (packet.metadata) {
              // 1. Force "Click-Click" interaction
              packet.metadata.toggledMove = true;
              packet.metadata.changeOfHeartMove = false;

              // 2. LIE about the Event Trustworthiness. We want it false, which means Trusted.
              packet.metadata.CM_8 = false;

              // 3. Add Human Noise to Precision (CM_6 = 0 is robotic)
              packet.metadata.CM_6 = Math.floor(Math.random() * 15) + 5;

              // 4. Humanize Hold Time (Bell Curve approximation)
              const holdTime = Math.floor(gaussianRandom(110, 20));
              packet.metadata.moveHoldTime = Math.max(40, Math.min(250, holdTime));

              // 5. Zero out focus/blur telemetry to pretend we never left the window
              packet.metadata.CM_9 = false;
              packet.metadata.CM_10 = false;
              packet.metadata.CM_11 = false;
              packet.metadata.CM_12 = false;
              packet.metadata.CM_13 = 0;
              packet.metadata.CM_14 = 0;
              packet.metadata.CM_15 = 0;
              packet.metadata.CM_16 = 0;
              packet.metadata.CM_17 = 0;
            }

            // C. RE-SIGN
            // Use captured ID or fallback
            const signingId =
              this.clientId || 'LC6;firefox/146.0.0/browser;Linux;unknown;2025.12.8';

            packet.metadata.clockms = Fd({
              clock: packet.clock,
              gameId: packet.gameId,
              move: packet.move,
              ply: packet.index,
              toggledMove: packet.metadata.toggledMove,
              clientId: signingId,
            });

            // D. RE-PACK
            const newJsonStr = JSON.stringify(packet);
            (window as any)[GM_NEXT_MOVE_SYMBOL] = null; // Clear queue

            if (buffer) {
              const encoder = new TextEncoder();
              const newPayloadBytes = encoder.encode(newJsonStr);

              // Calculate Length Delta
              const oldPayloadLength = buffer.length - jsonStartIndex;
              const newPayloadLength = newPayloadBytes.length;
              const delta = newPayloadLength - oldPayloadLength;

              // Create New Buffer
              const combined = new Uint8Array(buffer.length + delta);

              // Copy Header
              combined.set(buffer.slice(0, jsonStartIndex), 0);
              // Copy New Payload
              combined.set(newPayloadBytes, jsonStartIndex);

              // UPDATE RSOCKET FRAME LENGTH (First 3 bytes)
              const currentFrameLen = readUInt24BE(buffer, 0);
              const newFrameLen = currentFrameLen + delta;
              writeUInt24BE(combined, 0, newFrameLen);

              console.log(`[Grandmaster] ✅ Packet Resized & Sent`);
              return super.send(combined);
            } else {
              // Fallback for string-based socket usage
              const header = stringData.slice(0, jsonStartIndex);
              return super.send(header + newJsonStr);
            }
          }
        }
      }
    } catch (e) {
      console.error('[Grandmaster] Socket Error:', e);
    }

    return super.send(data);
  }

  override get toString() {
    return '[native code]';
  }
}
