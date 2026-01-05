import { Arrow } from '../board';
import { getSquareCoordinates } from '../utils/chess';
import { createSVGElement, Point, Vector } from '../utils/graphics';

export class ArrowManager {
  private svg: Element;
  private arrowGroup: Element;
  private hintGroup: HTMLElement;

  constructor(overlayElement: HTMLElement) {
    this.hintGroup = document.createElement('div');
    this.hintGroup.className = 'gm-hint-layer';
    this.hintGroup.style.position = 'absolute';
    this.hintGroup.style.top = '0';
    this.hintGroup.style.left = '0';
    this.hintGroup.style.width = '100%';
    this.hintGroup.style.height = '100%';
    this.hintGroup.style.pointerEvents = 'none';

    overlayElement.appendChild(this.hintGroup);

    this.svg = createSVGElement('svg', {
      viewBox: '0 0 100 100',
      class: 'gm-arrow-surface',
    });

    this.arrowGroup = createSVGElement('g', { class: 'gm-arrow-layer' });
    this.svg.appendChild(this.arrowGroup);

    if (!overlayElement.querySelector('.gm-arrow-surface')) {
      overlayElement.appendChild(this.svg);
    }
  }

  public clearHints() {
    this.hintGroup.innerHTML = '';
  }

  public drawHint(sq: string, color: string, isFlipped: boolean, type: 'from' | 'to') {
    const coords = getSquareCoordinates(sq, isFlipped);
    if (!coords) return;

    const el = document.createElement('div');
    el.className = `gm-hint ${type === 'from' ? 'gm-hint-from' : 'gm-hint-to'}`;
    el.style.backgroundColor = color;
    el.style.left = `${coords.col * 12.5}%`;
    el.style.top = `${coords.row * 12.5}%`;

    this.hintGroup.appendChild(el);
  }

  public clearArrows(keepBest: boolean = false) {
    if (!keepBest) {
      this.arrowGroup.innerHTML = '';
      return;
    }
    Array.from(this.arrowGroup.children).forEach((child) => {
      if (child.getAttribute('data-is-best') !== 'true') child.remove();
    });
  }

  public draw(arrow: Arrow, isFlipped: boolean) {
    const start = this.getSquareCenter(arrow.from, isFlipped);
    const end = this.getSquareCenter(arrow.to, isFlipped);
    if (!start || !end) return;

    // --- 1. CONFIGURATION ---
    const isBold = arrow.style === 'bold';
    const isSlim = arrow.style === 'slim';

    const dims = {
      headLen: isBold ? 5 : isSlim ? 3 : 4,
      headWidth: isBold ? 5 : isSlim ? 2 : 3,
      shaftWidth: isBold ? 2 : isSlim ? 0.8 : 1.2,
    };

    // --- 2. VECTOR MATH ---
    const diff = Vector.sub(end, start);
    const length = Vector.len(diff);
    if (length === 0) return;

    const u = Vector.norm(diff); // Unit vector
    const perp = Vector.perp(u); // Perpendicular vector

    // Adjust tip position for text/circles
    let tip = { ...end };
    if (arrow.lineNumber !== undefined) {
      const shortenDist = 3.5; // Radius 2.5 + Gap 1.0
      if (length > shortenDist) {
        tip = Vector.sub(end, { x: u.x * shortenDist, y: u.y * shortenDist });
      }
    }

    // --- 3. POLYGON CONSTRUCTION ---
    const p = (point: Point, offset: number, sideVector: Point) => ({
      x: point.x + sideVector.x * offset,
      y: point.y + sideVector.y * offset,
    });

    const shaftL = p(start, -dims.shaftWidth / 2, perp);
    const shaftR = p(start, dims.shaftWidth / 2, perp);
    const headBaseCenter = Vector.sub(tip, { x: u.x * dims.headLen, y: u.y * dims.headLen });
    const headL = p(headBaseCenter, -dims.headWidth / 2, perp);
    const headR = p(headBaseCenter, dims.headWidth / 2, perp);
    const neckL = p(headBaseCenter, -dims.shaftWidth / 2, perp);
    const neckR = p(headBaseCenter, dims.shaftWidth / 2, perp);

    const polyPoints = [shaftL, neckL, headL, tip, headR, neckR, shaftR]
      .map((pt) => `${pt.x},${pt.y}`)
      .join(' ');

    // --- 4. DOM CREATION ---
    const group = createSVGElement('g', {
      class: 'gm-arrow-group',
      'data-is-best': String(!!arrow.isBest),
    });

    const polygon = createSVGElement('polygon', {
      class: 'gm-arrow',
      points: polyPoints,
      fill: arrow.color || '#ffaa00',
      opacity: (arrow.opacity || 0.8).toString(),
    });
    group.appendChild(polygon);

    // --- 5. TEXT / INFO OVERLAY ---
    if (arrow.lineNumber !== undefined) {
      this.drawAnnotation(group, end, u, arrow);
    }

    this.arrowGroup.appendChild(group);
  }

  private drawAnnotation(group: Element, end: Point, u: Point, arrow: Arrow) {
    const shift = arrow.isSharedTarget ? 6.5 : 0;
    const cx = end.x - u.x * shift;
    const cy = end.y - u.y * shift;

    group.appendChild(
      createSVGElement('circle', {
        cx: String(cx),
        cy: String(cy),
        r: '2.5',
        fill: 'rgba(0,0,0,0.7)',
      })
    );

    const text = createSVGElement('text', {
      x: String(cx),
      y: String(cy + 1),
      fill: '#fff',
      'font-size': '2.5',
      'text-anchor': 'middle',
      'font-weight': 'bold',
    });
    text.textContent = arrow.lineNumber === 0 ? '★' : String(arrow.lineNumber);
    group.appendChild(text);

    if (arrow.analysis) {
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      const val =
        arrow.analysis.score.type === 'mate'
          ? `M${arrow.analysis.score.value}`
          : (arrow.analysis.score.value / 100).toFixed(2);
      title.textContent = `${val} / D${arrow.analysis.depth}\n${arrow.analysis.pv}`;
      group.appendChild(title);
    }
  }

  private getSquareCenter(sq: string, isFlipped: boolean): Point | null {
    const coords = getSquareCoordinates(sq, isFlipped);
    if (!coords) return null;
    return {
      x: coords.col * 12.5 + 6.25,
      y: coords.row * 12.5 + 6.25,
    };
  }
}
