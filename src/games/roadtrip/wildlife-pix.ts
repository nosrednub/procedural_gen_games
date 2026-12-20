// The birds, drawn by hand a pixel at a time: at the size they show on screen
// (eight to twenty pixels) painted shapes turn to mush, so these are pixel-art
// templates, a letter a pixel, with a palette for each species. Every bird is
// side on facing right: perched (on a wire or the ground) or in a wingbeat (up,
// half up, down, level, and wings closed or set for a glide). The finishing pass
// in wildlife-paint.ts lights their top edges and darkens the undersides.
//
// Letters: b back, l belly, w wing, p wing tips (primaries), t tail, h head,
// e eye, k bill, c cheek / throat / breast, n neck, r rump, d dark bar, f legs.

export type Pix = string[];
export type Palette = Record<string, string>;

// ---- Small birds: sparrow, swallow, starling, dove ---------------------------------------

/** Perched on a wire, feet on the bottom row: sit, fluffed, looking round, preening. */
export const SMALL_PERCH: Pix[] = [
  ['.....hh..', '....hhhek', '....hcch.', '...bbbll.', '..bwwbll.', '..wwwlll.', '.twwwll..', 'tt..f....', 't...f....'],
  ['.........', '....hhh..', '...hhhhek', '..bhccll.', '.bbwblll.', '.bwwwlll.', '.wwwwlll.', 'tt.wlll..', 't...f....'],
  ['.....hh..', '....kehh.', '.....hch.', '...bbbll.', '..bwwbll.', '..wwwlll.', '.twwwll..', 'tt..f....', 't...f....'],
  ['.........', '.........', '...bhh...', '..bkhhll.', '..bwwlll.', '..wwwlll.', '.twwwll..', 'tt..f....', 't...f....'],
];
/** In flight (body on rows 3-4): wings up, half up, down, level; closed (bounding). */
export const SMALL_FLY: Pix[] = [
  ['..pw.......', '...ww......', '....www....', 'ttbbbwwbhek', '.tbllllbhh.', '...........', '...........', '...........'],
  ['...........', '..pwww.....', '...wwww....', 'ttbbbwwbhek', '.tbllllbhh.', '...........', '...........', '...........'],
  ['...........', '...........', '...........', 'ttbbbbbbhek', '.tblwwwlhh.', '...www.....', '..ww.......', '.pw........'],
  ['...........', '...........', '...........', 'ttbbbbbbhek', '.tbllllbhh.', '..pwwww....', '...........', '...........'],
  ['...........', '...........', '...........', 'ttbbwwbbhek', '.tbllllbhh.', '...........', '...........', '...........'],
];
/** A swallow's long forked tail streamers. */
export const SWALLOW_FLY: Pix[] = SMALL_FLY.map((f) => f.map((r, y) => (y === 3 ? 't.' + r.slice(2) : y === 4 ? '.t' + r.slice(2) : y === 5 && r[0] === '.' ? 't' + r.slice(1) : r)));

export const SPARROW: Palette = { h: '#7a5c42', c: '#d8cdb8', b: '#8a6440', w: '#6a4a2e', p: '#4a3424', l: '#cbbba0', t: '#5a4430', k: '#3a2e26', e: '#141010', f: '#6a5246' };
export const SWALLOW: Palette = { h: '#22305a', c: '#b04a2c', b: '#22305a', w: '#1a2442', p: '#111830', l: '#ece2d0', t: '#18213e', k: '#111111', e: '#000000', f: '#333333' };
export const STARLING: Palette = { h: '#2c2a36', c: '#3e3a48', b: '#2e2c36', w: '#26242e', p: '#1a1820', l: '#433e4c', t: '#22202a', k: '#e0b840', e: '#000000', f: '#b0705a' };
export const DOVE: Palette = { h: '#a29aa2', c: '#c8b0b0', b: '#b0a6a4', w: '#9a908e', p: '#5a5456', l: '#d2bcb4', t: '#7a7270', k: '#3a3434', e: '#111111', f: '#c07070' };

// ---- Crow --------------------------------------------------------------------------------

