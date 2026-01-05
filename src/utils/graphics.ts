export interface Point {
  x: number;
  y: number;
}

/**
 * Creates an SVG element with attributes.
 */
export function createSVGElement(type: string, attrs: Record<string, string>): Element {
  const el = document.createElementNS('http://www.w3.org/2000/svg', type);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

/**
 * Basic Vector Math Helpers
 */
export const Vector = {
  sub: (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y }),
  add: (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y }),
  len: (v: Point): number => Math.sqrt(v.x * v.x + v.y * v.y),
  norm: (v: Point): Point => {
    const l = Math.sqrt(v.x * v.x + v.y * v.y);
    return l === 0 ? { x: 0, y: 0 } : { x: v.x / l, y: v.y / l };
  },
  // Rotate 90 degrees
  perp: (v: Point): Point => ({ x: -v.y, y: v.x }),
};

/**
 * Returns a random offset within a certain percentage of the given size.
 * Useful for humanizing click coordinates.
 */
export function getRandomOffset(size: number, percent = 0.6): number {
  return (Math.random() - 0.5) * (size * percent);
}
