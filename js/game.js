'use strict';

/* =========================================================
   MARIO-2 — Game core: states, physics, rendering
   Internal resolution: 1920 x 1080 (Full HD).
   ========================================================= */

const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);

class Game {
  constructor(canvas, input, audio) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.input = input;
    this.audio = audio;

    this.time = 0;
    this.state = 'title';
    this.stateT = 0;

    this.score = 0;
    this.coinCount = 0;
    this.lives = 3;
    this.levelIndex = 0;

    this.bestScore = 0;
    try { this.bestScore = parseInt(localStorage.getItem('mario2_best') || '0', 10) || 0; } catch (e) {}

    this.defs = LEVEL_DEFS;
    this.level = null;
    this.player = null;
    this.enemies = [];
    this.coins = [];
    this.items = [];
    this.movers = [];
    this.flag = null;
    this.spawnList = [];
    this.spawnIdx = 0;
    this.cam = 0;
    this.camMax = 0;
    this.particles = [];
    this.texts = [];
    this.bumps = {};
    this.timeLeft = 0;
    this.hurry = false;
    this.paused = false;
    this.autoWalk = false;
    this.flagBonus = 0;
    this.flagGrabY = 0;
    this.emberT = 0;
    this.fireworkT = 0;
    this.deathCause = '';
  }

  /* ---------------- level lifecycle ---------------- */

  loadLevel(i, resetSpawn) {
    this.levelIndex = i;
    const def = this.defs[i];
    this.level = buildLevel(def);
    const lv = this.level;

    const spawnY = 16 * TILE;
    this.player = new Player(lv.startX, spawnY);
    this.player.respawn(lv.startX, spawnY);

    this.coins = lv.coins.map(c => new Coin(c.x, c.y));
    this.items = [];
    this.particles = [];
    this.texts = [];
    this.bumps = {};

    this.movers = [];
    this.spawnList = [];
    let flag = null;
    for (const s of lv.spawns) {
      if (s.type === 'mover') this.movers.push(new Mover(s));
      else if (s.type === 'flag') flag = new Flag(s.x);
      else this.spawnList.push(s);
    }
    this.flag = flag;
    this.spawnIdx = 0;
    this.enemies = [];

    this.timeLeft = lv.time;
    this.hurry = false;
    this.autoWalk = false;
    this.flagBonus = 0;
    this.flagGrabY = 0;

    this.camMax = 0;
    this.cam = clamp(this.player.x - VIEW_W * 0.35, 0, lv.width * TILE - VIEW_W);
    this.camMax = this.cam;
  }

  newGame() {
    this.score = 0;
    this.coinCount = 0;
    this.lives = 3;
    this.loadLevel(0);
    this.setState('intro');
    this.audio.sfxSelect();
  }

  setState(s) {
    this.state = s;
    this.stateT = 0;
    if (s === 'title') this.audio.stopMusic();
    if (s === 'gameover') this.audio.sfxGameOver();
    if (s === 'win') { this.audio.sfxWin(); this.fireworkT = 0.4; }
  }

  saveBest() {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try { localStorage.setItem('mario2_best', String(this.bestScore)); } catch (e) {}
    }
  }

  /* ---------------- update dispatch ---------------- */

  frame(dt) {
    this.time += dt;
    this.update(dt);
    this.draw();
  }

  update(dt) {
    switch (this.state) {
      case 'title':
        if (this.stateT > 0.6 && this.input.consumeConfirm()) { this.newGame(); }
        break;
      case 'intro':
        if (this.stateT > 1.7) {
          this.setState('play');
          this.audio.startMusic(this.level.song, { hurry: this.hurry });
        }
        break;
      case 'play':
        this.updatePlay(dt);
        break;
      case 'dying':
        this.updateDying(dt);
        break;
      case 'flag':
        this.updateFlag(dt);
        break;
      case 'complete':
        if (this.stateT > 2.6) {
          const next = this.levelIndex + 1;
          if (next >= this.defs.length) { this.saveBest(); this.setState('win'); }
          else { this.loadLevel(next); this.setState('intro'); }
        }
        break;
      case 'gameover':
        if (this.stateT > 1.2 && this.input.consumeConfirm()) {
          this.saveBest();
          this.setState('title');
        }
        break;
      case 'win':
        this.fireworkT -= dt;
        if (this.fireworkT <= 0) {
          this.fireworkT = 0.5 + Math.random() * 0.6;
          this.firework(Math.random() * VIEW_W * 0.8 + VIEW_W * 0.1, Math.random() * VIEW_H * 0.5 + 100);
        }
        if (this.stateT > 2 && this.input.consumeConfirm()) { this.saveBest(); this.setState('title'); }
        break;
    }
    this.stateT += dt;

    /* particles live in most states */
    if (this.state !== 'pause') {
      this.updateParticles(dt);
      for (const t of this.texts) { t.age += dt; t.y -= 55 * dt; }
      this.texts = this.texts.filter(t => t.age < 1.2);
    }
  }

  updatePlay(dt) {
    const lv = this.level;

    /* pause toggle handled by press handler, returns here if paused */
    if (this.paused) return;

    this.player.update(dt, this);
    for (const m of this.movers) m.update(dt, this);
    if (this.flag) this.flag.update(dt, this);

    /* lazy-spawn enemies when close to camera */
    const camRight = this.cam + VIEW_W + 160;
    while (this.spawnIdx < this.spawnList.length && this.spawnList[this.spawnIdx].x < camRight) {
      const s = this.spawnList[this.spawnIdx++];
      if (s.type === 'goomba' || s.type === 'koopa' || s.type === 'bat') {
        const e = new Enemy(s.type, s.x, s.y);
        if (s.type === 'bat') {
          e.homeX = e.x + e.w / 2;
          e.homeY = e.y + e.h / 2;
          e.h = 30; e.y = e.homeY - 15;
        }
        this.enemies.push(e);
      }
    }

    for (const e of this.enemies) {
      if (e.x < this.cam - 420 && e.state !== 'slide') continue; /* frozen behind camera */
      e.update(dt, this);
    }
    this.enemies = this.enemies.filter(e => !e.dead);

    for (const c of this.coins) c.update(dt, this);
    for (const it of this.items) it.update(dt, this);
    this.items = this.items.filter(i2 => !i2.dead);
    this.coins = this.coins.filter(c => !c.dead);

    this.platformRide(dt);
    this.entityInteractions(dt);
    this.hazardChecks();

    /* moving camera always follows */
    const target = clamp(
      this.player.cx - VIEW_W * 0.38 + (this.player.facing > 0 ? 90 : 90),
      0, lv.width * TILE - VIEW_W
    );
    this.camMax = Math.max(this.camMax, target);
    this.cam += (this.camMax - this.cam) * Math.min(1, dt * 7);

    /* timer */
    this.timeLeft -= dt;
    if (!this.hurry && this.timeLeft <= 100) {
      this.hurry = true;
      this.audio.sfxHurry();
      this.audio.startMusic(lv.song, { hurry: true });
      this.float(this.player.cx, this.player.y - 30, 'HURRY UP!', '#ff5c5c');
    }
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.deathCause = 'TIME UP!';
      this.killPlayer();
      return;
    }

    /* ambient embers in castle theme */
    if (lv.theme === 'castle') {
      this.emberT -= dt;
      if (this.emberT <= 0) {
        this.emberT = 0.16;
        this.particles.push({
          type: 'ember',
          x: this.cam + Math.random() * VIEW_W, y: VIEW_H - Math.random() * 140,
          vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 70,
          age: 0, life: 2.4, size: 2 + Math.random() * 3
        });
      }
    }
  }

  updateDying(dt) {
    const p = this.player;
    p.animDying = true;
    p.vy += PHYS.grav * dt;
    p.y += p.vy * dt;
    if (this.stateT > 0.35) p.animDying = true;
    if (this.stateT > 2.8) {
      this.lives--;
      if (this.lives < 0) {
        this.setState('gameover');
      } else {
        this.loadLevel(this.levelIndex);
        this.setState('intro');
      }
    }
  }

  updateFlag(dt) {
    const p = this.player;
    const flag = this.flag;
    flag.update(dt, this);

    /* phase 1: sliding down the pole */
    if (!flag.done) {
      p.vy = 0;
      p.vx = 0;
      p.y = Math.min(p.y + 320 * dt, 16 * TILE - p.h);
      p.runTime += dt * 4;
      return;
    }

    /* phase 2: little victory walk */
    this.autoWalk = true;
    p.px = p.x; p.py = p.y;
    p.vx = 240;
    p.facing = 1;
    p.vy += PHYS.grav * dt;
    if (p.vy > PHYS.maxFall) p.vy = PHYS.maxFall;
    p.runTime += dt * 3;
    this.moveEntity(p, dt, this.level, true);
    if (p.onGround && this.stateT % 0.5 < 0.02) {
      /* mini hop for flavor (kept simple) */
    }

    if (p.x > flag.x + 5 * TILE || this.stateT > 4.4) {
      /* time bonus */
      const tb = Math.round(this.timeLeft) * 10;
      this.score += tb;
      this.setState('complete');
    }
  }

  startFlagSequence() {
    const p = this.player;
    const flag = this.flag;
    this.setState('flag');
    flag.slide = true;
    this.audio.sfxFlagJingle();
    p.x = flag.x - 46;
    p.vx = 0; p.vy = 0;
    this.flagGrabY = p.y + p.h;
    const heightRows = clamp(Math.round((16 * TILE - this.flagGrabY) / TILE), 0, 12);
    this.flagBonus = 1000 + heightRows * 150;
    this.score += this.flagBonus;
    this.float(p.cx + 60, p.y, '+' + this.flagBonus, '#ffe066');
  }

  killPlayer() {
    if (this.state !== 'play') return;
    const p = this.player;
    p.vy = -760;
    p.vx = 0;
    p.animDying = true;
    this.setState('dying');
    this.audio.sfxDeath();
  }

  hurtPlayer() {
    const p = this.player;
    if (p.invuln > 0 || this.state !== 'play') return;
    if (p.big) {
      p.setSize(false, this);
      p.invuln = 2;
      this.audio.sfxBump();
      this.float(p.cx, p.y - 20, 'OUCH!', '#ff5c5c');
      this.dust(p.cx, p.bottom, 6);
    } else {
      this.deathCause = '';
      this.killPlayer();
    }
  }

  /* ---------------- entity interactions ---------------- */

  platformRide(dt) {
    const p = this.player;
    for (const m of this.movers) {
      const overlapX = p.x + p.w > m.x + 4 && p.x < m.x + m.w - 4;
      if (!overlapX) continue;
      const prevBottom = p.py + p.h;
      const curBottom = p.y + p.h;
      const top = m.y;
      const prevTop = m.py;
      /* was above the platform last frame (or riding) and is at/through the top now */
      if (p.vy >= (m.dy || 0) - 1 && prevBottom <= prevTop + 10 && curBottom >= top - 2 && curBottom <= top + 26) {
        p.y = top - p.h;
        p.vy = Math.min(p.vy, 0);
        p.onGround = true;
        p.coyote = PHYS.coyote;
        p.x += m.dx;
        p.y += m.dy;
      }
    }
  }

  entityInteractions(dt) {
    const p = this.player;
    if (this.state !== 'play') return;

    /* coins */
    for (const c of this.coins) {
      if (!c.dead && p.overlaps(c)) {
        c.dead = true;
        this.collectCoin(c.cx, c.cy);
      }
    }

    /* coin pops / mushrooms */
    for (const it of this.items) {
      if (it instanceof Mushroom && !it.rising && p.overlaps(it)) {
        it.dead = true;
        if (it.kind === 'oneup') {
          this.lives++;
          this.audio.sfx1up();
          this.float(it.cx, it.y, '1UP!', '#7bf58a');
        } else {
          this.score += 1000;
          this.audio.sfxPower();
          if (!p.big) p.setSize(true, this); else p.invuln = 1.2;
          this.float(it.cx, it.y, '1000', '#ffe066');
        }
        this.sparkle(it.cx, it.cy, 10);
      }
    }

    /* enemies */
    for (const e of this.enemies) {
      if (e.dead || e.squashT > 0) continue;
      if (Math.abs(e.cx - p.cx) > 900) continue;
      if (!p.overlaps(e)) continue;

      const stompable =
        p.vy > 40 && (p.py + p.h) <= e.y + 16;

      if (stompable) {
        const res = e.stomp(this);
        p.y = e.y - p.h - 1;
        p.vy = -(this.input.jumpHeld() ? PHYS.bounceHold : PHYS.bounce);
        p.stompChain = Math.min(p.stompChain + 1, 5);
        const v = Math.min(100 * Math.pow(2, p.stompChain - 1), 8000);
        this.score += v;
        this.float(e.cx, e.y - 10, String(v), '#ffe066');
        if (res === 'kick') { this.audio.sfxKick(); }
        else { this.audio.sfxBounce(); this.audio.sfxStomp(); }
        this.dust(e.cx, e.y + e.h * 0.5, 5);
        if (res === 'goomba') e.dead = false; /* squash anim will remove it */
      } else if (e.state === 'shell') {
        /* kick a still shell */
        e.state = 'slide';
        e.dir = (e.cx >= p.cx) ? 1 : -1;
        e.kickingPlayer = true;
        e.graceT = 0.18;
        this.audio.sfxShell();
        this.score += 100;
        this.float(e.cx, e.y - 10, '100', '#ffe066');
      } else if (e.state === 'slide') {
        if (e.graceT && e.graceT > 0) continue;
        this.hurtPlayer();
      } else if (e.type === 'bat') {
        this.hurtPlayer();
      } else {
        this.hurtPlayer();
      }
    }

    /* sliding shells destroy other enemies */
    for (const s of this.enemies) {
      if (s.state !== 'slide' || s.dead) continue;
      for (const o of this.enemies) {
        if (o === s || o.dead || o.squashT > 0) continue;
        if (o.state === 'shell' || o.type === 'bat') {
          /* shells & bats survive? bats flattened too */
        }
        if (s.overlaps(o) && o.state !== 'slide') {
          o.squashT = 0.5;
          o.dead = false;
          this.score += 200;
          this.float(o.cx, o.y - 10, '200', '#ffe066');
          this.audio.sfxKick();
          this.dust(o.cx, o.y + o.h * 0.5, 4);
        }
      }
    }

    /* flag trigger */
    if (this.flag && !this.flag.slide && p.x + p.w >= this.flag.x - 6 + 8) {
      this.startFlagSequence();
    }
  }

  collectCoin(x, y) {
    this.coinCount++;
    this.score += 200;
    this.audio.sfxCoin();
    this.float(x, y - 20, '200', '#ffe066');
    this.sparkle(x, y, 6);
    if (this.coinCount >= 100) {
      this.coinCount -= 100;
      this.lives++;
      this.audio.sfx1up();
      this.float(x, y - 60, '1UP!', '#7bf58a');
    }
  }

  hazardChecks() {
    const p = this.player;
    if (this.state !== 'play') return;

    /* fall */
    if (p.y > ROWS * TILE + 60) {
      this.deathCause = '';
      this.killPlayer();
      return;
    }

    /* spike / lava tiles touching player */
    const c0 = Math.floor(p.x / TILE), c1 = Math.floor((p.x + p.w - 2) / TILE);
    const r0 = Math.floor((p.y + p.h - 12) / TILE), r1 = Math.floor((p.y + p.h - 1) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const t = this.tileAt(c, r);
        if (t === 'L') { this.deathCause = ''; this.killPlayer(); return; }
        if (t === '^') { this.hurtPlayer(); return; }
      }
    }
  }

  /* ---------------- world helpers ---------------- */

  tileAt(c, r) {
    if (!this.level) return ' ';
    if (c < 0 || c >= this.level.width) return 'X';
    if (r < 0 || r >= ROWS) return ' ';
    return this.level.tiles[r][c];
  }

  solidAt(c, r) {
    return SOLID.has(this.tileAt(c, r));
  }

  moveEntity(e, dt, level, isPlayer) {
    e.onGround = false;

    /* ---- X axis ---- */
    e.x += e.vx * dt;
    if (e.vx !== 0) {
      const r0 = Math.floor(e.y / TILE), r1 = Math.floor((e.y + e.h - 2) / TILE);
      if (e.vx > 0) {
        const col = Math.floor((e.x + e.w - 1) / TILE);
        for (let r = r0; r <= r1; r++) {
          if (this.solidAt(col, r)) {
            e.x = col * TILE - e.w;
            e.vx = 0;
            break;
          }
        }
      } else {
        const col = Math.floor(e.x / TILE);
        for (let r = r0; r <= r1; r++) {
          if (this.solidAt(col, r)) {
            e.x = (col + 1) * TILE;
            e.vx = 0;
            break;
          }
        }
      }
    }

    /* ---- Y axis ---- */
    const prevBottom = e.py + e.h;
    e.y += e.vy * dt;
    const c0 = Math.floor(e.x / TILE), c1 = Math.floor((e.x + e.w - 2) / TILE);
    if (e.vy > 0) {
      const row = Math.floor((e.y + e.h) / TILE);
      for (let c = c0; c <= c1; c++) {
        const t = this.tileAt(c, row);
        const oneWay = t === '=' && prevBottom <= row * TILE + 12;
        if (SOLID.has(t) || oneWay) {
          e.y = row * TILE - e.h;
          e.vy = 0;
          e.onGround = true;
          if (isPlayer && t === 's') {
            /* spring! */
            e.vy = -PHYS.spring;
            e.onGround = false;
            this.audio.sfxBoing();
            this.dust(e.x + e.w / 2, e.y + e.h, 6);
          }
          break;
        }
      }
    } else if (e.vy < 0) {
      const row = Math.floor(e.y / TILE);
      let hitCol = -1, hitT = ' ';
      let best = 1e9;
      for (let c = c0; c <= c1; c++) {
        const t = this.tileAt(c, row);
        if (SOLID.has(t)) {
          const d = Math.abs((c + 0.5) * TILE - (e.x + e.w / 2));
          if (d < best) { best = d; hitCol = c; hitT = t; }
        }
      }
      if (hitCol >= 0) {
        e.y = (row + 1) * TILE;
        e.vy = 0;
        if (isPlayer) this.playerBump(hitCol, row, hitT);
      }
    }
  }

  playerBump(col, row, t) {
    const px = col * TILE + TILE / 2;
    const py = row * TILE;
    const key = col + ',' + row;
    const meta = this.level.meta[key];

    if (t === 'B' && !meta) {
      if (this.player.big) {
        this.level.tiles[row][col] = ' ';
        this.score += 10;
        this.audio.sfxBrick();
        this.brickShards(px, py + TILE / 2, 4);
      } else {
        this.audio.sfxBump();
        this.bumps[key] = this.time;
      }
      return;
    }

    this.bumps[key] = this.time;

    if (meta === 'mushroom' || meta === 'oneup') {
      this.level.tiles[row][col] = 'U';
      delete this.level.meta[key];
      this.items.push(new Mushroom(px, py + TILE / 2, meta));
      this.audio.sfxPowerAppear();
    } else if (t === '?' || t === 'M' || meta === 'coin') {
      this.level.tiles[row][col] = 'U';
      delete this.level.meta[key];
      this.items.push(new CoinPop(px, py));
      this.audio.sfxCoin();
      this.collectCoinQuiet(px, py - 20);
    } else {
      this.audio.sfxBump();
    }
  }

  collectCoinQuiet(x, y) {
    this.coinCount++;
    this.score += 200;
    this.float(x, y - 20, '200', '#ffe066');
    if (this.coinCount >= 100) {
      this.coinCount -= 100;
      this.lives++;
      this.audio.sfx1up();
      this.float(x, y - 50, '1UP!', '#7bf58a');
    }
  }

  /* ---------------- particles & fx ---------------- */

  float(x, y, txt, color) {
    this.texts.push({ x, y, txt, color: color || '#fff', age: 0 });
  }

  dust(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        type: 'puff',
        x: x + (Math.random() - 0.5) * 26, y: y - Math.random() * 8,
        vx: (Math.random() - 0.5) * 130, vy: -Math.random() * 120,
        age: 0, life: 0.35 + Math.random() * 0.25, size: 4 + Math.random() * 5
      });
    }
  }

  sparkle(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 90 + Math.random() * 160;
      this.particles.push({
        type: 'spark',
        x, y,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60,
        age: 0, life: 0.5 + Math.random() * 0.3, size: 2 + Math.random() * 3,
        color: '#ffe066'
      });
    }
  }

  brickShards(x, y, n) {
    const th = THEMES[this.level.theme];
    for (let i = 0; i < n; i++) {
      this.particles.push({
        type: 'shard',
        x: x + (i % 2 ? 10 : -10), y,
        vx: (i % 2 ? 1 : -1) * (110 + Math.random() * 90),
        vy: -320 - Math.random() * 140,
        age: 0, life: 1.2, size: 14,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        color: this.level.theme === 'castle' ? '#7d7488' : '#b06032'
      });
    }
  }

  firework(x, y) {
    const cols = ['#ff5c8a', '#ffd166', '#7bf58a', '#6ec6ff', '#c792ff', '#ffe066'];
    const color = cols[Math.floor(Math.random() * cols.length)];
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const s = 150 + Math.random() * 240;
      this.particles.push({
        type: 'firework',
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        age: 0, life: 0.9 + Math.random() * 0.5, size: 3 + Math.random() * 3,
        color, gy: 320
      });
    }
    this.audio.tone && this.audio.tone('square', 260, 60, this.audio.now(), 0.25, 0.2);
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      const g = p.type === 'ember' ? -80 : p.type === 'firework' ? (p.gy || 320) : (p.type === 'shard' ? 1500 : 600);
      p.vy += g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.vr !== undefined) p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter(p => p.age < p.life);
  }

  /* =========================================================
     DRAWING
     ========================================================= */

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);

    if (this.state === 'title') { this.drawTitle(ctx); return; }
    if (this.state === 'intro') { this.drawIntro(ctx); return; }
    if (this.state === 'gameover') { this.drawGameOver(ctx); return; }

    const lv = this.level;
    const th = THEMES[lv.theme];
    const camX = Math.round(this.cam);

    /* sky */
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, th.skyTop);
    g.addColorStop(1, th.skyBot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    this.drawDecor(ctx, th, camX);

    ctx.save();
    ctx.translate(-camX, 0);

    this.drawTiles(ctx, th, lv, camX);

    for (const c of this.coins) this.drawCoin(ctx, c, th);
    for (const it of this.items) {
      if (it instanceof CoinPop) this.drawCoinPop(ctx, it);
      else this.drawMushroom(ctx, it);
    }
    for (const m of this.movers) this.drawMover(ctx, m, th);
    if (this.flag) this.drawFlag(ctx, this.flag, th);
    for (const e of this.enemies) this.drawEnemy(ctx, e);
    this.drawPlayer(ctx, this.player, th);
    this.drawParticles(ctx);
    this.drawTexts(ctx);
    ctx.restore();

    this.drawHUD(ctx);
    if (this.state === 'complete') this.drawCompleteCard(ctx);
    if (this.state === 'flag') { /* HUD only */ }
    if (this.paused) this.drawPause(ctx);
  }

  drawDecor(ctx, th, camX) {
    if (!this.level) return;
    const decor = this.level.decor;
    const layers = {
      star: 0.12, moon: 0.15, cloud: 0.3, building: 0.5,
      hill: 0.72, bush: 0.88, stalactite: 0.8, crystal: 0.92, pillar: 0.9,
      brazier: 0.95, castleEntrance: 1
    };
    for (const d of decor) {
      const p = layers[d.type] !== undefined ? layers[d.type] : 0.9;
      const sx = d.x * p + camX * (1 - p);
      if (sx < camX - 300 || sx > camX + VIEW_W + 300) continue;
      switch (d.type) {
        case 'star': {
          const tw = 0.55 + 0.45 * Math.sin(this.time * 2 + d.x);
          ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * tw) + ')';
          ctx.fillRect(sx, d.y, d.s * 3, d.s * 3);
          break;
        }
        case 'moon': {
          ctx.fillStyle = '#f4f1de';
          ctx.beginPath(); ctx.arc(sx, d.y, 62, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(16,24,56,0.55)';
          ctx.beginPath(); ctx.arc(sx + 22, d.y - 14, 52, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'cloud': {
          ctx.fillStyle = th.cloud || '#fff';
          const s = d.s;
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.arc(sx, d.y, 26 * s, 0, Math.PI * 2);
          ctx.arc(sx + 30 * s, d.y - 12 * s, 32 * s, 0, Math.PI * 2);
          ctx.arc(sx + 64 * s, d.y, 24 * s, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'hill': {
          const s = d.s;
          ctx.fillStyle = th.hill;
          ctx.beginPath();
          ctx.moveTo(sx - 120 * s, d.y);
          ctx.quadraticCurveTo(sx, d.y - 150 * s, sx + 120 * s, d.y);
          ctx.fill();
          ctx.fillStyle = th.hillDark;
          ctx.beginPath();
          ctx.moveTo(sx + 30 * s, d.y);
          ctx.quadraticCurveTo(sx + 60 * s, d.y - 60 * s, sx + 118 * s, d.y);
          ctx.fill();
          break;
        }
        case 'bush': {
          const s = d.s;
          ctx.fillStyle = th.hillDark;
          ctx.beginPath();
          ctx.arc(sx, d.y - 4, 24 * s, Math.PI, 0);
          ctx.arc(sx + 34 * s, d.y - 4, 30 * s, Math.PI, 0);
          ctx.arc(sx + 68 * s, d.y - 4, 22 * s, Math.PI, 0);
          ctx.fill();
          break;
        }
        case 'building': {
          const s = d.s;
          const w2 = 170 + s * 30;
          const h2 = 240 + s * 120;
          ctx.fillStyle = th.building;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(sx, d.y - h2, w2, h2);
          /* windows */
          ctx.fillStyle = 'rgba(255,220,120,0.5)';
          for (let wx = 0; wx < w2 - 28; wx += 34) {
            for (let wy = 26; wy < h2 - 30; wy += 44) {
              if (((wx * 7 + wy * 13 + d.r * 10) | 0) % 5 < 2) {
                ctx.fillRect(sx + 16 + wx, d.y - h2 + wy, 14, 20);
              }
            }
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'stalactite': {
          const len = d.s * 70;
          ctx.fillStyle = th.stalactite;
          ctx.beginPath();
          ctx.moveTo(sx - 26, d.y - 10);
          ctx.lineTo(sx + 26, d.y - 10);
          ctx.lineTo(sx, d.y + len);
          ctx.fill();
          break;
        }
        case 'crystal': {
          const s = d.s;
          ctx.fillStyle = th.crystal;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.moveTo(sx - 10 * s, d.y);
          ctx.lineTo(sx - 4 * s, d.y - 46 * s);
          ctx.lineTo(sx + 2 * s, d.y - 66 * s);
          ctx.lineTo(sx + 8 * s, d.y - 40 * s);
          ctx.lineTo(sx + 13 * s, d.y);
          ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'pillar': {
          const s = d.s;
          ctx.fillStyle = th.pillar;
          ctx.fillRect(sx - 34, d.y - 13 * TILE, 68, 13 * TILE);
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.fillRect(sx - 34, d.y - 13 * TILE, 12, 13 * TILE);
          break;
        }
        case 'brazier': {
          ctx.fillStyle = '#2c262e';
          ctx.fillRect(sx - 10, d.y - 46, 20, 46);
          const fl = 0.7 + 0.3 * Math.sin(this.time * 9 + sx);
          ctx.fillStyle = 'rgba(255,160,60,' + (0.25 * fl) + ')';
          ctx.beginPath(); ctx.arc(sx, d.y - 52, 34 * fl, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffb35c';
          ctx.beginPath();
          ctx.moveTo(sx - 9, d.y - 46);
          ctx.quadraticCurveTo(sx, d.y - 46 - 26 * fl, sx + 9, d.y - 46);
          ctx.fill();
          break;
        }
        case 'castleEntrance': {
          ctx.fillStyle = '#5a6472';
          ctx.fillRect(sx - 130, d.y - 4 * TILE, 260, 4 * TILE);
          ctx.fillStyle = '#414a55';
          for (let i = 0; i < 5; i++) ctx.fillRect(sx - 130 + i * 56, d.y - 4 * TILE - 26, 34, 26);
          ctx.fillStyle = '#1c2026';
          ctx.beginPath();
          ctx.moveTo(sx - 46, d.y);
          ctx.lineTo(sx - 46, d.y - 120);
          ctx.quadraticCurveTo(sx, d.y - 190, sx + 46, d.y - 120);
          ctx.lineTo(sx + 46, d.y);
          ctx.fill();
          break;
        }
      }
    }
  }

  drawTiles(ctx, th, lv, camX) {
    const c0 = Math.max(0, Math.floor(camX / TILE) - 1);
    const c1 = Math.min(lv.width - 1, c0 + Math.ceil(VIEW_W / TILE) + 2);
    for (let r = 0; r < ROWS; r++) {
      for (let c = c0; c <= c1; c++) {
        const t = lv.tiles[r][c];
        if (t === ' ') continue;
        let dy = 0;
        const b = this.bumps[c + ',' + r];
        if (b !== undefined) {
          const el = this.time - b;
          if (el < 0.2) dy = -16 * Math.sin(Math.PI * (el / 0.2));
          else delete this.bumps[c + ',' + r];
        }
        this.drawTile(ctx, t, c, r, th, dy, lv);
      }
    }
  }

  drawTile(ctx, t, c, r, th, dy, lv) {
    const x = c * TILE, y = r * TILE + dy;
    const hash = (c * 7349 + r * 227) >>> 0;
    switch (t) {
      case 'X': {
        ctx.fillStyle = th.ground;
        ctx.fillRect(x, y, TILE, TILE);
        /* speckles */
        ctx.fillStyle = th.groundDot;
        for (let i = 0; i < 3; i++) {
          const hx = (hash >> (i * 4 + 2)) % 7, hy = (hash >> (i * 5 + 3)) % 7;
          ctx.fillRect(x + 8 + hx * 7, y + 10 + hy * 7, 5, 5);
        }
        if (!SOLID.has(this.tileAt(c, r - 1))) {
          ctx.fillStyle = th.groundTop;
          ctx.fillRect(x, y, TILE, 16);
          ctx.fillStyle = th.groundTopDark;
          ctx.fillRect(x, y + 16, TILE, 5);
          for (let i = 0; i < 4; i++) {
            const gx = (hash >> (i * 4)) % 10;
            ctx.fillRect(x + gx * 6, y + 3, 4, 4);
          }
        } else {
          ctx.fillStyle = th.groundDark;
          ctx.fillRect(x, y, TILE, 3);
          ctx.fillRect(x, y, 3, TILE);
        }
        break;
      }
      case 'B': {
        ctx.fillStyle = th.brick;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (let yy = 0; yy < 4; yy++) ctx.fillRect(x, y + yy * 15 + 14, TILE, 3);
        for (let yy = 0; yy < 4; yy++) {
          const off = yy % 2 ? 0 : 30;
          ctx.fillRect(x + off + 14, y + yy * 15, 3, 15);
        }
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x, y, TILE, 4);
        break;
      }
      case '?': case 'M': {
        const glow = 0.5 + 0.5 * Math.sin(this.time * 4 + c * 1.7);
        ctx.fillStyle = th.block;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = th.blockDark;
        ctx.fillRect(x, y + TILE - 7, TILE, 7);
        ctx.fillRect(x + TILE - 7, y, 7, TILE);
        ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.3 * glow) + ')';
        ctx.fillRect(x + 4, y + 4, TILE - 8, 5);
        /* rivets */
        ctx.fillStyle = th.blockDark;
        [[6, 6], [TILE - 12, 6], [6, TILE - 12], [TILE - 12, TILE - 12]].forEach(rr => ctx.fillRect(x + rr[0], y + rr[1], 6, 6));
        ctx.fillStyle = '#7a4a12';
        ctx.font = 'bold 40px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('?', x + TILE / 2, y + 45);
        break;
      }
      case 'U': {
        ctx.fillStyle = th.blockDark;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        [[8, 8], [TILE - 16, 8], [8, TILE - 16], [TILE - 16, TILE - 16]].forEach(rr => ctx.fillRect(x + rr[0], y + rr[1], 8, 8));
        break;
      }
      case 'p': case 'q': {
        const isTop = !SOLID.has(this.tileAt(c, r - 1)) && this.tileAt(c, r - 1) !== 'p' && this.tileAt(c, r - 1) !== 'q';
        if (isTop) {
          ctx.fillStyle = th.pipe;
          ctx.fillRect(x - 7, y, TILE + 14, 22);
          ctx.fillStyle = th.pipeLight;
          ctx.fillRect(x - 7, y + 2, TILE + 14, 5);
          ctx.fillStyle = th.pipe;
          ctx.fillRect(x + 4, y + 22, TILE - 8, TILE - 22);
          ctx.fillStyle = th.pipeLight;
          ctx.fillRect(x + 10, y + 23, 8, TILE - 23);
        } else {
          ctx.fillStyle = th.pipe;
          ctx.fillRect(x + 4, y, TILE - 8, TILE);
          ctx.fillStyle = th.pipeLight;
          ctx.fillRect(x + 10, y, 8, TILE);
        }
        break;
      }
      case '=': {
        ctx.fillStyle = th.plankDark;
        ctx.fillRect(x, y + 6, TILE, 16);
        ctx.fillStyle = th.plank;
        ctx.fillRect(x, y + 2, TILE, 16);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x + 6, y + 8, 5, 5);
        ctx.fillRect(x + TILE - 11, y + 8, 5, 5);
        break;
      }
      case '^': {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x, y + TILE - 8, TILE, 8);
        ctx.fillStyle = th.spike;
        for (let i = 0; i < 3; i++) {
          const sx = x + i * 20;
          ctx.beginPath();
          ctx.moveTo(sx, y + TILE - 8);
          ctx.lineTo(sx + 10, y + 10);
          ctx.lineTo(sx + 20, y + TILE - 8);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(x + 9, y + 14, 3, 20);
        break;
      }
      case 'L': {
        const s1 = Math.sin(this.time * 5 + c * 0.9) * 4;
        const s2 = Math.sin(this.time * 3.4 + c * 1.4) * 4;
        const lg = ctx.createLinearGradient(0, y, 0, y + TILE * 2);
        lg.addColorStop(0, '#ffe259');
        lg.addColorStop(0.25, '#ff9d3c');
        lg.addColorStop(1, '#d43a00');
        ctx.fillStyle = lg;
        ctx.fillRect(x, y + 10, TILE, TILE * 2 - 16);
        ctx.fillStyle = '#ffdd57';
        ctx.beginPath();
        ctx.moveTo(x, y + 12);
        ctx.quadraticCurveTo(x + TILE * 0.25, y + 6 + s1, x + TILE * 0.5, y + 12);
        ctx.quadraticCurveTo(x + TILE * 0.75, y + 6 + s2, x + TILE, y + 12);
        ctx.lineTo(x + TILE, y + 20);
        ctx.lineTo(x, y + 20);
        ctx.fill();
        break;
      }
      case 's': {
        /* spring */
        ctx.fillStyle = '#3a4450';
        ctx.fillRect(x + 8, y + TILE - 12, TILE - 16, 12);
        const comp = this.player && this.player.onGround && Math.abs(this.player.cx - (x + TILE / 2)) < 40 && this.player.bottom > y + 10;
        const coils = 3;
        ctx.strokeStyle = '#e8eef5';
        ctx.lineWidth = 5;
        ctx.beginPath();
        const cy0 = y + TILE - 14, height = comp ? 22 : 30;
        for (let i = 0; i <= coils * 2; i++) {
          const yy = cy0 - (height / (coils * 2)) * i;
          const xx = (i % 2 ? 14 : TILE - 14) + x;
          i === 0 ? ctx.moveTo(xx, yy) : ctx.lineTo(xx, yy);
        }
        ctx.stroke();
        ctx.fillStyle = th.spring || '#4fc3f7';
        ctx.fillRect(x + 6, cy0 - height - 10, TILE - 12, 12);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(x + 10, cy0 - height - 8, TILE - 20, 4);
        break;
      }
    }
  }

  drawCoin(ctx, c) {
    const spin = Math.cos(c.t * 5);
    const sx = Math.max(0.18, Math.abs(spin));
    const y = c.y + Math.sin(c.t * 2.2) * 5;
    ctx.save();
    ctx.translate(c.cx, y);
    ctx.scale(sx, 1);
    ctx.fillStyle = '#ffce31';
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e09c00';
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5, 13.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffce31';
    ctx.fillRect(-2.5, -9, 5, 18);
    ctx.restore();
  }

  drawCoinPop(ctx, it) {
    ctx.save();
    ctx.translate(it.cx, it.y);
    const sx = Math.max(0.2, Math.abs(Math.cos(it.age * 22)));
    ctx.scale(sx, 1);
    ctx.globalAlpha = 1 - it.age / 0.55 * 0.4;
    ctx.fillStyle = '#ffce31';
    ctx.beginPath(); ctx.ellipse(0, 0, 17, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e09c00';
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawMushroom(ctx, it) {
    const is1up = it.kind === 'oneup';
    ctx.save();
    ctx.translate(it.cx, it.y + it.h / 2);
    /* stalk */
    ctx.fillStyle = '#fdf3e0';
    this.rr(ctx, -13, -6, 26, 24, 8); ctx.fill();
    /* cap */
    ctx.fillStyle = is1up ? '#3fd968' : '#ff4646';
    ctx.beginPath();
    ctx.arc(0, -4, 21, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-9, -14, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(8, -10, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-1, -21, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.fillRect(-7, -2, 4, 6);
    ctx.fillRect(4, -2, 4, 6);
    ctx.restore();
  }

  drawMover(ctx, m, th) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.fillStyle = th && th.plankDark ? th.plankDark : '#97602a';
    this.rr(ctx, 0, 0, m.w, 20, 8); ctx.fill();
    ctx.fillStyle = th && th.plank ? th.plank : '#c98a3e';
    this.rr(ctx, 2, 1, m.w - 4, 13, 7); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.arc(10, 10, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(m.w - 10, 10, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawFlag(ctx, f, th) {
    const px = f.x + 6;
    /* pole */
    ctx.fillStyle = th.pole || '#c9d3df';
    ctx.fillRect(px, f.y, 9, f.h);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(px + 2, f.y, 3, f.h);
    /* ball */
    ctx.fillStyle = '#3fd968';
    ctx.beginPath(); ctx.arc(px + 4, f.y - 2, 11, 0, Math.PI * 2); ctx.fill();
    /* flag */
    const fy = f.flagY;
    const wave = Math.sin(this.time * 6) * 6;
    ctx.fillStyle = '#ff4646';
    ctx.beginPath();
    ctx.moveTo(px + 9, fy);
    ctx.lineTo(px + 78, fy + 20 + wave);
    ctx.lineTo(px + 9, fy + 44);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px + 30, fy + 21 + wave * 0.5, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ---------------- character drawing ---------------- */

  rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
    }
    ctx.closePath();
  }

  drawPlayer(ctx, p, th) {
    if (p.invuln > 0 && this.state === 'play' && Math.floor(this.time * 14) % 2 === 0) return;
    const dying = this.state === 'dying';
    ctx.save();
    ctx.translate(p.cx, p.bottom);

    if (dying) {
      /* rotate X for a tumble */
      ctx.rotate(Math.sin(this.time * 10) * 0.25);
    }

    ctx.scale(p.facing, 1);
    const w = 46, h = p.h + 6;
    const skid = p.skid;
    const running = p.onGround && Math.abs(p.vx) > 24;
    const phase = p.runTime * 5.2;
    const swing = running ? Math.sin(phase) : 0;
    const airborne = !p.onGround && !dying;

    /* -- shoes -- */
    ctx.fillStyle = '#7a3b1e';
    const loft = airborne ? 0.24 : 0;
    this.rr(ctx, -w * 0.36 + swing * 8, -h * (0.24 + loft * 0.6) - (swing > 0 ? 4 : 0), w * 0.36, h * 0.2, h * 0.07);
    ctx.fill();
    this.rr(ctx, w * 0.02 - swing * 8, -h * 0.22 - (swing < 0 ? 4 : 0), w * 0.36, h * 0.2, h * 0.07);
    ctx.fill();

    /* -- overalls -- */
    ctx.fillStyle = '#3a6fe8';
    this.rr(ctx, -w * 0.32, -h * 0.62, w * 0.64, h * 0.44, h * 0.1);
    ctx.fill();
    /* straps */
    ctx.fillRect(-w * 0.26, -h * 0.7, w * 0.12, h * 0.12);
    ctx.fillRect(w * 0.14, -h * 0.7, w * 0.12, h * 0.12);
    /* buttons */
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.arc(-w * 0.19, -h * 0.6, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.19, -h * 0.6, 3.4, 0, Math.PI * 2); ctx.fill();

    /* -- torso red shirt -- */
    ctx.fillStyle = '#e23b3b';
    this.rr(ctx, -w * 0.3, -h * 0.74, w * 0.6, h * 0.16, h * 0.05);
    ctx.fill();
    /* arms */
    const arm = running ? Math.sin(phase + Math.PI) : (airborne ? -0.4 : 0);
    ctx.fillStyle = '#e23b3b';
    this.rr(ctx, -w * 0.42, -h * 0.66 + arm * h * 0.05, w * 0.14, h * 0.26, h * 0.05);
    ctx.fill();
    this.rr(ctx, w * 0.28, -h * 0.66 - arm * h * 0.05, w * 0.14, h * 0.26, h * 0.05);
    ctx.fill();
    ctx.fillStyle = '#f5c396';
    ctx.beginPath(); ctx.arc(-w * 0.36, -h * 0.42 + arm * h * 0.05, h * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.36, -h * 0.42 - arm * h * 0.05, h * 0.05, 0, Math.PI * 2); ctx.fill();

    /* -- head -- */
    ctx.fillStyle = '#f5c396';
    this.rr(ctx, -w * 0.24, -h * 1.02, w * 0.5, h * 0.36, h * 0.09);
    ctx.fill();
    /* ear */
    ctx.beginPath(); ctx.arc(w * 0.14, -h * 0.8, h * 0.05, 0, Math.PI * 2); ctx.fill();

    /* -- cap -- */
    ctx.fillStyle = '#e23b3b';
    this.rr(ctx, -w * 0.28, -h * 1.1, w * 0.56, h * 0.16, h * 0.07);
    ctx.fill();
    /* brim */
    this.rr(ctx, w * 0.0, -h * 1.0, w * 0.42, h * 0.07, h * 0.03);
    ctx.fill();
    /* cap emblem */
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(w * 0.06, -h * 1.04, h * 0.04, 0, Math.PI * 2); ctx.fill();

    /* -- face -- */
    ctx.fillStyle = '#2b2b2b';
    ctx.beginPath(); ctx.ellipse(w * 0.13, -h * 0.88, h * 0.026, h * 0.038, 0, 0, Math.PI * 2); ctx.fill();
    /* nose */
    ctx.fillStyle = '#eeb184';
    this.rr(ctx, w * 0.2, -h * 0.9, w * 0.11, h * 0.075, h * 0.03); ctx.fill();
    /* mustache */
    ctx.fillStyle = '#4a2d13';
    this.rr(ctx, w * 0.06, -h * 0.845, w * 0.24, h * 0.045, h * 0.02); ctx.fill();

    ctx.restore();
  }

  drawEnemy(ctx, e) {
    if (e.x > this.cam + VIEW_W + 120 || e.x < this.cam - 200) return;
    if (e.type === 'goomba') this.drawGoomba(ctx, e);
    else if (e.type === 'koopa') this.drawKoopa(ctx, e);
    else this.drawBat(ctx, e);
  }

  drawGoomba(ctx, e) {
    const squashed = e.squashT > 0;
    ctx.save();
    ctx.translate(e.cx, e.bottom);
    if (squashed) {
      ctx.fillStyle = '#8a4b25';
      ctx.beginPath(); ctx.ellipse(0, -8, 24, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2b2b2b';
      ctx.fillRect(-14, -4, 10, 3);
      ctx.fillRect(6, -4, 10, 3);
      ctx.restore();
      return;
    }
    const wob = Math.sin(e.t * 9) ;
    /* feet */
    ctx.fillStyle = '#4a2d13';
    this.rr(ctx, -20 + wob * 3, -8, 16, 9, 4); ctx.fill();
    this.rr(ctx, 4 - wob * 3, -8, 16, 9, 4); ctx.fill();
    /* body */
    ctx.fillStyle = '#8a4b25';
    ctx.beginPath();
    ctx.moveTo(-22, -6);
    ctx.quadraticCurveTo(-24, -40, 0, -42);
    ctx.quadraticCurveTo(24, -40, 22, -6);
    ctx.closePath();
    ctx.fill();
    /* face */
    ctx.fillStyle = '#fdf3e0';
    ctx.beginPath(); ctx.ellipse(-8, -26, 6, 7.5, 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8, -26, 6, 7.5, -0.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2b2b';
    ctx.beginPath(); ctx.arc(-6.5, -25, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(9.5, -25, 2.6, 0, Math.PI * 2); ctx.fill();
    /* angry brows */
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-14, -34); ctx.lineTo(-3, -30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, -34); ctx.lineTo(3, -30); ctx.stroke();
    ctx.restore();
  }

  drawKoopa(ctx, e) {
    const shellOnly = e.state === 'shell' || e.state === 'slide';
    ctx.save();
    ctx.translate(e.cx, e.bottom);
    if (e.state === 'shell') {
      /* dizzy wobble when about to revive */
      ctx.rotate(Math.sin(e.t * (e.reviveT < 2 ? 18 : 4)) * (e.reviveT < 2 ? 0.24 : 0.05));
    }
    if (!shellOnly) {
      /* feet */
      const wob = Math.sin(e.t * 10) * 3;
      ctx.fillStyle = '#e8a03c';
      this.rr(ctx, -18 + wob, -9, 14, 10, 4); ctx.fill();
      this.rr(ctx, 4 - wob, -9, 14, 10, 4); ctx.fill();
    }
    /* shell */
    const dir = e.dir || -1;
    if (!shellOnly) {
      /* head poking out */
      ctx.fillStyle = '#ffd94d';
      const hx = dir * 14;
      ctx.beginPath(); ctx.arc(hx, -42, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2b2b2b';
      ctx.beginPath(); ctx.arc(hx + dir * 4, -44, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#3fae4a';
    ctx.beginPath(); ctx.ellipse(0, -22, 21, 18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2f9137';
    ctx.beginPath(); ctx.ellipse(0, -22, 14, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#dff5d2';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(0, -22, 16.5, 13.5, 0, 0, Math.PI * 2); ctx.stroke();
    if (e.state === 'slide') {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      const sp = Math.sign(e.vx || e.dir * 500);
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-sp * (26 + i * 12), -12 - i * 4);
        ctx.lineTo(-sp * (14 + i * 12), -12 - i * 4);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawBat(ctx, e) {
    ctx.save();
    ctx.translate(e.cx, e.cy);
    const flap = Math.sin(e.t * 13);
    /* wings */
    ctx.fillStyle = '#5b3fa0';
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.quadraticCurveTo(26, -6 - flap * 12, 34, 4 - flap * 10);
      ctx.quadraticCurveTo(24, 6, 8, 6);
      ctx.fill();
      ctx.restore();
    }
    /* body */
    ctx.fillStyle = '#432e7c';
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2); ctx.fill();
    /* ears */
    ctx.beginPath(); ctx.moveTo(-8, -9); ctx.lineTo(-4, -18); ctx.lineTo(-1, -10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8, -9); ctx.lineTo(4, -18); ctx.lineTo(1, -10); ctx.fill();
    /* eyes */
    ctx.fillStyle = '#ff5c5c';
    ctx.beginPath(); ctx.arc(-4, -3, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4, -3, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const a = 1 - p.age / p.life;
      switch (p.type) {
        case 'puff':
          ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * a) + ')';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.7 + a), 0, Math.PI * 2); ctx.fill();
          break;
        case 'spark':
          ctx.fillStyle = p.color;
          ctx.globalAlpha = a;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          ctx.globalAlpha = 1;
          break;
        case 'shard':
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot || 0);
          ctx.globalAlpha = Math.min(1, a * 2);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.fillStyle = 'rgba(255,255,255,0.25)';
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, 4);
          ctx.restore();
          break;
        case 'ember':
          ctx.fillStyle = 'rgba(255,160,60,' + (0.55 * a) + ')';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
          break;
        case 'firework':
          ctx.fillStyle = p.color;
          ctx.globalAlpha = a;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          break;
      }
    }
  }

  drawTexts(ctx) {
    ctx.font = 'bold 27px Arial';
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      const a = 1 - t.age / 1.2;
      ctx.fillStyle = 'rgba(0,0,0,' + (0.6 * a) + ')';
      ctx.fillText(t.txt, t.x + 2, t.y + 2);
      ctx.globalAlpha = a;
      ctx.fillStyle = t.color;
      ctx.fillText(t.txt, t.x, t.y);
      ctx.globalAlpha = 1;
    }
  }

  /* ---------------- HUD & screens ---------------- */

  textSoon(ctx, txt, x, y, size, color, align) {
    ctx.font = 'bold ' + size + 'px Arial';
    ctx.textAlign = align || 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(txt, x + 3, y + 3);
    ctx.fillStyle = color;
    ctx.fillText(txt, x, y);
  }

  drawHUD(ctx) {
    const top = 44;
    this.textSoon(ctx, 'SCORE', 42, top, 26, '#9fd0ff');
    this.textSoon(ctx, String(this.score).padStart(7, '0'), 42, top + 38, 38, '#fff');

    /* coins */
    const coinX = 520;
    ctx.fillStyle = '#ffce31';
    ctx.beginPath(); ctx.ellipse(coinX, top - 2, 12, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e09c00';
    ctx.beginPath(); ctx.ellipse(coinX, top - 2, 7, 10, 0, 0, Math.PI * 2); ctx.fill();
    this.textSoon(ctx, '×' + String(this.coinCount).padStart(2, '0'), coinX + 26, top + 12, 34, '#ffe066');

    /* world */
    this.textSoon(ctx, 'WORLD', 940, top, 26, '#9fd0ff');
    this.textSoon(ctx, this.level ? this.level.world : '', 940, top + 38, 38, '#fff');

    /* time */
    this.textSoon(ctx, 'TIME', 1150, top, 26, '#9fd0ff');
    this.textSoon(ctx, String(Math.max(0, Math.ceil(this.timeLeft))).padStart(3, '0'), 1150, top + 38, 38,
      this.hurry ? '#ff6b6b' : '#fff');

    /* lives */
    const lx = 1450;
    ctx.fillStyle = '#e23b3b';
    ctx.beginPath(); ctx.arc(lx + 12, top - 4, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f5c396';
    ctx.beginPath(); ctx.arc(lx + 12, top + 2, 9, 0, Math.PI * 2); ctx.fill();
    this.textSoon(ctx, '× ' + this.lives, lx + 40, top + 12, 34, '#fff');

    /* level name */
    if (this.level) this.textSoon(ctx, this.level.name, VIEW_W - 42, top + 12, 25, 'rgba(255,255,255,0.75)', 'right');
  }

  drawTitle(ctx) {
    const th = THEMES.day;
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, th.skyTop);
    g.addColorStop(1, th.skyBot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    /* decorative ground */
    ctx.fillStyle = th.ground;
    ctx.fillRect(0, VIEW_H - 190, VIEW_W, 190);
    ctx.fillStyle = th.groundTop;
    ctx.fillRect(0, VIEW_H - 190, VIEW_W, 18);

    /* wandering demo hero */
    const demoX = VIEW_W * 0.24 + Math.sin(this.time * 0.9) * 60;
    const fake = {
      x: demoX, y: VIEW_H - 190 - 60, w: 36, h: 54, h2: 0,
      cx: demoX + 18, bottom: VIEW_H - 190, facing: Math.cos(this.time * 0.9) >= 0 ? 1 : -1,
      onGround: true, vx: 90, vy: 0, invuln: 0, skid: false, big: false, runTime: this.time * 2, animT: this.time
    };
    fake.big = (Math.sin(this.time * 0.35) > 0.55);
    if (fake.big) { fake.h = 84; fake.y = VIEW_H - 190 - 84; }
    this.drawPlayer(ctx, fake, th);

    /* demo goomba & coins */
    const gx = VIEW_W * 0.82 + Math.sin(this.time * 0.6) * 90;
    this.drawGoomba(ctx, { cx: gx, bottom: VIEW_H - 190, t: this.time * 1.8, squashT: 0 });
    for (let i = 0; i < 5; i++) {
      this.drawCoin(ctx, { cx: VIEW_W * 0.45 + i * 90, y: VIEW_H * 0.42 + Math.sin(this.time * 2 + i) * 14, t: this.time + i });
    }

    /* logo */
    const bob = Math.sin(this.time * 2) * 8;
    const cx = VIEW_W / 2;
    const y0 = 235;
    ctx.textAlign = 'center';
    ctx.font = '900 190px Arial';
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillText('MARIO-2', cx + 10, y0 + bob + 12);
    ctx.fillStyle = '#e23b3b';
    ctx.fillText('MARIO-2', cx, y0 + bob);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#7a1b1b';
    ctx.strokeText('MARIO-2', cx, y0 + bob);
    ctx.fillStyle = '#fff';
    ctx.font = '900 46px Arial';
    ctx.fillText('★  F U L L - H D   E D I T I O N  ★', cx, y0 + 78 + bob);

    /* info panel */
    const py2 = y0 + 170;
    ctx.fillStyle = 'rgba(8,12,26,0.55)';
    this.rr(ctx, cx - 430, py2, 860, 300, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 3;
    this.rr(ctx, cx - 430, py2, 860, 300, 26); ctx.stroke();

    ctx.fillStyle = '#ffd76b';
    ctx.font = 'bold 34px Arial';
    ctx.fillText('4 WORLDS · SOUND · POWERS & 1-UPS', cx, py2 + 52);
    ctx.fillStyle = '#cfe0ff';
    ctx.font = '26px Arial';
    ctx.fillText('MOVE: ◄ ► / A D      JUMP: SPACE / W / ▲  (hold = higher)', cx, py2 + 106);
    ctx.fillText('RUN: SHIFT or X      PAUSE: P      SOUND: M      FULLSCREEN: F', cx, py2 + 146);
    ctx.fillText('Stomp goombas! Kick koopa shells! Find secret 1-UP bricks!', cx, py2 + 186);
    if (this.bestScore > 0) {
      ctx.fillStyle = '#ffe066';
      ctx.font = 'bold 28px Arial';
      ctx.fillText('BEST SCORE: ' + this.bestScore, cx, py2 + 234);
    }

    /* prompt */
    if (Math.sin(this.time * 4.2) > -0.25) {
      ctx.fillStyle = '#fff';
      ctx.font = '900 44px Arial';
      ctx.fillText('PRESS  ENTER  TO  PLAY', cx, VIEW_H - 78);
    }
  }

  drawIntro(ctx) {
    ctx.fillStyle = '#081020';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const lv = this.level;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '900 84px Arial';
    ctx.fillText('WORLD ' + (lv ? lv.world : ''), VIEW_W / 2, VIEW_H / 2 - 90);
    ctx.fillStyle = '#9fd0ff';
    ctx.font = '40px Arial';
    ctx.fillText((lv ? lv.name : '') + '   ·   ★  × ' + this.lives, VIEW_W / 2, VIEW_H / 2 + 10);
    ctx.font = '26px Arial';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('Get ready…', VIEW_W / 2, VIEW_H / 2 + 80);
  }

  drawCompleteCard(ctx) {
    ctx.fillStyle = 'rgba(4,8,18,0.82)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    const t = this.stateT;
    const pop = Math.min(1, t * 2.4);
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2 - 60);
    ctx.scale(pop, pop);
    ctx.fillStyle = '#ffe066';
    ctx.font = '900 110px Arial';
    ctx.fillText('COURSE CLEAR!', 0, 0);
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 46px Arial';
    ctx.fillText('FLAG BONUS  + ' + this.flagBonus, VIEW_W / 2, VIEW_H / 2 + 60);
    ctx.fillText('TIME BONUS  + ' + Math.round(this.timeLeft) * 10, VIEW_W / 2, VIEW_H / 2 + 130);
    ctx.fillStyle = '#9fd0ff';
    ctx.font = '30px Arial';
    ctx.fillText('TOTAL SCORE  ' + this.score, VIEW_W / 2, VIEW_H / 2 + 200);
  }

  drawGameOver(ctx) {
    ctx.fillStyle = '#04070f';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6b6b';
    ctx.font = '900 120px Arial';
    ctx.fillText('GAME OVER', VIEW_W / 2, VIEW_H / 2 - 40);
    ctx.fillStyle = '#9fd0ff';
    ctx.font = 'bold 40px Arial';
    ctx.fillText('SCORE  ' + this.score, VIEW_W / 2, VIEW_H / 2 + 50);
    if (this.stateT > 1.2 && Math.sin(this.time * 4) > -0.2) {
      ctx.fillStyle = '#fff';
      ctx.font = '34px Arial';
      ctx.fillText('PRESS  ENTER  TO  CONTINUE', VIEW_W / 2, VIEW_H / 2 + 170);
    }
  }

  drawPause(ctx) {
    ctx.fillStyle = 'rgba(2,6,14,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '900 100px Arial';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2);
    ctx.fillStyle = '#9fd0ff';
    ctx.font = '30px Arial';
    ctx.fillText('Press P to resume · M for sound · F for fullscreen', VIEW_W / 2, VIEW_H / 2 + 70);
  }
}

window.Game = Game;