/** On the ground: stand, peck, walk, walk. */
export const CROW_GROUND: Pix[] = [
  ['...............', '..........hhh..', '.........hhhekk', '.....bbbbbhhh..', '..tbbbwwwbbbb..', 'tttbwwwwwwbbb..', '.t..wwwwwbbb...', '......f..f.....', '......f..f.....', '.....ff.ff.....'],
  ['...............', '...............', '...............', '.....bbbbbb....', '..tbbbwwwbbbbh.', 'tttbwwwwwwbbhhe', '.t..wwwwwbbbhhk', '......f..f...kk', '......f..f....k', '.....ff.ff.....'],
  ['...............', '..........hhh..', '.........hhhekk', '.....bbbbbhhh..', '..tbbbwwwbbbb..', 'tttbwwwwwwbbb..', '.t..wwwwwbbb...', '.......f.f.....', '......f...f....', '.....ff...ff...'],
  ['...............', '..........hhh..', '.........hhhekk', '.....bbbbbhhh..', '..tbbbwwwbbbb..', 'tttbwwwwwwbbb..', '.t..wwwwwbbb...', '.......ff......', '.......ff......', '......ff.f.....'],
];
/** Flight (body on rows 4-5): up, half, down, level, glide. */
export const CROW_FLY: Pix[] = [
  ['....pp...........', '.....ww..........', '......www........', '.......www.......', 'tttbbbbbwwbbbhe..', '.ttbbbbbbbbbbhhkk', '.................', '.................', '.................'],
  ['.................', '....pwww.........', '.....wwwww.......', '......wwwww......', 'tttbbbbbwwbbbhe..', '.ttbbbbbbbbbbhhkk', '.................', '.................', '.................'],
  ['.................', '.................', '.................', '.................', 'tttbbbbbbbbbbhe..', '.ttbbbbwwwbbbhhkk', '......wwww.......', '.....www.........', '....pw...........'],
  ['.................', '.................', '.................', '.................', 'tttbbbbbbbbbbhe..', '.ttbbbbbbbbbbhhkk', '....pwwwwww......', '.................', '.................'],
  ['.................', '.................', '.................', '.....pwwwwww.....', 'tttbbbbbbbbbbhe..', '.ttbbbbbbbbbbhhkk', '.................', '.................', '.................'],
];
export const CROW: Palette = { h: '#2a2a32', e: '#6a6a78', k: '#18181c', b: '#24242c', w: '#1e1e26', p: '#141418', t: '#1c1c22', f: '#1a1a1e', l: '#24242c' };

// ---- Goose, gull, hawk, owl -------------------------------------------------------------------

export const GOOSE_FLY: Pix[] = [
  ['.......pw...........', '........ww..........', '.........www........', '..........www.......', '..trbbbbbbbwwbnnnhh.', '.ttrlllllllbbb...hck', '....................', '....................', '....................'],
  ['....................', '....................', '......pwww..........', '.......wwwwww.......', '..trbbbbbbbwwbnnnhh.', '.ttrlllllllbbb...hck', '....................', '....................', '....................'],
  ['....................', '....................', '....................', '....................', '..trbbbbbbbbbbnnnhh.', '.ttrllllwwwlbbb..hck', '........www.........', '.......www..........', '......pw............'],
  ['....................', '....................', '....................', '....................', '..trbbbbbbbbbbnnnhh.', '.ttrlllllllbbb...hck', '.....pwwwwwww.......', '....................', '....................'],
  ['....................', '....................', '......pwww..........', '.......wwwwww.......', '..trbbbbbbbwwbnnnhh.', '.ttrlllllllbbb...hck', '....................', '....................', '....................'],
];
export const GOOSE: Palette = { t: '#2a2624', r: '#f0ece4', b: '#6e604e', l: '#c4b8a6', w: '#5e5244', p: '#2e2824', n: '#1a1818', h: '#1a1818', c: '#f0ece4', k: '#1a1818' };

export const GULL_FLY: Pix[] = [
  ['....p............', '....pw...........', '.....ww..........', '......www........', '..tbbbbbwwbbhe...', '..ttllllllllhhk..', '.................', '.................', '.................'],
  ['.................', '.................', '...pwww..........', '.....wwwww.......', '..tbbbbbwwbbhe...', '..ttllllllllhhk..', '.................', '.................', '.................'],
  ['.................', '.................', '.................', '.................', '..tbbbbbbbbbhe...', '..ttlllwwwllhhk..', '......ww.........', '.....pw..........', '....p............'],
  ['.................', '.................', '.................', '.................', '..tbbbbbbbbbhe...', '..ttllllllllhhk..', '...ppwwwww.......', '.................', '.................'],
  ['.................', '.................', '...pwww..........', '.....wwwww.......', '..tbbbbbwwbbhe...', '..ttllllllllhhk..', '.................', '.................', '.................'],
];
export const GULL: Palette = { t: '#e4e6ea', b: '#eef0f2', l: '#ffffff', w: '#a6aebb', p: '#1e1e22', h: '#f6f6f8', e: '#222222', k: '#e8c040' };

