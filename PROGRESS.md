# Progress

## Current Status
- Branch: `feature/photo-avatars-heroes-minigame`
- Active stage: Complete (all 3 tasks finished & verified)

## Completed
- Project structure, build system (`assets.mjs`, `local.mjs`, `build.mjs`), tests (`npm test`: 9/9 passing), and server (`server.mjs`, `dist/app.js`, `dist/winter.css`) analyzed.
- Git repository initialized, baseline committed, and `feature/photo-avatars-heroes-minigame` branch checked out.
- **Task 1 (Photo Avatars)** — committed (`554b29b`).
- **Task 2 (Hero Characters & Animations)** — committed (`4d0f062`).
- **Task 3 (Mini-game "Мешок с именами")**:
  - Created `dist/minigame.js` with `mountMiniGame` canvas engine (`requestAnimationFrame` delta-time loop, `devicePixelRatio` scaling, Y-depth sorting, snowy forest + lantern flicker + parallax snow + vignette).
  - Implemented full gameplay: collectible glowing envelopes/gifts, delivery to Santa's sack with bounce/sparkle/combo/score popups, 60s timer, rising difficulty, rolling snowballs (jumpable with parabolic arc & landing puff), snowdrifts (slowdown), telegraphed falling icicles, 3 lives with blink/shake, and 4 power-ups (`⚡` speed, `🧲` magnet, `×2` double points, `⏱` +10s).
  - Integrated wandering NPC room members using the 8 hero sprites, Start screen with hero switcher, Pause (`Esc`/`P` and tab `visibilitychange`), Game Over with `localStorage` best score, WebAudio synthesized SFX with mute toggle (unlocked on user gesture), keyboard + touch D-pad/Jump/Interact controls, and full `destroy()` cleanup on modal close/reopen.
  - Preserved Secret Santa envelope draw flow (`✦`, `❄`, `☾` -> `/openassignment` -> target reveal).
  - Localized all new mini-game UI strings across `ru`, `kk`, `en`.
  - Verified with `npm test` (9/9), `npm run build`, and headless Chrome (desktop & mobile, 0 console errors).

## In Progress
- None.

## Remaining
- None.

## Decisions
- Files served by the app live in `dist/` and must be registered in `assets.mjs` (used by both `local.mjs` and `build.mjs`).
- `server.mjs` `safeAvatar` allowlist will be extended to accept both the 10 new avatar IDs and legacy emojis for backward compatibility.
