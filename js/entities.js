'use strict';

/* =========================================================
   MARIO-2 — Entities: player, enemies, items, platforms
   ========================================================= */

const PHYS = {
  walk: 260, run: 430,
  accelG: 2300, accelA: 1500,
  fricG: 2100, fricA: 200,
  skidDecel: 5200,
  grav: 2650, gravHold: 1200,
  jump: 930, maxFall: 1250,
  coyote: 0.09, jumpBuf: 0.13,
  jumpCut: 0.42,
  bounce: 500, bounceHold: 760,
  spring: 1330
};

class Entity {
  constructor(x, y, w, h) {
    this.x = x; this.y = y; this.w = w; this.h = h;
    this.vx = 0; this.vy = 0;
    this.px = x; this.py = y;
    this.dead = false;
  }
  get cx() { return this.x + this.w / 2; }
  get bottom() { return this.y + this.h; }
  overlaps(o) {
    return this.x < o.x + o.w && this.x + this.w > o.x &&
           this.y < o.y + o.h && this.y + this.h > o.y;
  }
}

/* =========================================================
   Player
   ========================================================= */
class Player extends Entity {
  constructor(x, y) {
    super(x, y - 54, 36, 54);
    this.big = false;
    this.facing = 1;
    this.onGround = false;
    this.runTime = 0;
    this.animT = 0;
    this.coyote = 0;
    this.invuln = 0;
    this.growT = 0;      // >0 while grow/shrink animation plays
    this.skid = false;
    this.stompChain = 0;
    this.justLanded = 0;
  }

  respawn(x, y) {
    this.x = x; this.px = x;
    this.w = 36; this.big = false;
    this.h = 54; this.y = y - 54; this.py = this.y;
    this.vx = 0; this.vy = 0;
    this.facing = 1; this.onGround = false;
    this.coyote = 0; this.invuln = 2.0;
    this.growT = 0; this.stompChain = 0;
    this.cutDone = false;
  }

  setSize(big, game) {
    const bottom = this.bottom;
    this.big = big;
    const nh = big ? 84 : 54;
    this.y = bottom - nh;
    this.h = nh;
    if (game) this.growT = 0.5;
  }

  update(dt, game) {
    const inp = game.input;
    const t = game.time;
    this.animT = t;
    this.px = this.x; this.py = this.y;

    /* grow/shrink freeze */
    if (this.growT > 0) { this.growT -= dt; }

    const dir = (inp.right() ? 1 : 0) - (inp.left() ? 1 : 0);
    const wantRun = inp.run();
    const maxSpd = wantRun ? PHYS.run : PHYS.walk;

    if (dir !== 0) {
      this.facing = dir;
      const accel = this.onGround ? PHYS.accelG : PHYS.accelA;
      /* skid: pressing opposite direction of movement */
      if (this.onGround && dir * this.vx < -40) {
        this.vx += dir * PHYS.skidDecel * dt;
      this.skid = true;
      } else {
        this.skid = false;
        this.vx += dir * accel * dt;
      }
      if (Math.abs(this.vx) > maxSpd) this.vx = maxSpd * Math.sign(this.vx);
    } else {
      this.skid = false;
      const fric = this.onGround ? PHYS.fricG : PHYS.fricA;
      if (Math.abs(this.vx) <= fric * dt) this.vx = 0;
      else this.vx -= fric * dt * Math.sign(this.vx);
    }

    /* gravity + variable jump */
    let g = PHYS.grav;
    if (this.vy < 0 && inp.jumpHeld()) g = PHYS.gravHold;
    this.vy += g * dt;
    if (this.vy > PHYS.maxFall) this.vy = PHYS.maxFall;

    /* jump: coyote + buffered */
    if (this.onGround) this.coyote = PHYS.coyote;
    else this.coyote -= dt;
    if (inp.takeJumpBuffer() && this.coyote > 0) {
      this.vy = -PHYS.jump;
      this.cutDone = false;
      this.jumpActive = true;
      this.coyote = 0;
      game.audio.sfxJump();
      game.dust(this.cx, this.bottom, 4);
    }
    /* jump cut — only for player-initiated jumps, never for springs/bounces */
    if (!inp.jumpHeld() && this.jumpActive) {
      if (this.vy < -220) { this.vy *= PHYS.jumpCut; this.jumpActive = false; }
      if (this.vy >= 0) this.jumpActive = false;
    }

    /* animation phase */
    if (this.onGround) {
      if (Math.abs(this.vx) > 20) this.runTime += dt * (1.6 + Math.abs(this.vx) / 260);
      else this.runTime = 0;
    }

    const wasGround = this.onGround;
    if (this.onGround) this.jumpActive = false;
    game.moveEntity(this, dt, game.level, true);
    if (!wasGround && this.onGround) {
      this.justLanded = 0.25;
      this.stompChain = 0;
      if (this.py + this.h > this.y + this.h + 1) game.dust(this.cx, this.bottom, 5);
      if (Math.abs(this.vx) > 320) game.dust(this.cx, this.bottom, 3);
    }
    if (this.justLanded > 0) this.justLanded -= dt;

    if (this.invuln > 0) this.invuln -= dt;

    if (this.x < 0) { this.x = 0; this.vx = 0; }
    const maxX = game.level.width * TILE - this.w;
    if (this.x > maxX) { this.x = maxX; this.vx = 0; }
  }
}

