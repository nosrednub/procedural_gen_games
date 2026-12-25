// Little painted icons for the interface, drawn on tiny canvases and shown upscaled with
// pixelated sampling, so they sit in the game's pixel grid with a soft painted edge.

import type { IconName } from './ui-achievements';

export type Icon =
  | IconName
  | 'target' | 'pole' | 'check' | 'notebook' | 'leaf' | 'plane' | 'star' | 'medal' | 'journal' | 'gear' | 'tablet' | 'lock' | 'car' | 'water' | 'trip';

type Ctx = CanvasRenderingContext2D;
const INK = '#5a4330';
const cache = new Map<string, string>();

/** A data URL for the icon, painted at `px` square (the CSS scales it up). */
export function icon(name: Icon, px = 24, grey = false): string {
  const k = `${name}:${px}:${grey}`;
  let url = cache.get(k);
  if (url) return url;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  // (Painted on the CPU: reading an icon back from a GPU canvas waits on everything the GPU has queued,
  // the frames of the drive included, and the first objective of a kind would stall the picture.)
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(px / 24, px / 24);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  PAINT[name](g);
  if (grey) {
    const d = g.getImageData(0, 0, px, px);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = d.data[i] * 0.3 + d.data[i + 1] * 0.55 + d.data[i + 2] * 0.15;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 120 + v * 0.35;
      d.data[i + 3] *= 0.55;
    }
    g.putImageData(d, 0, 0);
  }
  url = c.toDataURL();
  cache.set(k, url);
  return url;
}

/** An <img> of the icon, styled by class. */
export function iconEl(name: Icon, cls = 'rtui-ico', px = 24, grey = false): HTMLImageElement {
  const im = document.createElement('img');
  im.src = icon(name, px, grey);
  im.className = cls;
  im.alt = '';
  im.draggable = false;
  return im;
}

function disc(g: Ctx, x: number, y: number, r: number, fill: string, stroke?: string, w = 1.2) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.stroke();
  }
}
function line(g: Ctx, pts: number[], col: string, w: number) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.strokeStyle = col;
  g.lineWidth = w;
  g.stroke();
}
function poly(g: Ctx, pts: number[], fill: string, stroke?: string, w = 1.2) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.stroke();
  }
}
/** The round badge every achievement sits on. */
function badge(g: Ctx, a: string, b: string) {
  const gr = g.createRadialGradient(9, 8, 2, 12, 12, 12);
  gr.addColorStop(0, a);
  gr.addColorStop(1, b);
  disc(g, 12, 12, 10.6, gr as unknown as string, INK, 1.3);
  g.beginPath();
  g.arc(12, 12, 8.6, Math.PI * 1.1, Math.PI * 1.6);
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.lineWidth = 1.2;
  g.stroke();
}

