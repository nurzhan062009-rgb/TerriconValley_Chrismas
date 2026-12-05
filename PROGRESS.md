# Progress

## Current Status
- Branch: `feature/photo-avatars-heroes-minigame`
- Active stage: Task 2 — Hero Characters & Animations

## Completed
- Project structure, build system (`assets.mjs`, `local.mjs`, `build.mjs`), tests (`npm test`: 9/9 passing), and server (`server.mjs`, `dist/app.js`, `dist/winter.css`) analyzed.
- Git repository initialized, baseline committed, and `feature/photo-avatars-heroes-minigame` branch checked out.
- **Task 1 (Photo Avatars)**:
  - Extracted 10 circular & die-cut photo sticker avatars from `avatars-sheet.png` into `dist/assets/avatars/<id>-{128,256,512}.webp` and `<id>-diecut-256.webp` (`ded-moroz`, `snegurochka`, `wolf`, `hare`, `girl-pink`, `big-ear`, `bear`, `crocodile`, `old-man`, `cat`).
  - Created single source of truth `dist/avatars.js` with i18n labels (`ru`, `kk`, `en`), legacy emoji fallback mapping (`LEGACY_AVATAR_MAP`), `renderAvatarHtml`, and `renderAvatarPickerHtml`.
  - Registered all avatar assets and `/avatars.js` in `assets.mjs`; updated `safeAvatar` in `server.mjs`.
  - Updated registration modal, header profile button, personal cabinet, edit profile modal, room participants, target heading, draw result, and reveal card in `dist/app.js` and `dist/winter.css`.
  - Verified with `npm test` (9/9), `npm run build`, and headless Chrome (desktop 1280x800 + mobile 390x844, 0 console errors, 0 overflow).

## In Progress
- Task 2: Expanding hero roster to 8+ heroes + procedural/sprite animation system + updating `Выбери героя` modal.

## Remaining
- Task 3: Upgrade mini-game `Мешок с именами` into full canvas-based mini-game with gameplay, hazards, power-ups, NPCs, audio, touch/keyboard controls, and clean lifecycle.
- Final verification & browser checks.

## Decisions
- Files served by the app live in `dist/` and must be registered in `assets.mjs` (used by both `local.mjs` and `build.mjs`).
- `server.mjs` `safeAvatar` allowlist will be extended to accept both the 10 new avatar IDs and legacy emojis for backward compatibility.