/** A hawk circling, from below: wings spread, the tail fanned (head up the picture). */
export const HAWK_PLAN: Pix[] = [
  ['........h........', '.......hhh.......', '.pwwwwwlllwwwwwp.', 'pppwwwwlllwwwwppp', 'p..dwwwlllwwwd..p', '......dllld......', '.......rrr.......', '......rrrrr......', '......rrrrr......'],
  ['p.......h.......p', 'pp.....hhh.....pp', '.pwwwwwlllwwwwwp.', '..pwwwwlllwwwwp..', '...dwwwlllwwwd...', '......dllld......', '.......rrr.......', '......rrrrr......', '......rrrrr......'],
];
export const HAWK_FLY: Pix[] = GULL_FLY;
/** A hawk sitting up on a fence post, feet on the bottom row: sitting, and looking round (head turned). */
export const HAWK_PERCH: Pix[] = [
  ['....hhh...', '...hhhhh..', '...hhhhek.', '...hhhhhdd', '..bbhlll..', '..wbllll..', '.wwbllll..', '.wwbbllll.', '.wwbbllll.', '.wwbbbll..', '..wwbbl...', '..ttwb....', '..ttt.....', '..tt.kk...'],
  ['...hhh....', '..hhhhh...', '.ddkehhh..', '..dhhhhh..', '..bbhlll..', '..wbllll..', '.wwbllll..', '.wwbbllll.', '.wwbbllll.', '.wwbbbll..', '..wwbbl...', '..ttwb....', '..ttt.....', '..tt.kk...'],
];
export const HAWK: Palette = { t: '#a8582e', r: '#b0602e', b: '#6a4a32', l: '#e2d2b6', w: '#5c402c', p: '#2a2018', h: '#6a4a32', e: '#111111', k: '#d8b040', d: '#4a3426' };

export const OWL_FLY: Pix[] = [
  ['...pww.........', '....www........', '.....www.......', '......www.hhh..', '.tbbbbbwwbhcce.', '.tllllllllbhcc.', '...............', '...............', '...............'],
  ['...............', '..pwwww........', '....wwwww......', '......wwwwhhh..', '.tbbbbbwwbhcce.', '.tllllllllbhcc.', '...............', '...............', '...............'],
  ['...............', '...............', '...............', '..........hhh..', '.tbbbbbbbbhcce.', '.tlllwwwllbhcc.', '.....www.......', '....www........', '...pww.........'],
  ['...............', '...............', '...............', '..........hhh..', '.tbbbbbbbbhcce.', '.tllllllllbhcc.', '..pwwwwwww.....', '...............', '...............'],
  ['...............', '...............', '...pwwwww......', '.....wwwwwhhh..', '.tbbbbbwwbhcce.', '.tllllllllbhcc.', '...............', '...............', '...............'],
];
export const OWL: Palette = { b: '#c8a878', l: '#f0e8dc', w: '#bc9a6c', p: '#8a6a48', t: '#a88a60', h: '#d0b088', c: '#f8f4ec', e: '#1a1410' };

// ---- Ducks ------------------------------------------------------------------------------------

