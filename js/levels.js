'use strict';

/* =========================================================
   MARIO-2 — Levels
   Tile-based levels built with a small builder API.
   World is always 18 rows tall = 1080px @ 60px tiles (FHD).
   ========================================================= */

const TILE = 60;
const ROWS = 18;
const VIEW_W = 1920;
const VIEW_H = 1080;

/* Tile characters:
   ' '  air          'X'  solid ground     'B'  brick (breakable when big)
   '?'  item block (coin)   'M' item block (mushroom)   'U' used block
   'p'/'q' pipe left/right body (lip drawn on top segment)
   '='  one-way platform    '^' spikes (hazard)   'L' lava (hazard)
   's'  spring (solid, bounces)                                      */

const SOLID = new Set(['X', 'B', '?', 'M', 'U', 'p', 'q', 's']);
const HAZARD = new Set(['^', 'L']);

const THEMES = {
  day: {
    skyTop: '#5db8ff', skyBot: '#c9ecff',
    ground: '#b05f2c', groundDark: '#8a4520', groundTop: '#46bd4d', groundTopDark: '#2f9137', groundDot: '#93502a',
    brick: '#b96032', brickDark: '#8c401e', block: '#d69a38', blockDark: '#a06a1a', blockGlint: '#ffe9a0',
    pipe: '#3fae4a', pipeDark: '#237a2d', pipeLight: '#7ede7e',
    plank: '#c98a3e', plankDark: '#97602a', spike: '#9aa7bd', spring: '#4fc3f7',
    pole: '#c9d3df', hill: '#3fae4a', hillDark: '#2f9137', cloud: '#ffffff', building: null
  },
  night: {
    skyTop: '#101838', skyBot: '#32407e',
    ground: '#31344a', groundDark: '#242741', groundTop: '#2ee6a8', groundTopDark: '#12a974', groundDot: '#3d4b6e',
    brick: '#4a4668', brickDark: '#37335566', block: '#d69a38', blockDark: '#a06a1a', blockGlint: '#ffe9a0',
    pipe: '#2ee6a8', pipeDark: '#17936a', pipeLight: '#8fffe2',
    plank: '#7d6bff', plankDark: '#4d3fd6', spike: '#8fa0c2', spring: '#7ef9ff',
    pole: '#bcc8e0', hill: null, hillDark: null, cloud: 'rgba(255,255,255,0.14)', building: '#151d3d'
  },
  under: {
    skyTop: '#0d1024', skyBot: '#1a2140',
    ground: '#4b5670', groundDark: '#3a4458', groundTop: '#5fc9d8', groundTopDark: '#3c9aa8', groundDot: '#333c52',
    brick: '#3d4660', brickDark: '#2b334a66', block: '#d69a38', blockDark: '#a06a1a', blockGlint: '#ffe9a0',
    pipe: '#4bb0d8', pipeDark: '#2c7aa0', pipeLight: '#9fe0f5',
    plank: '#8a7bd0', plankDark: '#5f4fb0', spike: '#aab6d0', spring: '#7ef9ff',
    pole: '#c9d3df', hill: null, hillDark: null, cloud: null, building: null,
    stalactite: '#37415c', crystal: '#6be3e6'
  },
  castle: {
    skyTop: '#2a0d12', skyBot: '#571d1d',
    ground: '#5c5464', groundDark: '#463f4e', groundTop: '#7d7488', groundTopDark: '#5d5468', groundDot: '#504854',
    brick: '#5f5360', brickDark: '#463c48', block: '#c98a38', blockDark: '#96601a', blockGlint: '#ffe0a0',
    pipe: '#8a8394', pipeDark: '#5e586a', pipeLight: '#b5aec0',
    plank: '#6b6472', plankDark: '#4c4552', spike: '#c0c6d8', spring: '#ffb35c',
    pole: '#e0e4ec', hill: null, hillDark: null, cloud: null, building: null,
    pillar: '#332c36', ember: '#ff9d3c'
  }
};

