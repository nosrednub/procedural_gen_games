// The trip map: a hand-drawn road-trip map on cream paper, drawn from the route's own data.
// The road behind and ahead is inked in a colour per landscape, labelled, with the car's
// spot, bridges and the next place. Used by the tablet's Map page (and M).

import type { Route, Biome } from './route';
import { stretchName, placeColor } from './trips';
import { side as seat } from './side';

const INK = '#4b3a2a';
const COLORS: Record<Biome, string> = {
  farm: '#d6b24a',
  pasture: '#8fbf5a',
  meadow: '#a6cf6a',
  prairie: '#cfae5e',
  forest: '#4f8a4a',
  pine: '#2f6e58',
  birch: '#9db86a',
  lake: '#4fa3d8',
  wetland: '#5fa39a',
  coast: '#e29b6a',
  desert: '#e3a24f',
  canyon: '#c4623a',
  mountain: '#8b88a6',
  vineyard: '#9a5f96',
  paddy: '#79b96a',
  bamboo: '#5fb08a',
};

export interface MapData {
  route: Route;
  /** The car's distance along the road. */
  s: number;
  /** Metres driven this trip. */
  tripM: number;
}

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
/** A small steady wobble, so lines look inked by hand. */
const wob = (s: number, k: number) => Math.sin(s * 0.013 + k) * 1.6 + Math.sin(s * 0.041 + k * 2.3) * 0.9;

