# MARIO-2

MARIO-2 is a browser-based 2D platform game built with vanilla JavaScript, HTML5 Canvas, and the Web Audio API. The game draws its visuals and synthesizes its music and sound effects at runtime; it has no external assets, third-party dependencies, or build step.

## Play

Open `index.html` in a modern browser, or serve the project directory locally:

```bash
python -m http.server 8000
```

Then visit [http://localhost:8000](http://localhost:8000). The game uses a 1920 × 1080 internal canvas and scales it to fit the browser window. Audio starts after the first keypress or click, in accordance with browser autoplay policies.

## Controls

| Action | Controls |
| --- | --- |
| Move | Left/Right Arrow or A/D |
| Jump (hold for a higher jump) | Space, W, or Up Arrow |
| Run | Shift or X |
| Pause/resume | P or Esc |
| Toggle sound | M |
| Toggle fullscreen | F |
| Restart current level | R |
| Start or confirm | Enter |

## Gameplay

The game includes four levels: Sunny Hills, Neon City Nights, Crystal Caverns, and Castle Inferno. Each has a distinct visual theme, hazards, obstacles, and background scenery. Gameplay includes goombas, koopas and bats; coins and item blocks; mushrooms, hidden 1-UP blocks, and extra lives awarded for every 100 coins; moving platforms, springs, spikes, and lava. Reach each level's flagpole to advance, and complete all four levels to win.

The HUD tracks score, coins, world, remaining time, and lives. The timer switches the music to a faster version when fewer than 100 seconds remain. The game saves the best score in browser `localStorage`.

## Project structure

```text
├── index.html       # Page shell and script loading
├── style.css        # Page and game layout
└── js/
    ├── audio.js     # Synthesized music and sound effects
    ├── levels.js    # Tile system, themes, and level definitions
    ├── entities.js  # Player, enemies, items, and moving platforms
    ├── game.js      # Game states, physics, interactions, and rendering
    ├── input.js     # Keyboard input and jump buffering
    └── main.js      # Initialization, scaling, fullscreen, and game loop
```

## Development and tests

There is no build process or dependency installation: edit the source files and reload the page to try changes. The repository does not include an automated test suite; test gameplay manually in a modern browser.