/* deterministic RNG for decor scatter */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* =========================================================
   Level builder
   ========================================================= */
function buildLevel(def) {
  const w = def.w;
  const tiles = [];
  for (let r = 0; r < ROWS; r++) tiles.push(new Array(w).fill(' '));
  const meta = {};      // "x,y" -> 'mushroom' | 'coin' | 'oneup'
  const spawns = [];    // enemies / movers / flag (lazy-spawned)
  const coins = [];     // static coin positions
  const decor = [];     // background decorations
  let startX = 2 * TILE;
  let flagX = (w - 8) * TILE;

  const set = (x, y, t, content) => {
    if (x < 0 || x >= w || y < 0 || y >= ROWS) return;
    tiles[y][x] = t;
    if (content) meta[x + ',' + y] = content;
  };
  const fill = (x0, y0, x1, y1, t) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, t);
  };
  const api = {
    set, fill,
    ground(x0, x1) { fill(x0, 16, x1, 17, 'X'); },
    box(x0, y0, x1, y1, t) { fill(x0, y0, x1, y1, t); },
    clear(x0, y0, x1, y1) { fill(x0, y0, x1, y1, ' '); },
    gap(x0, x1) { fill(x0, 15, x1, 17, ' '); },   /* bottomless pit */
    row(x0, x1, y, t) { for (let x = x0; x <= x1; x++) set(x, y, t); },
    platform(x0, x1, y) { for (let x = x0; x <= x1; x++) set(x, y, '='); },
    spikes(x0, x1, y) { for (let x = x0; x <= x1; x++) set(x, y || 15, '^'); },
    lava(x0, x1) { fill(x0, 16, x1, 17, 'L'); },
    ceiling() { fill(0, 0, w - 1, 1, 'X'); },
    stairs(x0, n, dir) {
      // ascending steps starting at x0, n columns tall each +1; dir=1 up to the right
      for (let i = 0; i < n; i++) {
        const h = i + 1;
        for (let k = 0; k < h; k++) set(x0 + i, 15 - k, 'X');
      }
      if (dir === -1) {
        for (let i = 0; i < n; i++) {
          const h = n - i;
          for (let k = 0; k < h; k++) set(x0 + n + i, 15 - k, 'X');
        }
      }
    },
    pipe(x, h) {
      for (let i = 0; i < h; i++) {
        const y = 15 - i;
        set(x, y, 'p');
        set(x + 1, y, 'q');
      }
    },
    block(x, y, t, content) { set(x, y, t, content); },
    hidden(x, y, content) { set(x, y, 'B', content || 'oneup'); },
    spring(x) { set(x, 15, 's'); },
    coin(x, y) { coins.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE }); },
    coinRow(x, y, n, dx) {
      const d = dx || 1;
      for (let i = 0; i < n; i++) this.coin(x + i * d, y);
    },
    coinArc(x, y, n) {
      const arr = [0, 1, 2, 1];
      for (let i = 0; i < n; i++) this.coin(x + i, y + arr[i % 4]);
    },
    q(x, y, content) { set(x, y, content === 'mushroom' ? 'M' : '?', content); },
    enemy(type, x, y) {
      spawns.push({ type, x: (x + 0.5) * TILE, y: (y === undefined ? 15 : y + 1) * TILE });
    },
    mover(x0, y0, len, dir, speed) {
      spawns.push({
        type: 'mover', dir: dir || 'h', speed: speed || 95,
        x0: x0 * TILE, y0: y0 * TILE,
        x1: dir === 'v' ? x0 * TILE : (x0 + len) * TILE,
        y1: dir === 'v' ? (y0 + len) * TILE : y0 * TILE,
        w: 3.2 * TILE
      });
    },
    start(x) { startX = (x + 0.5) * TILE; },
    flag(x) {
      flagX = (x + 0.5) * TILE;
      spawns.push({ type: 'flag', x: flagX });
    },
    decor(type, x, y, s) { decor.push({ type, x: x * TILE, y: (y === undefined ? 16 : y) * TILE, s: s || 1 }); }
  };

  def.make(api);

  /* decorative scatter per theme */
  const rng = mulberry32(def.seed || 12345);
  const theme = def.theme;
  if (theme === 'day') {
    for (let x = 2; x < w - 10; x += 3.2 + rng() * 4) {
      const r = rng();
      if (r < 0.34) decor.push({ type: 'hill', x: (x + rng()) * TILE, y: 16 * TILE, s: 0.8 + rng() * 1.1 });
      else if (r < 0.62) decor.push({ type: 'cloud', x: (x + rng()) * TILE, y: (1 + rng() * 4) * TILE, s: 0.8 + rng() * 1.0 });
      else if (r < 0.78) decor.push({ type: 'bush', x: (x + rng()) * TILE, y: 16 * TILE, s: 0.8 + rng() * 0.7 });
    }
    decor.push({ type: 'castleEntrance', x: (w - 4) * TILE, y: 16 * TILE, s: 1 });
  } else if (theme === 'night') {
    for (let x = 3; x < w - 8; x += 4 + rng() * 5) {
      decor.push({ type: 'building', x: x * TILE, y: 16 * TILE, s: 2 + rng() * 3.2, r: rng() });
    }
    for (let i = 0; i < w / 2; i++) {
      decor.push({ type: 'star', x: rng() * w * TILE, y: rng() * 9 * TILE, s: 0.5 + rng() });
    }
    decor.push({ type: 'moon', x: 7 * TILE, y: 2.2 * TILE, s: 1 });
  } else if (theme === 'under') {
    for (let i = 0; i < w / 3; i++) {
      const x = Math.floor(rng() * w);
      const len = 1 + Math.floor(rng() * 3);
      decor.push({ type: 'stalactite', x: (x + 0.5) * TILE, y: 2 * TILE, s: len });
    }
    for (let i = 0; i < w / 5; i++) {
      decor.push({ type: 'crystal', x: Math.floor(rng() * w) * TILE, y: 16 * TILE, s: 0.7 + rng() * 0.9 });
    }
  } else if (theme === 'castle') {
    for (let x = 6; x < w - 10; x += 9 + rng() * 6) {
      decor.push({ type: 'pillar', x: x * TILE, y: 16 * TILE, s: 1 });
    }
    for (let i = 0; i < w / 4; i++) {
      decor.push({ type: 'brazier', x: Math.floor(rng() * w) * TILE, y: 16 * TILE, s: 1 });
    }
  }

  spawns.sort((a, b) => a.x - b.x);
  decor.sort((a, b) => a.x - b.x);

  return {
    name: def.name, world: def.world, theme: def.theme, song: def.song,
    time: def.time || 300, width: w, tiles, meta, spawns, coins, decor,
    startX, flagX, rngSeed: def.seed || 12345
  };
}