/* =========================================================
   Enemies
   ========================================================= */
class Enemy extends Entity {
  constructor(type, x, y) {
    super(x - 20, y - 42, 40, 42);
    this.type = type;
    this.dir = -1;           /* -1 left, 1 right */
    this.squashT = 0;
    this.t = Math.random() * 10;
    this.active = false;
  }

  update(dt, game) {
    this.t += dt;
    this.px = this.x; this.py = this.y;

    if (this.type === 'bat') {
      /* sinusoid flyer */
      const ax = this.homeX !== undefined ? this.homeX : this.x;
      const ay = this.homeY !== undefined ? this.homeY : this.y;
      this.x += Math.sin(this.t * 1.1) * 55 * dt * 6;
      this.y = ay + Math.sin(this.t * 2.0) * 52;
      this.vx = Math.cos(this.t * 1.1) * 55 * 6;
      return;
    }

    let spd;
    if (this.type === 'goomba') spd = 62;
    else spd = 80; /* koopa */

    if (this.state === 'shell') {
      spd = 0;
      this.reviveT -= dt;
      if (this.reviveT <= 0) { this.state = 'walk'; }
    } else if (this.state === 'slide') {
      spd = 500;
    }

    this.vx = this.dir * spd;
    this.vy += PHYS.grav * dt;
    if (this.vy > PHYS.maxFall) this.vy = PHYS.maxFall;

    game.moveEntity(this, dt, game.level, false);

    /* koopa turns at ledges while walking */
    if (this.type === 'koopa' && (this.state === 'walk' || !this.state) && this.onGround) {
      const aheadX = this.dir > 0 ? this.x + this.w + 4 : this.x - 4;
      const col = Math.floor(aheadX / TILE);
      const rowBelow = Math.floor((this.bottom + 4) / TILE);
      if (!game.solidAt(col, rowBelow)) {
        this.dir *= -1;
        this.x = this.px; /* undo slight overstep */
      }
    }

    if (this.squashT > 0) {
      this.squashT -= dt;
      if (this.squashT <= 0) this.dead = true;
    }

    if (this.y > ROWS * TILE + 300) this.dead = true;
    if (this.state === 'slide') {
      /* shells die in pits / are removed far behind camera */
      if (this.y > ROWS * TILE + 300) this.dead = true;
    }
  }

