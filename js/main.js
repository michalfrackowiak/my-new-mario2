'use strict';

/* =========================================================
   MARIO-2 — Boot & main loop
   Canvas is a fixed 1920 x 1080 (Full HD) surface, scaled
   to the window with letterboxing. Press F for fullscreen.
   ========================================================= */

(function () {
  const canvas = document.getElementById('game');
  const bar = document.getElementById('bar');
  const fsBtn = document.getElementById('fsBtn');
  const muteBtn = document.getElementById('muteBtn');

  const input = new Input();
  const audio = new AudioEngine();
  const game = new Game(canvas, input, audio);
  window.__game = game; /* debug/testing handle */
  window.__input = input;

  /* fit canvas to window, keep 16:9 */
  function fit() {
    const chrome = bar.offsetHeight + 28;
    const s = Math.min((window.innerWidth - 20) / 1920, (window.innerHeight - chrome) / 1080);
    canvas.style.width = Math.floor(1920 * s) + 'px';
    canvas.style.height = Math.floor(1080 * s) + 'px';
  }
  window.addEventListener('resize', fit);
  fit();

  /* fullscreen */
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  }
  fsBtn.addEventListener('click', toggleFullscreen);

  /* mute */
  function toggleMute() {
    const on = audio.toggleMute();
    muteBtn.textContent = on ? '🔊 Sound: On (M)' : '🔇 Sound: Off (M)';
  }
  muteBtn.addEventListener('click', () => { audio.ensure(); toggleMute(); });

  /* global hotkeys */
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    audio.ensure(); /* first gesture unlocks WebAudio */
    switch (e.code) {
      case 'KeyM': toggleMute(); break;
      case 'KeyF': toggleFullscreen(); break;
      case 'KeyP':
      case 'Escape':
        if (game.state === 'play') {
          game.paused = !game.paused;
          if (game.paused) audio.pauseMusic(); else audio.resumeMusic();
        }
        break;
      case 'KeyR':
        if (game.state === 'play' && !game.paused) {
          game.loadLevel(game.levelIndex);
          game.setState('intro');
        }
        break;
    }
  });
  window.addEventListener('pointerdown', () => audio.ensure());

  /* auto-pause when tab is hidden */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'play' && !game.paused) {
      game.paused = true;
      audio.pauseMusic();
    }
  });

  /* main loop */
  let last = performance.now();
  function loop(t) {
    const dt = Math.min(0.033, (t - last) / 1000);
    last = t;
    input.update(dt);
    game.frame(dt);
    audio.tick();
    input.endFrame();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