export function drawMap(cv: HTMLCanvasElement, d: MapData, u: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const { route, s } = d;
  route.ensure(s + 9000);

  // The stretch of road drawn: some behind, the planned road ahead.
  const a = Math.max(0, s - 7000);
  const last = route.stretches[route.stretches.length - 1];
  const b = Math.min(last.s1, s + 11000);
  const pts: { s: number; x: number; z: number }[] = [];
  for (let q = a; q <= b; q += 40) {
    const p = route.at(q);
    pts.push({ s: q, x: p.x, z: p.z });
  }
  // Turn the map so the road's long way runs along the page's long side (the compass shows north).
  let mx = 0;
  let mz = 0;
  for (const p of pts) (mx += p.x / pts.length), (mz += p.z / pts.length);
  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  for (const p of pts) (sxx += (p.x - mx) ** 2), (szz += (p.z - mz) ** 2), (sxz += (p.x - mx) * (p.z - mz));
  const axis = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const rot = (W >= H ? -axis : Math.PI / 2 - axis);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  // (Sitting on the left the world is seen turned over: the map too, so a bend goes the way it is seen to; its words don't.)
  const rx = (x: number, z: number) => seat.dir((x - mx) * cr - (z - mz) * sr);
  const rz = (x: number, z: number) => (x - mx) * sr + (z - mz) * cr;
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const p of pts) (x0 = Math.min(x0, rx(p.x, p.z))), (x1 = Math.max(x1, rx(p.x, p.z))), (z0 = Math.min(z0, rz(p.x, p.z))), (z1 = Math.max(z1, rz(p.x, p.z)));
  const padX = 46 * u + 40;
  const padY = 50 * u + 24;
  const sc = Math.min((W - padX * 2) / Math.max(200, x1 - x0), (H - padY * 2) / Math.max(200, z1 - z0));
  const ox = (W - (x1 - x0) * sc) / 2 - x0 * sc;
  const oy = (H - (z1 - z0) * sc) / 2 - z0 * sc;
  type P = { s: number; x: number; z: number };
  const X = (p: P) => rx(p.x, p.z) * sc + ox + wob(p.s, 1);
  const Y = (p: P) => rz(p.x, p.z) * sc + oy + wob(p.s, 4);

  // Paper: faint grid and a compass.
  g.fillStyle = 'rgba(150,118,78,.10)';
  for (let x = 20; x < W; x += 36) for (let y = 20; y < H; y += 36) g.fillRect(x, y, 1.4, 1.4);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const stroke = (from: number, to: number, w: number, col: string, dash: number[] = []) => {
    g.beginPath();
    g.setLineDash(dash);
    let on = false;
    for (const p of pts) {
      if (p.s < from - 40 || p.s > to + 40) continue;
      if (!on) g.moveTo(X(p), Y(p)), (on = true);
      else g.lineTo(X(p), Y(p));
    }
    g.lineWidth = w;
    g.strokeStyle = col;
    g.stroke();
    g.setLineDash([]);
  };

  // The road, a ribbon per landscape: ink edge first, colour over it. Behind the car it fades.
  const lw = Math.max(7, 9 * u + 3);
  for (const st of route.stretches) {
    if (st.s1 < a || st.s0 > b) continue;
    const f = Math.max(st.s0, a);
    const t = Math.min(st.s1, b);
    stroke(f, t, lw + 3.2, 'rgba(75,58,42,.55)');
  }
  for (const st of route.stretches) {
    if (st.s1 < a || st.s0 > b) continue;
    const f = Math.max(st.s0, a);
    const t = Math.min(st.s1, b);
    const col = placeColor(st) ?? COLORS[st.biome] ?? '#cdb98a';
    stroke(f, Math.min(t, s), lw, col + 'aa');
    stroke(Math.max(f, s), t, lw, col);
  }
  // A dashed centre line: the road itself.
  stroke(a, b, 1.3, 'rgba(255,250,235,.8)', [5, 6]);

  // Bridges and river crossings.
  for (const c of route.crossings) {
    if (c.s < a || c.s > b) continue;
    const p = route.at(c.s);
    const pt = { s: c.s, x: p.x, z: p.z };
    const cx = X(pt);
    const cy = Y(pt);
    const along = route.at(c.s + 30);
    const ang = Math.atan2(rz(along.x, along.z) - rz(p.x, p.z), rx(along.x, along.z) - rx(p.x, p.z)) + Math.PI / 2;
    g.strokeStyle = '#3d8cc4';
    g.lineWidth = 2.4;
    g.beginPath();
    const r = lw * 1.6;
    for (const k of [-1, 0, 1]) {
      g.moveTo(cx + Math.cos(ang) * r + Math.cos(ang + 1.57) * k * 3, cy + Math.sin(ang) * r + Math.sin(ang + 1.57) * k * 3);
      g.lineTo(cx - Math.cos(ang) * r + Math.cos(ang + 1.57) * k * 3, cy - Math.sin(ang) * r + Math.sin(ang + 1.57) * k * 3);
    }
    g.stroke();
  }

  // Landscape names, on alternating sides of the road, with a leader tick.
  g.font = `700 ${Math.max(11, 13 * u + 3)}px ui-rounded, "Avenir Next", "Trebuchet MS", system-ui, sans-serif`;
  g.textBaseline = 'middle';
  let side = seat.dir(1);
  const placed: { x: number; y: number }[] = [];
  const nx = (q: number) => {
    const p = route.at(q);
    const p2 = route.at(q + 60);
    const dx = rx(p2.x, p2.z) - rx(p.x, p.z);
    const dz = rz(p2.x, p2.z) - rz(p.x, p.z);
    const l = Math.hypot(dx, dz) || 1;
    return { nx: -dz / l, nz: dx / l };
  };
  for (const st of route.stretches) {
    if (st.s1 < a || st.s0 > b) continue;
    const mid = (Math.max(st.s0, a) + Math.min(st.s1, b)) / 2;
    const p = route.at(mid);
    const pt = { s: mid, x: p.x, z: p.z };
    const n = nx(mid);
    const here = s >= st.s0 && s < st.s1;
    let off = (lw + 22) * side;
    let tx = X(pt) + n.nx * off;
    let ty = Y(pt) + n.nz * off;
    // Keep labels apart.
    for (let tries = 0; tries < 3 && placed.some((q) => Math.abs(q.x - tx) < 90 && Math.abs(q.y - ty) < 18); tries++) {
      off = -off * 1.25;
      tx = X(pt) + n.nx * off;
      ty = Y(pt) + n.nz * off;
    }
    tx = Math.max(52, Math.min(W - 52, tx));
    ty = Math.max(16, Math.min(H - 16, ty));
    placed.push({ x: tx, y: ty });
    side = -side;
    const label = stretchName(st);
    const w = g.measureText(label).width + 16;
    g.fillStyle = 'rgba(255,248,226,.9)';
    g.strokeStyle = 'rgba(122,92,58,.4)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect(tx - w / 2, ty - 11, w, 22, 9);
    g.fill();
    g.stroke();
    g.fillStyle = placeColor(st) ?? COLORS[st.biome] ?? INK;
    g.beginPath();
    g.arc(tx - w / 2 + 8, ty, 3.6, 0, 7);
    g.fill();
    g.fillStyle = here ? '#b8642e' : INK;
    g.textAlign = 'center';
    g.fillText(label, tx + 4, ty + 0.5);
  }

  // The start flag, and the road's end ("not yet drawn").
  const sp = pts[0];
  const ep = pts[pts.length - 1];
  g.fillStyle = INK;
  g.beginPath();
  g.arc(X(ep), Y(ep), 3, 0, 7);
  g.fill();
  g.textAlign = 'left';
  g.font = `600 ${Math.max(10, 11 * u + 2)}px ui-rounded, system-ui, sans-serif`;
  const far = X(ep) > W - 130;
  g.textAlign = far ? 'right' : 'left';
  g.fillText('road goes on…', X(ep) + (far ? -8 : 8), Y(ep) - (far ? 12 : -2));
  g.textAlign = 'left';
  if (a === 0) {
    g.fillText('start', X(sp) + 8, Y(sp));
    g.fillRect(X(sp) - 1, Y(sp) - 14, 2, 14);
    g.fillStyle = '#d9583a';
    g.fillRect(X(sp) + 1, Y(sp) - 14, 9, 6);
  }

  // The car: a pin with a halo, pointing along the road.
  const cur = route.at(s);
  const ahead = route.at(s + 25);
  const cp = { s, x: cur.x, z: cur.z };
  const cx = X(cp);
  const cy = Y(cp);
  const ang = Math.atan2(Y({ s: s + 25, x: ahead.x, z: ahead.z }) - cy, X({ s: s + 25, x: ahead.x, z: ahead.z }) - cx);
  g.fillStyle = 'rgba(217,88,58,.22)';
  g.beginPath();
  g.arc(cx, cy, lw * 1.9, 0, 7);
  g.fill();
  g.save();
  g.translate(cx, cy);
  g.rotate(ang);
  g.fillStyle = '#d9583a';
  g.strokeStyle = '#fff8e2';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(lw * 1.1, 0);
  g.lineTo(-lw * 0.7, -lw * 0.7);
  g.lineTo(-lw * 0.35, 0);
  g.lineTo(-lw * 0.7, lw * 0.7);
  g.closePath();
  g.stroke();
  g.fill();
  g.restore();
  g.fillStyle = '#d9583a';
  g.font = `800 ${Math.max(11, 12 * u + 2)}px ui-rounded, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.fillText('you are here', Math.max(50, Math.min(W - 50, cx)), Math.min(H - 14, cy + lw * 2.4));

  // A little compass, bottom right (north is up the page: the world's -z).
  const kx = W - 34;
  const ky = H - 36;
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(kx, ky, 15, 0, 7);
  g.stroke();
  const nv = { x: rx(mx, mz - 1) - rx(mx, mz), y: rz(mx, mz - 1) - rz(mx, mz) };
  const nl = Math.hypot(nv.x, nv.y) || 1;
  const dx = nv.x / nl;
  const dy = nv.y / nl;
  g.beginPath();
  g.moveTo(kx + dx * 13, ky + dy * 13);
  g.lineTo(kx - dy * 4 - dx * 2, ky + dx * 4 - dy * 2);
  g.lineTo(kx + dy * 4 - dx * 2, ky - dx * 4 - dy * 2);
  g.closePath();
  g.fill();
  g.font = '700 10px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('N', kx + dx * 22, ky + dy * 22 + 3);
}

/** The words under the map: where we are, what's next, how far. */
export function mapFacts(d: MapData): { here: string; next: string; far: string } {
  const st = d.route.stretchAt(d.s);
  const nxt = d.route.stretches[st.i + 1];
  const here = `${stretchName(st)}${st.region ? ` · ${st.region}` : ''}`;
  const next = nxt ? `${stretchName(nxt)} in ${km(Math.max(0, nxt.s0 - d.s))}` : 'the road goes on';
  return { here, next, far: `${km(d.tripM)} driven` };
}