/* =========================================================
   The four worlds
   ========================================================= */
const LEVEL_DEFS = [

  /* ------------------------------------------------ 1-1 */
  {
    world: '1-1', name: 'Sunny Hills', theme: 'day', song: 'overworld',
    w: 200, seed: 20241111, time: 320,
    make(api) {
      api.start(2);
      api.ground(0, 199);

      /* warm-up playground */
      api.q(9, 12, 'coin');
      api.coinArc(13, 11, 4);
      api.q(14, 12, 'coin');
      api.block(15, 12, 'M', 'mushroom');       /* floating mushroom block */
      api.q(15, 8, 'coin');
      api.block(16, 12, '?');
      api.enemy('goomba', 21);
      api.enemy('goomba', 23);

      /* pipes of growing height */
      api.pipe(30, 2);
      api.pipe(35, 3);
      api.enemy('goomba', 33);
      api.enemy('goomba', 39);

      /* first pit */
      api.gap(44, 46);
      api.coinArc(43, 10, 5);

      api.ground(47, 199);
      api.row(50, 52, 12, 'B');
      api.q(53, 12, 'coin');
      api.row(54, 56, 12, 'B');
      api.enemy('koopa', 58);

      /* hill with wall */
      api.stairs(64, 3, 1);
      api.clear(67, 13, 68, 17);
      api.gap(67, 69);
      api.stairs(70, 3, -1);
      api.coinRow(65, 8, 4);

      api.row(76, 79, 12, 'B');
      api.block(77, 12, 'M', 'oneup');
      api.enemy('goomba', 82);
      api.enemy('goomba', 84);

      api.pipe(88, 2);
      api.pipe(93, 3);
      api.pipe(108, 3);
      api.enemy('koopa', 96);
      api.enemy('goomba', 100);
      api.enemy('goomba', 102);

      /* spring up to a high coin shelf */
      api.spring(114);
      api.platform(117, 123, 9);
      api.coinRow(117, 8, 7);
      api.enemy('goomba', 120);
      api.enemy('goomba', 119);

      /* brick fortress */
      api.fill(128, 9, 135, 9, 'B');
      api.q(130, 5, 'coin');
      api.q(133, 5, 'coin');
      api.row(128, 135, 13, 'B');
      api.hidden(132, 9, 'oneup');
      api.enemy('koopa', 130);
      api.enemy('bat', 138, 9);

      api.hidden(141, 15, 'oneup');
      api.gap(146, 149);
      api.coinArc(145, 10, 6);
      api.enemy('koopa', 152);

      api.pipe(156, 2);
      api.enemy('goomba', 160);
      api.enemy('goomba', 162);
      api.enemy('goomba', 164);

      /* final staircase */
      api.stairs(170, 4, 1);
      api.coinArc(175, 9, 4);
      api.enemy('goomba', 180);
      api.flag(186);
    }
  },

  /* ------------------------------------------------ 1-2 */
  {
    world: '1-2', name: 'Neon City Nights', theme: 'night', song: 'overworld',
    w: 210, seed: 777001, time: 320,
    make(api) {
      api.start(2);
      api.ground(0, 209);

      api.q(8, 12, 'coin');
      api.block(9, 12, 'M', 'mushroom');
      api.q(10, 12, 'coin');
      api.enemy('goomba', 14);
      api.enemy('koopa', 18);

      /* platform city blocks */
      api.platform(23, 27, 11);
      api.coinRow(23, 10, 5);
      api.enemy('goomba', 25);
      api.enemy('bat', 30, 8);
      api.gap(31, 34);
      api.coinArc(30, 11, 6);
      api.ground(35, 209);

      api.pipe(38, 2);
      api.platform(42, 46, 12);
      api.q(44, 12, 'coin');
      api.enemy('koopa', 45);
      api.gap(48, 51);
      api.mover(48.5, 12, 3, 'h', 90);
      api.coinArc(47, 9, 5);

      api.row(56, 58, 13, 'B');
      api.block(57, 9, 'M', 'mushroom');
      api.enemy('goomba', 60);
      api.enemy('goomba', 62);
      api.platform(64, 68, 10);
      api.coinRow(64, 9, 5);
      api.enemy('bat', 66, 6);
      api.hidden(66, 15, 'oneup');

      /* high route over a long pit */
      api.gap(72, 80);
      api.platform(73, 75, 11);
      api.platform(77, 79, 9);
      api.coinRow(73, 8, 3, 2);
      api.coin(78, 8); api.coin(79, 8);
      api.mover(76, 12.5, 2, 'v', 80);
      api.ground(81, 209);

      api.enemy('koopa', 84);
      api.enemy('goomba', 87);
      api.pipe(90, 3);
      api.pipe(96, 2);

      /* rooftop gauntlet */
      api.platform(100, 104, 8);
      api.platform(107, 110, 6);
      api.coinRow(107, 5, 4);
      api.enemy('bat', 102, 5);
      api.enemy('bat', 109, 3);
      api.spring(113);
      api.platform(116, 122, 8);
      api.coinRow(116, 7, 7);
      api.enemy('goomba', 120);
      api.row(112, 113, 13, 'B');
      api.block(112, 13, 'M', 'mushroom');

      api.enemy('koopa', 126);
      api.gap(129, 133);
      api.mover(129.5, 12, 3.5, 'h', 120);
      api.coinArc(128, 9, 7);
      api.ground(134, 209);

      api.enemy('goomba', 137);
      api.enemy('goomba', 139);
      api.row(142, 146, 12, 'B');
      api.q(144, 12, 'coin');
      api.enemy('bat', 148, 8);
      api.pipe(152, 2);
      api.enemy('goomba', 156);
      api.platform(158, 162, 11);
      api.coinRow(158, 10, 5);
      api.hidden(160, 15, 'oneup');
      api.enemy('goomba', 166);
      api.enemy('koopa', 170);
      api.pipe(174, 3);
      api.enemy('goomba', 178);
      api.enemy('goomba', 180);
      api.enemy('goomba', 182);
      api.stairs(186, 4, 1);
      api.coinArc(191, 9, 4);
      api.flag(196);
    }
  },

  /* ------------------------------------------------ 1-3 */
  {
    world: '1-3', name: 'Crystal Caverns', theme: 'under', song: 'underground',
    w: 200, seed: 5150, time: 320,
    make(api) {
      api.start(3);
      api.ceiling();
      api.ground(0, 199);

      /* opening hall */
      api.row(8, 10, 13, 'B');
      api.q(9, 9, 'coin');
      api.block(13, 13, 'M', 'mushroom');
      api.enemy('bat', 16, 9);
      api.coinRow(15, 13, 4);

      /* stalagmite maze with spikes */
      api.box(21, 13, 21, 15, 'X');
      api.box(26, 13, 26, 15, 'X');
      api.spikes(29, 30, 15);
      api.box(33, 13, 33, 15, 'X');
      api.enemy('goomba', 23);
      api.enemy('goomba', 38);
      api.coinArc(28, 10, 5);

      /* pit + moving platform */
      api.gap(43, 48);
      api.mover(43.5, 12, 3, 'h', 85);
      api.coinArc(42, 9, 6);
      api.ground(49, 199);

      api.enemy('koopa', 52);
      api.box(56, 10, 59, 10, 'B');
      api.enemy('bat', 58, 7);
      api.coinRow(56, 9, 4);

      /* vertical shaft */
      api.box(64, 6, 70, 6, 'B');
      api.mover(66.5, 7, 7, 'v', 70);
      api.coinRow(66, 5, 3);
      api.enemy('goomba', 74);
      api.enemy('goomba', 76);

      /* spike corridor with bridge */
      api.spikes(80, 88, 15);
      api.platform(80, 88, 12);
      api.enemy('bat', 84, 9);
      api.coinRow(81, 11, 7);
      api.box(90, 12, 92, 15, 'X');
      api.box(96, 10, 98, 15, 'X');
      api.coinRow(86, 5, 3);

      api.enemy('koopa', 102);
      api.gap(106, 110);
      api.mover(106.5, 11, 2.5, 'h', 110);
      api.coinArc(105, 8, 6);
      api.ground(111, 199);

      api.spring(114);
      api.platform(117, 123, 8);
      api.coinRow(117, 7, 7);
      api.enemy('goomba', 120);
      api.row(115, 116, 13, 'B');
      api.block(115, 13, 'M', 'mushroom');

      api.box(128, 9, 131, 9, 'B');
      api.enemy('bat', 130, 6);
      api.enemy('koopa', 135);
      api.spikes(139, 141, 15);
      api.platform(139, 141, 13);
      api.coinRow(139, 12, 3);
      api.enemy('goomba', 146);
      api.enemy('goomba', 148);
      api.mover(152, 12, 5, 'h', 130);
      api.gap(152, 157);
      api.ground(158, 199);
      api.coinArc(151, 9, 6);
      api.enemy('bat', 160, 8);
      api.enemy('koopa', 164);
      api.q(168, 12, 'coin');
      api.enemy('goomba', 170);
      api.enemy('goomba', 172);
      api.stairs(176, 4, 1);
      api.coinArc(181, 9, 4);
      api.flag(186);
    }
  },

  /* ------------------------------------------------ 1-4 */
  {
    world: '1-4', name: 'Castle Inferno', theme: 'castle', song: 'castle',
    w: 210, seed: 666666, time: 340,
    make(api) {
      api.start(3);
      api.ground(0, 209);

      /* courtyard */
      api.q(9, 12, 'coin');
      api.block(10, 12, 'M', 'mushroom');
      api.enemy('goomba', 13);
      api.enemy('goomba', 15);
      api.platform(18, 22, 11);
      api.coinRow(18, 10, 5);
      api.enemy('bat', 20, 8);

      /* first lava pit */
      api.lava(26, 30);
      api.mover(26, 13, 3.5, 'h', 100);
      api.coinArc(25, 9, 6);
      api.enemy('koopa', 33);
      api.enemy('goomba', 36);
      api.enemy('goomba', 38);

      /* brick fort no. 1 */
      api.fill(42, 9, 48, 9, 'B');
      api.q(45, 5, 'coin');
      api.fill(42, 13, 48, 13, 'B');
      api.enemy('bat', 45, 7);
      api.hidden(45, 9, 'oneup');
      api.enemy('koopa', 51);

      /* spring over lava */
      api.lava(55, 61);
      api.spring(54);
      api.platform(57, 60, 10);
      api.coinRow(57, 9, 4);
      api.enemy('bat', 58, 6);

      api.lava(66, 71);
      api.mover(66.5, 12, 4, 'h', 125);
      api.coinArc(65, 8, 6);

      /* stone maze */
      api.box(76, 10, 78, 15, 'X');
      api.box(82, 7, 84, 15, 'X');
      api.enemy('goomba', 80);
      api.enemy('bat', 80, 5);
      api.enemy('koopa', 88);
      api.coinRow(80, 9, 3);

      /* gauntlet of lava */
      api.lava(92, 97);
      api.mover(92.5, 13, 3.8, 'h', 105);
      api.lava(100, 105);
      api.mover(100, 10.5, 3, 'h', 115);
      api.coinArc(99, 7, 5);
      api.enemy('bat', 103, 5);

      api.enemy('koopa', 110);
      api.enemy('goomba', 112);
      api.row(114, 118, 12, 'B');
      api.block(116, 12, 'M', 'mushroom');
      api.q(116, 8, 'coin');
      api.hidden(116, 12, 'oneup');

      /* twin spirng swirl */
      api.spring(123);
      api.platform(126, 130, 9);
      api.coinRow(126, 8, 5);
      api.enemy('goomba', 128);
      api.lava(133, 139);
      api.platform(134, 138, 11);
      api.enemy('bat', 136, 8);
      api.coinRow(134, 10, 5);

      api.enemy('koopa', 143);
      api.enemy('goomba', 145);
      api.enemy('goomba', 147);
      api.lava(151, 156);
      api.mover(151.5, 12.5, 4, 'h', 130);
      api.coinArc(150, 8, 6);
      api.enemy('bat', 160, 7);

      api.pipe(164, 2);
      api.enemy('goomba', 168);
      api.enemy('goomba', 170);
      api.fill(174, 9, 180, 9, 'B');
      api.q(177, 5, 'coin');
      api.enemy('bat', 177, 6);
      api.enemy('koopa', 184);
      api.stairs(188, 5, 1);
      api.coinArc(194, 8, 4);
      api.flag(199);
    }
  }
];

function buildAllLevels() {
  return LEVEL_DEFS.map(buildLevel);
}