/** On the water (bottom row at the waterline): swim, bob, dabble (tail up). */
export const DUCK_SWIM: Pix[] = [
  ['........hh..', '.......hhhek', '........n...', 'tt.bbbbbcc..', '.tbwwwwwbcc.', '..llllllll..'],
  ['............', '........hh..', '.......hhhek', 'tt.bbbbbcn..', '.tbwwwwwbcc.', '..llllllll..'],
  ['..t.........', '..tt........', '...tbb......', '...bwwbb....', '....wwwbbc..', '.....lllll..'],
];
export const DUCK_FLY: Pix[] = [
  ['...pw.........', '....ww........', '.....www......', 'ttbbbbwwbnhhe.', '.tblllllbnhhkk', '..............', '..............', '..............'],
  ['..............', '...pwww.......', '....wwwww.....', 'ttbbbbwwbnhhe.', '.tblllllbnhhkk', '..............', '..............', '..............'],
  ['..............', '..............', '..............', 'ttbbbbbbbnhhe.', '.tbllwwwlbnhhkk'.slice(0, 14), '.....www......', '....ww........', '...pw.........'],
  ['..............', '..............', '..............', 'ttbbbbbbbnhhe.', '.tblllllbnhhkk', '...pwwwwww....', '..............', '..............'],
  ['..............', '..............', '..............', 'ttbbbwwwbnhhe.', '.tblllllbnhhkk', '..............', '..............', '..............'],
];
export const MALLARD: Palette = { h: '#24603a', e: '#111111', k: '#e0c040', n: '#f4f4f0', b: '#8e8c86', c: '#7a4a32', w: '#6a6862', p: '#3a3a3a', l: '#c8c6c0', t: '#1a1a1e' };
export const HEN: Palette = { h: '#8a6c4c', e: '#111111', k: '#c87a30', n: '#8a6c4c', b: '#8a6a48', c: '#9a7a58', w: '#6a5038', p: '#3e3024', l: '#b89a74', t: '#5a4430' };

// ---- Heron and egret --------------------------------------------------------------------------

/** Standing, feet on the bottom row: stand, hunched, walk, walk. */
const HERON_TOP = ['.....hkkk.', '....hh....', '....n.....', '.....n....', '.....n....', '....n.....', '...bbn....', '..bbwbb...', '.bbwwwb...', 'tbwwwb....', '..bbb.....'];
const HUNCH_TOP = ['..........', '..........', '..........', '..........', '..........', '....hkkk..', '...hhn....', '..bbbn....', '.bbwwbb...', 'tbwwwwb...', '..bbbb....'];
export const HERON_STAND: Pix[] = [
  [...HERON_TOP, '...f......', '...f......', '...ff.....', '...f.f....', '..f..f....'],
  [...HUNCH_TOP, '...f......', '...f......', '...ff.....', '...f.f....', '..f..f....'],
  [...HERON_TOP, '...f......', '...ff.....', '..f..f....', '..f...f...', '.f....f...'],
  [...HERON_TOP, '...f......', '...f......', '...f......', '...ff.....', '...f.f....'],
];
export const HERON_FLY: Pix[] = [
  ['......pww...........', '.......www..........', '........www.........', '.........www........', 'f.ttbbbbbbwwbbnhh...', '.fff.lllllllbbnhhkkk', '....................', '....................', '....................'],
  ['....................', '....................', '.....pwwww..........', '.......wwwwwww......', 'f.ttbbbbbbwwbbnhh...', '.fff.lllllllbbnhhkkk', '....................', '....................', '....................'],
  ['....................', '....................', '....................', '....................', 'f.ttbbbbbbbbbbnhh...', '.fff.lllllwwwbnhhkkk', '.........www........', '........www.........', '.......pww..........'],
  ['....................', '....................', '....................', '....................', 'f.ttbbbbbbbbbbnhh...', '.fff.lllllllbbnhhkkk', '......pwwwwwww......', '....................', '....................'],
  ['....................', '....................', '....................', '......pwwwwwww......', 'f.ttbbbbbbbbbbnhh...', '.fff.lllllllbbnhhkkk', '....................', '....................', '....................'],
];
export const HERON: Palette = { h: '#ececf0', k: '#d8b850', n: '#d4d8dc', b: '#8a929c', w: '#727a84', l: '#c8ccd2', t: '#5a6068', f: '#8a7a5a', p: '#2e3238', e: '#111111' };
export const EGRET: Palette = { h: '#f8f8f4', k: '#e8c030', n: '#f6f4f0', b: '#f0eee8', w: '#e4e2dc', l: '#fafaf8', t: '#dedcd6', f: '#2a2a2a', p: '#d4d2cc', e: '#222222' };

/** Plot a template into a context at (x, y); returns nothing. */
export function plot(c: CanvasRenderingContext2D, pix: Pix, pal: Palette, x: number, y: number): void {
  pix.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const col = pal[row[i]];
      if (!col) continue;
      c.fillStyle = col;
      c.fillRect(x + i, y + j, 1, 1);
    }
  });
}

export const size = (pix: Pix): [number, number] => [Math.max(...pix.map((r) => r.length)), pix.length];