const PAINT: Record<Icon, (g: Ctx) => void> = {
  target(g) {
    disc(g, 12, 12, 8, '#f6e7c8', '#c98a3c', 2);
    disc(g, 12, 12, 4, '#e0913a');
  },
  pole(g) {
    line(g, [12, 2, 12, 23], '#6b4a2e', 2.2);
    line(g, [4, 6, 20, 6], '#6b4a2e', 1.8);
    line(g, [6, 10, 18, 10], '#6b4a2e', 1.4);
    line(g, [0, 5, 4, 6, 12, 7, 20, 6, 24, 4], 'rgba(60,45,35,.55)', 0.8);
    line(g, [0, 9, 6, 10, 18, 10, 24, 8], 'rgba(60,45,35,.45)', 0.8);
    poly(g, [8, 23, 12, 20, 16, 23], '#7d9a4a');
  },
  check(g) {
    disc(g, 12, 12, 10, '#8fb56a', '#4f7a34', 1.4);
    line(g, [7, 12.5, 10.5, 16, 17, 8.5], '#fffbe9', 2.6);
  },
  notebook(g) {
    // A spiral notebook with a brass compass on the cover, as in the reference.
    poly(g, [5, 2, 21, 3, 21, 22, 5, 22], '#c98a52', INK, 1.2);
    poly(g, [7, 4, 20, 4.6, 20, 20.5, 7, 20.5], '#dca36a');
    for (let y = 4; y < 22; y += 3) line(g, [3, y, 6.5, y], '#8a7a6a', 1.2);
    poly(g, [16, 20, 19, 20, 19, 24, 17.5, 22.6, 16, 24], '#b8463a');
    disc(g, 13.5, 12, 5.6, '#d8b25a', '#7a5a2a', 1.1);
    disc(g, 13.5, 12, 4.2, '#f7f0dc');
    poly(g, [13.5, 8.5, 14.6, 12, 13.5, 12, 12.4, 12], '#c44a3a');
    poly(g, [13.5, 15.5, 14.6, 12, 13.5, 12, 12.4, 12], '#3a4a6a');
    disc(g, 13.5, 6, 1, '#d8b25a', '#7a5a2a', 0.6);
  },
  leaf(g) {
    g.beginPath();
    g.moveTo(4, 20);
    g.quadraticCurveTo(4, 5, 20, 4);
    g.quadraticCurveTo(19, 19, 4, 20);
    g.fillStyle = '#6fa04a';
    g.fill();
    g.strokeStyle = '#3f6a2a';
    g.lineWidth = 1.1;
    g.stroke();
    line(g, [4, 20, 15, 9], '#a9cf7a', 1.1);
  },
  plane(g) {
    poly(g, [2, 11, 22, 3, 13, 21, 11, 13], '#fbf6ea', INK, 1.1);
    line(g, [11, 13, 22, 3], INK, 0.9);
    line(g, [11, 13, 9, 18, 13, 16], INK, 0.9);
  },
  star(g) {
    const p: number[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 4.6 : 10;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      p.push(12 + Math.cos(a) * r, 12.6 + Math.sin(a) * r);
    }
    poly(g, p, '#f5c64a', '#a86e1e', 1.3);
    disc(g, 9.5, 9.5, 1.3, 'rgba(255,255,255,.7)');
  },
  medal(g) {
    poly(g, [7, 1, 11, 1, 13, 10, 9, 10], '#4a7ac0');
    poly(g, [13, 1, 17, 1, 15, 10, 11, 10], '#d0503a');
    disc(g, 12, 15, 7, '#f2c14e', '#a86e1e', 1.3);
    disc(g, 12, 15, 4.2, '#f8d97a');
    disc(g, 10.5, 13.5, 1, 'rgba(255,255,255,.8)');
  },
  journal(g) {
    poly(g, [3, 4, 12, 6, 12, 22, 3, 20], '#fbf3dc', INK, 1.1);
    poly(g, [21, 4, 12, 6, 12, 22, 21, 20], '#f4e8c8', INK, 1.1);
    for (let y = 9; y < 19; y += 3) {
      line(g, [5, y, 10, y + 0.6], '#b9a280', 0.8);
      line(g, [14, y + 0.6, 19, y], '#b9a280', 0.8);
    }
    line(g, [17, 2, 17, 9], '#c0453a', 1.6);
  },
  gear(g) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      line(g, [12 + Math.cos(a) * 6, 12 + Math.sin(a) * 6, 12 + Math.cos(a) * 10, 12 + Math.sin(a) * 10], '#8a96a8', 3.2);
    }
    disc(g, 12, 12, 7, '#a7b3c4', '#5a6474', 1.2);
    disc(g, 12, 12, 2.8, '#fbf6ea', '#5a6474', 1);
  },
  tablet(g) {
    g.beginPath();
    g.roundRect(3, 5, 18, 14, 3);
    g.fillStyle = '#3a4258';
    g.fill();
    g.beginPath();
    g.roundRect(5, 7, 14, 10, 1.5);
    g.fillStyle = '#9fd0e8';
    g.fill();
    disc(g, 9, 11, 1.6, '#f5c64a');
    poly(g, [5, 17, 10, 12.5, 14, 15, 16, 13.5, 19, 17], '#7db35a');
  },
  lock(g) {
    g.beginPath();
    g.arc(12, 10, 4.5, Math.PI, 0);
    g.strokeStyle = '#8a8070';
    g.lineWidth = 2.2;
    g.stroke();
    g.beginPath();
    g.roundRect(6, 10, 12, 10, 2);
    g.fillStyle = '#b9ad98';
    g.fill();
    g.strokeStyle = '#7a705f';
    g.lineWidth = 1;
    g.stroke();
    disc(g, 12, 14.5, 1.4, '#6a604f');
  },
  car(g) {
    g.beginPath();
    g.roundRect(2, 11, 20, 7, 3);
    g.fillStyle = '#d0603a';
    g.fill();
    poly(g, [6, 11, 8.5, 6, 16, 6, 19, 11], '#d0603a');
    poly(g, [8, 10.5, 9.6, 7.2, 12, 7.2, 12, 10.5], '#bfe3f2');
    poly(g, [13, 10.5, 13, 7.2, 15.4, 7.2, 17.4, 10.5], '#bfe3f2');
    disc(g, 7, 18, 2.6, '#3a3a44', '#222', 0.8);
    disc(g, 17, 18, 2.6, '#3a3a44', '#222', 0.8);
    disc(g, 7, 18, 1, '#aaa');
    disc(g, 17, 18, 1, '#aaa');
  },
  water(g) {
    g.beginPath();
    g.moveTo(12, 2);
    g.bezierCurveTo(16, 8, 19, 11, 19, 15);
    g.arc(12, 15, 7, 0, Math.PI);
    g.bezierCurveTo(5, 11, 8, 8, 12, 2);
    g.fillStyle = '#7cc0e6';
    g.fill();
    g.strokeStyle = '#3a78a8';
    g.lineWidth = 1.2;
    g.stroke();
    disc(g, 9.5, 14, 1.6, 'rgba(255,255,255,.75)');
  },
  // ---- Achievement badges ----
  road(g) {
    badge(g, '#bfe1f0', '#7fb2d2');
    poly(g, [9, 6, 15, 6, 21, 21, 3, 21], '#6a6a72');
    line(g, [12, 8, 12, 10], '#fbf6ea', 1.2);
    line(g, [12, 12.5, 12, 15], '#fbf6ea', 1.4);
    line(g, [12, 17.5, 12, 21], '#fbf6ea', 1.7);
    poly(g, [3, 21, 9, 6, 2.5, 13], '#8fbf5a');
    poly(g, [21, 21, 15, 6, 21.5, 13], '#8fbf5a');
  },
  flag(g) {
    badge(g, '#f8e3a8', '#e0b25a');
    line(g, [8, 5, 8, 20], '#6b4a2e', 1.6);
    poly(g, [8.5, 5.5, 18, 7.5, 8.5, 12], '#d0503a', '#8a2e22', 0.9);
    poly(g, [4, 20, 9, 16, 13, 18, 17, 15, 21, 20], '#7aa850');
  },
  wire(g) {
    badge(g, '#f9e6c0', '#eab872');
    line(g, [8, 4, 8, 21], '#6b4a2e', 1.8);
    line(g, [4.5, 7, 11.5, 7], '#6b4a2e', 1.4);
    line(g, [2, 6.5, 8, 7, 14, 10, 22, 9], '#4a3a2e', 0.9);
    line(g, [2, 9.5, 8, 7, 15, 13, 22, 12], '#4a3a2e', 0.9);
    disc(g, 16, 10.6, 2.2, '#f2c8a2', '#9a6a4a', 0.8);
  },
  post(g) {
    badge(g, '#dcedc4', '#a6c97a');
    for (const x of [6, 12, 18]) poly(g, [x - 1.6, 20, x - 1.6, 8, x, 6, x + 1.6, 8, x + 1.6, 20], '#b88a5a', '#6b4a2e', 0.9);
    line(g, [3, 11, 21, 11], '#8a6a4a', 1.2);
    line(g, [3, 16, 21, 16], '#8a6a4a', 1.2);
  },
  wave(g) {
    badge(g, '#fde2cf', '#f2b08a');
    g.save();
    g.translate(12, 13);
    g.rotate(-0.3);
    g.beginPath();
    g.roundRect(-4.5, -1, 9, 8, 3);
    g.fillStyle = '#f0c29a';
    g.fill();
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.roundRect(-4.4 + i * 2.3, -7 + Math.abs(i - 1.5) * 0.9, 2, 7, 1);
      g.fill();
    }
    g.beginPath();
    g.roundRect(4, 0, 2, 5, 1);
    g.fill();
    g.restore();
    line(g, [3, 6, 4.5, 4], '#a8644a', 0.9);
    line(g, [19.5, 4, 21, 6], '#a8644a', 0.9);
  },
  bridge(g) {
    badge(g, '#cde6f0', '#88bcd6');
    poly(g, [2, 17, 22, 17, 22, 21, 2, 21], '#5a9ac0');
    line(g, [3, 15, 21, 15], '#7a3e2e', 1.6);
    line(g, [5, 15, 5, 8, 19, 8, 19, 15], '#a04a34', 1.4);
    line(g, [5, 15, 9, 8, 12, 15, 15, 8, 19, 15], '#a04a34', 1.1);
  },
  map(g) {
    badge(g, '#eef0c8', '#c8cf86');
    poly(g, [4, 7, 9, 5, 15, 7, 20, 5, 20, 18, 15, 20, 9, 18, 4, 20], '#fbf3dc', INK, 0.9);
    line(g, [9, 5, 9, 18], 'rgba(90,67,48,.4)', 0.8);
    line(g, [15, 7, 15, 20], 'rgba(90,67,48,.4)', 0.8);
    poly(g, [5, 17, 8, 12, 10, 15, 13, 10, 16, 16, 19, 13, 19, 17], '#8fbf5a');
    line(g, [6, 9, 10, 11, 13, 9, 17, 12], '#d0503a', 1);
    disc(g, 17, 12, 1.3, '#d0503a');
  },
  // (The sun, a cloud with rain in it, and the road under them: the trip as it is.)
  trip(g) {
    badge(g, '#cfe9f6', '#8cc0dc');
    disc(g, 9, 9, 4, '#ffd76a', '#e39a3a', 0.9);
    for (const [x, y, r] of [[12, 13, 2.6], [15.4, 11.4, 3.3], [18, 13.4, 2.3]]) disc(g, x, y, r, '#fbfdff');
    line(g, [10.6, 15.6, 19.2, 15.6], '#fbfdff', 1.6);
    line(g, [12.6, 17.4, 12, 19.4], '#4a88b8', 1.1);
    line(g, [15.6, 17.4, 15, 19.4], '#4a88b8', 1.1);
    line(g, [18.4, 17.4, 17.8, 19.4], '#4a88b8', 1.1);
  },
  moon(g) {
    badge(g, '#4a5888', '#262e50');
    disc(g, 12, 12, 6, '#f6eabf');
    disc(g, 14.8, 10.4, 5.2, '#33406a');
    for (const [x, y] of [[6, 7], [17, 16], [8, 17], [18, 6]]) disc(g, x, y, 0.7, '#fff6d0');
  },
  sunrise(g) {
    badge(g, '#fbd7a8', '#e48a6a');
    disc(g, 12, 15, 5, '#fff0b0');
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (1.1 + i * 0.2);
      line(g, [12 + Math.cos(a) * 6.8, 15 + Math.sin(a) * 6.8, 12 + Math.cos(a) * 8.6, 15 + Math.sin(a) * 8.6], '#fff0b0', 1.2);
    }
    poly(g, [2.5, 15, 21.5, 15, 20, 19, 4, 19], '#8a6a8a');
    poly(g, [4, 19, 20, 19, 17, 21.5, 7, 21.5], '#6a5070');
  },
  snow(g) {
    badge(g, '#e4f0fa', '#a8c6e0');
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      const c = Math.cos(a) * 7;
      const s = Math.sin(a) * 7;
      line(g, [12 - c, 12 - s, 12 + c, 12 + s], '#fbfdff', 1.8);
      line(g, [12 - c, 12 - s, 12 + c, 12 + s], '#6a92b8', 0.7);
    }
    disc(g, 12, 12, 1.6, '#fbfdff', '#6a92b8', 0.7);
  },
};