  stomp(game) {
    if (this.type === 'bat') {
      this.dead = true;
      return 'bat';
    }
    if (this.type === 'goomba') {
      this.squashT = 0.5;
      return 'goomba';
    }
    if (this.state === 'slide') { this.state = 'shell'; this.reviveT = 7; this.vx = 0; return 'shellStop'; }
    if (this.state === 'shell') { this.state = 'slide'; this.reviveT = 0; return 'kick'; }
    this.state = 'shell';
    this.reviveT = 7;
    return 'shell';
  }
}

/* =========================================================
   Items
   ========================================================= */
class Mushroom extends Entity {
  constructor(x, y, kind) {
    /* kind: 'mushroom' | 'oneup' — x,y is the CENTER of the source block */
    super(x - 20, y - 20, 40, 40);
    this.kind = kind || 'mushroom';
    this.riseFrom = y - 50;    /* final resting center y */
    this.rising = true;
    this.dir = 1;
    this.t = 0;
  }

  update(dt, game) {
    this.t += dt;
    this.px = this.x; this.py = this.y;
    if (this.rising) {
      this.y -= 42 * dt;
      if (this.y <= this.riseFrom) { this.y = this.riseFrom; this.rising = false; }
      return;
    }
    this.vx = this.dir * 110;
    this.vy += PHYS.grav * dt;
    if (this.vy > PHYS.maxFall) this.vy = PHYS.maxFall;
    game.moveEntity(this, dt, game.level, false);
    /* bounce off walls */
    if (Math.abs(this.x - this.px) < 0.01 && Math.abs(this.vx) > 1) this.dir *= -1;
    if (this.y > ROWS * TILE + 300) this.dead = true;
  }
}

/* Coin sitting in the world */
class Coin extends Entity {
  constructor(x, y) {
    super(x - 15, y - 20, 30, 40);
    this.t = Math.random() * 6.28;
    this.baseY = this.y;
  }
  update(dt, game) { this.t += dt; }
}

/* Coin popped from a '?' block */
class CoinPop extends Entity {
  constructor(x, y) {
    super(x - 16, y - 32, 32, 32);
    this.age = 0;
  }
  update(dt, game) {
    this.age += dt;
    this.y -= 210 * dt * Math.max(0.2, 1 - this.age);
    if (this.age > 0.55) this.dead = true;
  }
}

/* Semantic flag pole */
class Flag extends Entity {
  constructor(x) {
    super(x - 6, 2 * TILE, 12, 14 * TILE);
    this.x = x - 6;
    this.flagY = 2.6 * TILE;   /* flag position along pole */
    this.slide = false;
    this.done = false;
  }
  update(dt, game) {
    if (this.slide) {
      this.flagY += 190 * dt;
      if (this.flagY > 14.2 * TILE) { this.flagY = 14.2 * TILE; this.done = true; }
    }
  }
}

/* =========================================================
   Moving platform
   ========================================================= */
class Mover extends Entity {
  constructor(spec) {
    super(spec.x0, spec.y0 - 14, spec.w, 22);
    this.ax = spec.x0; this.ay = spec.y0 - 14;
    this.bx = spec.x1; this.by = spec.y1 - 14;
    this.dir = spec.dir;
    this.speed = spec.speed;
    this.t = Math.random() * 1.0;
    this.forward = true;
    this.dx = 0; this.dy = 0;
  }

  update(dt, game) {
    this.t += dt;
    this.px = this.x; this.py = this.y;
    const dist = this.dir === 'v'
      ? Math.max(1, this.by - this.ay)
      : Math.max(1, this.bx - this.ax);
    const phase = Math.abs(Math.sin((this.t * this.speed) / dist * 1.0));
    if (this.dir === 'v') this.y = this.ay + (this.by - this.ay) * phase;
    else this.x = this.ax + (this.bx - this.ax) * phase;
    this.dx = this.x - this.px;
    this.dy = this.y - this.py;
  }
}
