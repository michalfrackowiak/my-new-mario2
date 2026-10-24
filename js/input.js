'use strict';

/* =========================================================
   MARIO-2 — Keyboard input with coyote/jump buffering
   ========================================================= */

const JUMP_CODES = ['Space', 'ArrowUp', 'KeyW'];
const CONFIRM_CODES = ['Enter', 'NumpadEnter', 'Space'];
const PREVENT = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];

class Input {
  constructor() {
    this.keys = new Set();
    this.confirm = false;
    this.jumpBuf = 0;

    window.addEventListener('keydown', (e) => {
      if (PREVENT.includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (CONFIRM_CODES.includes(e.code)) this.confirm = true;
        if (JUMP_CODES.includes(e.code)) this.jumpBuf = 0.13;
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  update(dt) {
    if (this.jumpBuf > 0) this.jumpBuf = Math.max(0, this.jumpBuf - dt);
  }

  endFrame() { this.confirm = false; }

  down(c) { return this.keys.has(c); }

  left()  { return this.down('ArrowLeft') || this.down('KeyA'); }
  right() { return this.down('ArrowRight') || this.down('KeyD'); }
  run()   { return this.down('ShiftLeft') || this.down('ShiftRight') || this.down('KeyX'); }
  jumpHeld() { return this.down('Space') || this.down('ArrowUp') || this.down('KeyW'); }

  takeJumpBuffer() {
    if (this.jumpBuf > 0) { this.jumpBuf = 0; return true; }
    return false;
  }

  consumeConfirm() {
    if (this.confirm) { this.confirm = false; return true; }
    return false;
  }
}

window.Input = Input;
