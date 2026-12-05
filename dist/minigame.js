import { HEROES, resolveHeroIndex, heroName, computeHeroPose, drawHeroOnCanvas } from '/heroes.js';

const BEST_SCORE_KEY = 'podyolkoy.minigame.best.v1';

const TEXTS = {
  ru: {
    player: 'Игрок',
    controlsHint: 'WASD или стрелки — ходить · Пробел — прыжок · E — положить в мешок · P/Esc — пауза',
    startTitle: 'Собери имена для мешка Санты!',
    startDesc: 'Собирай светящиеся конверты на поляне и относи их в красный мешок справа. Перепрыгивай снежки (Пробел), избегай сосулек и сугробов!',
    startBtn: 'Начать игру',
    chooseHero: 'Герой:',
    score: 'Очки',
    best: 'Рекорд',
    time: 'Время',
    combo: 'Комбо',
    carrying: 'В руках',
    pausedTitle: 'Пауза',
    resumeBtn: 'Продолжить',
    restartBtn: 'Заново',
    gameOverTitle: 'Время вышло!',
    newRecord: 'Новый рекорд!',
    playAgainBtn: 'Играть снова',
    openBagBtn: 'Вытянуть конверт',
    closeBtn: 'Закрыть',
    nearDeliver: 'Рядом с мешком! Нажми E или коснись мешка',
    nearOpen: 'Мешок готов! Нажми E или кнопку «Вытянуть конверт»',
    muteOn: 'Звук выкл',
    muteOff: 'Звук вкл',
    pauseBtn: 'Пауза',
    actBtn: 'В мешок (E)',
    jumpBtn: 'Прыжок'
  },
  kk: {
    player: 'Ойыншы',
    controlsHint: 'WASD немесе бағыттар — жүру · Бос орын — секіру · E — қапқа салу · P/Esc — кідіріс',
    startTitle: 'Аяз Ата қабына хаттар жина!',
    startDesc: 'Алаңқайдан жарқыраған хаттарды жинап, оң жақтағы қызыл қапқа апар. Қар кесектерінен секір, мұз сүңгілерінен сақтан!',
    startBtn: 'Ойынды бастау',
    chooseHero: 'Кейіпкер:',
    score: 'Ұпай',
    best: 'Рекорд',
    time: 'Уақыт',
    combo: 'Комбо',
    carrying: 'Қолда',
    pausedTitle: 'Кідіріс',
    resumeBtn: 'Жалғастыру',
    restartBtn: 'Қайта бастау',
    gameOverTitle: 'Уақыт бітті!',
    newRecord: 'Жаңа рекорд!',
    playAgainBtn: 'Қайта ойнау',
    openBagBtn: 'Конверт алу',
    closeBtn: 'Жабу',
    nearDeliver: 'Қап жанында! E бас немесе қапты түрт',
    nearOpen: 'Қап дайын! E бас немесе «Конверт алу» түймесін бас',
    muteOn: 'Дыбыс өшірулі',
    muteOff: 'Дыбыс қосулы',
    pauseBtn: 'Кідіріс',
    actBtn: 'Қапқа (E)',
    jumpBtn: 'Секіру'
  },
  en: {
    player: 'Player',
    controlsHint: 'WASD or arrows to move · Space to jump · E to drop in bag · P/Esc to pause',
    startTitle: 'Gather Name Tags for Santa’s Bag!',
    startDesc: 'Collect glowing envelopes around the clearing and deliver them to the red bag on the right. Jump over snowballs (Space) and dodge falling icicles!',
    startBtn: 'Start game',
    chooseHero: 'Hero:',
    score: 'Score',
    best: 'Best',
    time: 'Time',
    combo: 'Combo',
    carrying: 'Carrying',
    pausedTitle: 'Paused',
    resumeBtn: 'Resume',
    restartBtn: 'Restart',
    gameOverTitle: 'Time’s up!',
    newRecord: 'New best score!',
    playAgainBtn: 'Play again',
    openBagBtn: 'Draw envelope',
    closeBtn: 'Close',
    nearDeliver: 'Near the bag! Press E or tap the bag',
    nearOpen: 'Bag ready! Press E or "Draw envelope"',
    muteOn: 'Sound off',
    muteOff: 'Sound on',
    pauseBtn: 'Pause',
    actBtn: 'Drop (E)',
    jumpBtn: 'Jump'
  }
};

function loadBestScore() {
  try { return Math.max(0, Number(localStorage.getItem(BEST_SCORE_KEY)) || 0); }
  catch { return 0; }
}

function saveBestScore(score) {
  try { localStorage.setItem(BEST_SCORE_KEY, String(score)); } catch { /* optional */ }
}

class TinyAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  unlock() {
    if (this.muted) return;
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }
  tone(freq, dur = 0.09, type = 'sine', vol = 0.08, slideTo = null) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }
  pickup() { this.tone(587, 0.08, 'triangle', 0.09, 880); }
  deliver() {
    this.tone(523, 0.09, 'triangle', 0.09);
    setTimeout(() => this.tone(659, 0.1, 'triangle', 0.09), 55);
    setTimeout(() => this.tone(784, 0.14, 'triangle', 0.09), 110);
  }
  jump() { this.tone(240, 0.11, 'sine', 0.06, 420); }
  hit() { this.tone(160, 0.18, 'sawtooth', 0.08, 70); }
  powerup() { this.tone(440, 0.14, 'sine', 0.08, 990); }
  gameover() {
    this.tone(440, 0.14, 'triangle', 0.08);
    setTimeout(() => this.tone(349, 0.16, 'triangle', 0.08), 130);
    setTimeout(() => this.tone(294, 0.24, 'triangle', 0.08), 270);
  }
  destroy() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export function mountMiniGame({
  container,
  playerName,
  initialHero = 0,
  npcs = [],
  lang = 'ru',
  reducedMotion = false,
  onHeroChange,
  onOpenBag,
  onClose
}) {
  const t = TEXTS[lang] || TEXTS.ru;
  const ac = new AbortController();
  const { signal } = ac;
  const audio = new TinyAudio();

  let heroIdx = resolveHeroIndex(initialHero);
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let score = 0;
  let bestScore = loadBestScore();
  let isNewRecord = false;
  let timeLeft = 60;
  let elapsed = 0;
  let lives = 3;
  let combo = 1;
  let comboTimer = 0;
  let carrying = 0;
  const maxCarry = 4;

  // Player state (normalized 0..1000 x, 0..560 y logical world)
  const W = 960;
  const H = 540;
  const BAG = { x: 830, y: 430, r: 58, bounce: 0 };
  const player = {
    x: 170, y: 410, vx: 0, vy: 0,
    z: 0, vz: 0, facing: 1, dir: 'down',
    walkTime: 0, hitTimer: 0, invuln: 0, celebrate: 0,
    speedBoost: 0, magnet: 0, doublePts: 0
  };

  // World entities
  let tokens = [];
  let snowballs = [];
  let icicles = [];
  let powerups = [];
  let drifts = [];
  let particles = [];
  let popups = [];
  let footprints = [];
  let snowflakes = [];
  let npcActors = [];
  let shakeTimer = 0;
  let spawnTokenTimer = 0.6;
  let spawnBallTimer = 2.6;
  let spawnIcicleTimer = 4.2;
  let spawnPowerTimer = 7.5;
  let distWalked = 0;
  let leftFoot = false;

  // Input
  const heldKeys = new Map();
  const pressedDir = d => Array.from(heldKeys.values()).includes(d);

  // Load images
  const images = new Map();
  const loadImg = src => {
    if (images.has(src)) return images.get(src);
    const img = new Image();
    img.src = src;
    images.set(src, img);
    return img;
  };
  const bgImg = loadImg('/lobby-forest.webp');
  const bagImg = loadImg('/lobby-bag.webp');
  HEROES.forEach(h => loadImg(h.image));

  // Build DOM inside container
  container.innerHTML = `
    <div class="mg-shell">
      <div class="mg-hud">
        <div class="mg-stats">
          <span class="mg-pill" data-hud="lives" aria-label="Lives">❤️❤️❤️</span>
          <span class="mg-pill">${t.score}: <strong data-hud="score">0</strong></span>
          <span class="mg-pill">${t.time}: <strong data-hud="time">60</strong>s</span>
          <span class="mg-pill">${t.carrying}: <strong data-hud="carry">0/${maxCarry}</strong></span>
          <span class="mg-pill mg-combo" data-hud="combo" hidden>×1</span>
        </div>
        <div class="mg-hud-actions">
          <button type="button" class="mg-icon-btn" data-mg="mute" aria-label="${t.muteOff}" title="${t.muteOff}">🔊</button>
          <button type="button" class="mg-icon-btn" data-mg="pause" aria-label="${t.pauseBtn}" title="${t.pauseBtn}">⏸</button>
          <button type="button" class="button secondary mg-open-bag-top" data-mg="open-bag">${t.openBagBtn}</button>
        </div>
      </div>
      <div class="mg-stage">
        <canvas class="mg-canvas" tabindex="0" aria-label="${t.startTitle}"></canvas>
        <div class="mg-overlay" data-overlay="start">
          <div class="mg-card">
            <h3>${t.startTitle}</h3>
            <p>${t.startDesc}</p>
            <div class="mg-hero-switch">
              <span>${t.chooseHero}</span>
              <button type="button" class="mg-icon-btn" data-mg="prev-hero" aria-label="Previous hero">‹</button>
              <strong data-mg="hero-name">${heroName(heroIdx, lang)}</strong>
              <button type="button" class="mg-icon-btn" data-mg="next-hero" aria-label="Next hero">›</button>
            </div>
            <p class="mg-best-line">${t.best}: <strong data-hud="best">${bestScore}</strong></p>
            <div class="button-row">
              <button type="button" class="button primary" data-mg="start">${t.startBtn}</button>
              <button type="button" class="button secondary" data-mg="open-bag">${t.openBagBtn}</button>
            </div>
          </div>
        </div>
        <div class="mg-overlay" data-overlay="paused" hidden>
          <div class="mg-card">
            <h3>${t.pausedTitle}</h3>
            <div class="button-row">
              <button type="button" class="button primary" data-mg="resume">${t.resumeBtn}</button>
              <button type="button" class="button secondary" data-mg="restart">${t.restartBtn}</button>
            </div>
          </div>
        </div>
        <div class="mg-overlay" data-overlay="gameover" hidden>
          <div class="mg-card">
            <h3>${t.gameOverTitle}</h3>
            <p class="mg-final-score">${t.score}: <strong data-hud="final-score">0</strong> · ${t.best}: <strong data-hud="final-best">${bestScore}</strong></p>
            <p class="mg-record-badge" data-hud="new-record" hidden>★ ${t.newRecord}</p>
            <div class="button-row">
              <button type="button" class="button primary" data-mg="restart">${t.playAgainBtn}</button>
              <button type="button" class="button secondary" data-mg="open-bag">${t.openBagBtn}</button>
              <button type="button" class="button secondary" data-mg="close">${t.closeBtn}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="draw-controls">
        <p class="draw-instruction" role="status" data-hud="hint">${t.player}: ${playerName}. ${t.controlsHint}</p>
        <div class="draw-pad" aria-label="Controls">
          <button type="button" data-direction="left" aria-label="Left">←</button>
          <button type="button" data-direction="up" aria-label="Up">↑</button>
          <button type="button" data-direction="down" aria-label="Down">↓</button>
          <button type="button" data-direction="right" aria-label="Right">→</button>
          <button type="button" data-direction="jump" aria-label="${t.jumpBtn}">${t.jumpBtn}</button>
          <button type="button" data-mg="interact" class="mg-interact-btn" aria-label="${t.actBtn}">${t.actBtn}</button>
        </div>
      </div>
    </div>
  `;

  const canvas = container.querySelector('.mg-canvas');
  const ctx = canvas.getContext('2d');
  const stageEl = container.querySelector('.mg-stage');
  const hudScore = container.querySelector('[data-hud="score"]');
  const hudTime = container.querySelector('[data-hud="time"]');
  const hudLives = container.querySelector('[data-hud="lives"]');
  const hudCarry = container.querySelector('[data-hud="carry"]');
  const hudCombo = container.querySelector('[data-hud="combo"]');
  const hudHint = container.querySelector('[data-hud="hint"]');
  const hudBest = container.querySelector('[data-hud="best"]');
  const hudFinalScore = container.querySelector('[data-hud="final-score"]');
  const hudFinalBest = container.querySelector('[data-hud="final-best"]');
  const hudNewRecord = container.querySelector('[data-hud="new-record"]');
  const heroLabelEl = container.querySelector('[data-mg="hero-name"]');
  const muteBtn = container.querySelector('[data-mg="mute"]');
  const overlays = {
    start: container.querySelector('[data-overlay="start"]'),
    paused: container.querySelector('[data-overlay="paused"]'),
    gameover: container.querySelector('[data-overlay="gameover"]')
  };

  function syncOverlays() {
    overlays.start.hidden = state !== 'start';
    overlays.paused.hidden = state !== 'paused';
    overlays.gameover.hidden = state !== 'gameover';
  }

  function initAmbient() {
    snowflakes = Array.from({ length: reducedMotion ? 16 : 65 }, (_, i) => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 1 + (i % 3) * 0.9,
      speed: 22 + (i % 4) * 14,
      drift: (i % 2 ? 1 : -1) * (8 + (i % 5) * 3),
      alpha: 0.35 + (i % 4) * 0.14
    }));
    drifts = [
      { x: 350, y: 375, rx: 46, ry: 17 },
      { x: 615, y: 455, rx: 54, ry: 19 }
    ];
    npcActors = npcs.slice(0, 5).map((person, i) => ({
      name: person.name,
      hero: (heroIdx + i + 1) % HEROES.length,
      x: 110 + i * 135,
      y: 300 + (i % 2) * 34,
      tx: 110 + i * 135,
      ty: 300 + (i % 2) * 34,
      facing: i % 2 ? -1 : 1,
      wait: 1 + i * 0.7,
      walkTime: 0,
      state: 'idle'
    }));
  }

  function resetRound() {
    score = 0;
    timeLeft = 60;
    elapsed = 0;
    lives = 3;
    combo = 1;
    comboTimer = 0;
    carrying = 0;
    isNewRecord = false;
    Object.assign(player, {
      x: 170, y: 410, vx: 0, vy: 0, z: 0, vz: 0,
      facing: 1, dir: 'down', walkTime: 0, hitTimer: 0,
      invuln: 0, celebrate: 0, speedBoost: 0, magnet: 0, doublePts: 0
    });
    tokens = [];
    snowballs = [];
    icicles = [];
    powerups = [];
    particles = [];
    popups = [];
    footprints = [];
    shakeTimer = 0;
    spawnTokenTimer = 0.2;
    spawnBallTimer = 2.4;
    spawnIcicleTimer = 4.0;
    spawnPowerTimer = 6.5;
    for (let i = 0; i < 4; i++) spawnToken();
    syncHud();
  }

  function spawnToken() {
    if (tokens.length >= 7) return;
    tokens.push({
      x: 90 + Math.random() * 640,
      y: 315 + Math.random() * 175,
      phase: Math.random() * Math.PI * 2,
      kind: Math.random() < 0.25 ? 'gift' : 'letter'
    });
  }

  function spawnSnowball() {
    const fromRight = Math.random() < 0.75;
    const speed = 135 + Math.min(140, elapsed * 2.2) + Math.random() * 45;
    snowballs.push({
      x: fromRight ? W + 30 : -30,
      y: 325 + Math.random() * 170,
      vx: fromRight ? -speed : speed,
      r: 15 + Math.random() * 5,
      rot: 0
    });
  }

  function spawnIcicle() {
    icicles.push({
      x: 100 + Math.random() * 660,
      y: 325 + Math.random() * 170,
      dropY: -30,
      warn: 1.05,
      falling: false,
      done: false
    });
  }

  function spawnPowerup() {
    if (powerups.length >= 2) return;
    const kinds = ['speed', 'magnet', 'double', 'time'];
    powerups.push({
      x: 120 + Math.random() * 600,
      y: 325 + Math.random() * 165,
      kind: kinds[Math.floor(Math.random() * kinds.length)],
      phase: Math.random() * Math.PI * 2,
      ttl: 12
    });
  }

  function addPopup(x, y, text, color = '#ffe08a') {
    popups.push({ x, y, text, color, life: 1.05 });
  }

  function burst(x, y, color = '#ffd97d', count = 14) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const sp = 45 + Math.random() * 110;
      particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 35,
        r: 2 + Math.random() * 2.5, color, life: 0.55 + Math.random() * 0.35
      });
    }
  }

  function syncHud() {
    hudScore.textContent = String(score);
    hudTime.textContent = String(Math.ceil(Math.max(0, timeLeft)));
    hudLives.textContent = '❤️'.repeat(Math.max(0, lives)) + '🖤'.repeat(Math.max(0, 3 - lives));
    hudCarry.textContent = `${carrying}/${maxCarry}`;
    hudCombo.hidden = combo <= 1;
    hudCombo.textContent = `×${combo}`;
    hudBest.textContent = String(bestScore);
  }

  function triggerInteract() {
    if (state !== 'playing') return;
    const nearBag = Math.hypot(player.x - BAG.x, (player.y - BAG.y) * 1.35) < 96;
    if (!nearBag) return;
    if (carrying > 0) {
      const mult = (player.doublePts > 0 ? 2 : 1) * combo;
      const pts = carrying * 10 * mult;
      score += pts;
      BAG.bounce = 0.45;
      player.celebrate = 0.55;
      burst(BAG.x, BAG.y - 38, '#ffd97d', 18);
      addPopup(BAG.x, BAG.y - 78, `+${pts}${combo > 1 ? ` ×${combo}` : ''}`, '#ffe394');
      carrying = 0;
      combo = Math.min(5, combo + 1);
      comboTimer = 5.5;
      audio.deliver();
      if (score > bestScore) {
        bestScore = score;
        isNewRecord = true;
        saveBestScore(bestScore);
      }
      syncHud();
    } else if (onOpenBag) {
      cleanupAndRun(onOpenBag);
    }
  }

  function triggerJump() {
    if (state !== 'playing' || player.z > 0) return;
    player.vz = 390;
    audio.jump();
  }

  function damagePlayer() {
    if (player.invuln > 0) return;
    lives = Math.max(0, lives - 1);
    player.invuln = 1.35;
    player.hitTimer = 0.85;
    shakeTimer = 0.32;
    combo = 1;
    comboTimer = 0;
    audio.hit();
    burst(player.x, player.y - 45, '#ff8e80', 12);
    addPopup(player.x, player.y - 95, '-1 ❤️', '#ff8e80');
    syncHud();
    if (lives <= 0) finishRound();
  }

  function finishRound() {
    state = 'gameover';
    if (score > bestScore) {
      bestScore = score;
      isNewRecord = true;
      saveBestScore(bestScore);
    }
    hudFinalScore.textContent = String(score);
    hudFinalBest.textContent = String(bestScore);
    hudNewRecord.hidden = !isNewRecord;
    audio.gameover();
    syncHud();
    syncOverlays();
  }

  function update(dt) {
    // Ambient snow
    for (const f of snowflakes) {
      f.y += f.speed * dt;
      f.x += f.drift * dt;
      if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
      if (f.x < -10) f.x = W + 10;
      if (f.x > W + 10) f.x = -10;
    }

    // Wandering NPCs
    for (const npc of npcActors) {
      npc.wait -= dt;
      if (npc.wait <= 0) {
        const dx = npc.tx - npc.x;
        const dy = npc.ty - npc.y;
        const d = Math.hypot(dx, dy);
        if (d < 8) {
          npc.state = 'idle';
          npc.wait = 1.6 + Math.random() * 2.5;
          npc.tx = 85 + Math.random() * 580;
          npc.ty = 290 + Math.random() * 65;
        } else {
          npc.state = 'walk';
          npc.walkTime += dt;
          npc.facing = dx >= 0 ? 1 : -1;
          npc.x += (dx / d) * 48 * dt;
          npc.y += (dy / d) * 32 * dt;
        }
      } else {
        npc.state = 'idle';
        npc.walkTime += dt * 0.4;
      }
    }

    if (state !== 'playing') return;

    elapsed += dt;
    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      finishRound();
      return;
    }

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) { combo = 1; syncHud(); }
    }
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
    if (player.hitTimer > 0) player.hitTimer = Math.max(0, player.hitTimer - dt);
    if (player.celebrate > 0) player.celebrate = Math.max(0, player.celebrate - dt);
    if (player.speedBoost > 0) player.speedBoost = Math.max(0, player.speedBoost - dt);
    if (player.magnet > 0) player.magnet = Math.max(0, player.magnet - dt);
    if (player.doublePts > 0) player.doublePts = Math.max(0, player.doublePts - dt);
    if (BAG.bounce > 0) BAG.bounce = Math.max(0, BAG.bounce - dt);
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);

    // Movement
    const dx = (pressedDir('right') ? 1 : 0) - (pressedDir('left') ? 1 : 0);
    const dy = (pressedDir('down') ? 1 : 0) - (pressedDir('up') ? 1 : 0);
    const mag = Math.hypot(dx, dy) || 1;
    const inDrift = drifts.some(d => ((player.x - d.x) / d.rx) ** 2 + ((player.y - d.y) / d.ry) ** 2 < 1);
    const baseSpeed = (player.speedBoost > 0 ? 315 : 225) * (inDrift ? 0.56 : 1);
    const resp = 1 - Math.exp(-dt * (dx || dy ? 11 : 8));
    player.vx += (baseSpeed * dx / mag - player.vx) * resp;
    player.vy += (baseSpeed * 0.72 * dy / mag - player.vy) * resp;

    const prevX = player.x;
    const prevY = player.y;
    player.x = Math.max(48, Math.min(W - 48, player.x + player.vx * dt));
    player.y = Math.max(298, Math.min(H - 18, player.y + player.vy * dt));

    if (Math.abs(dx) > 0) {
      player.facing = Math.sign(dx);
      player.dir = dx > 0 ? 'right' : 'left';
    } else if (dy !== 0) {
      player.dir = dy > 0 ? 'down' : 'up';
    }

    // Jump arc
    if (player.z > 0 || player.vz > 0) {
      const wasAir = player.z > 0;
      player.z = Math.max(0, player.z + player.vz * dt);
      player.vz = player.z > 0 ? player.vz - 980 * dt : 0;
      if (wasAir && player.z === 0) {
        burst(player.x, player.y, '#e3f2ff', 8);
      }
    }

    const speed = Math.hypot(player.vx, player.vy);
    if (speed > 18 && player.z === 0) {
      player.walkTime += dt;
      distWalked += Math.hypot(player.x - prevX, player.y - prevY);
      if (distWalked >= 26) {
        distWalked = 0;
        leftFoot = !leftFoot;
        if (!reducedMotion) {
          footprints.push({ x: player.x + (leftFoot ? -7 : 7), y: player.y + (leftFoot ? -2 : 2), life: 3.5 });
          if (footprints.length > 24) footprints.shift();
        }
      }
    } else {
      player.walkTime += dt * 0.5;
    }

    // Spawners
    spawnTokenTimer -= dt;
    if (spawnTokenTimer <= 0) { spawnToken(); spawnTokenTimer = 2.0; }
    spawnBallTimer -= dt;
    if (spawnBallTimer <= 0) { spawnSnowball(); spawnBallTimer = Math.max(1.2, 3.2 - elapsed * 0.025); }
    spawnIcicleTimer -= dt;
    if (spawnIcicleTimer <= 0) { spawnIcicle(); spawnIcicleTimer = Math.max(1.8, 4.4 - elapsed * 0.03); }
    spawnPowerTimer -= dt;
    if (spawnPowerTimer <= 0) { spawnPowerup(); spawnPowerTimer = 8.5; }

    // Collect tokens
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tk = tokens[i];
      tk.phase += dt * 3;
      const dist = Math.hypot(tk.x - player.x, tk.y - player.y);
      if (player.magnet > 0 && dist < 175 && carrying < maxCarry) {
        tk.x += ((player.x - tk.x) / (dist || 1)) * 220 * dt;
        tk.y += ((player.y - tk.y) / (dist || 1)) * 220 * dt;
      }
      if (dist < 42 && player.z < 28 && carrying < maxCarry) {
        carrying++;
        tokens.splice(i, 1);
        audio.pickup();
        burst(tk.x, tk.y - 12, '#ffe8a6', 9);
        addPopup(tk.x, tk.y - 28, '+1 ✉', '#fff1b8');
        syncHud();
      }
    }

    // Powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const pu = powerups[i];
      pu.phase += dt * 3;
      pu.ttl -= dt;
      if (pu.ttl <= 0) { powerups.splice(i, 1); continue; }
      if (Math.hypot(pu.x - player.x, pu.y - player.y) < 42) {
        audio.powerup();
        burst(pu.x, pu.y - 15, '#9be8ff', 12);
        if (pu.kind === 'speed') { player.speedBoost = 7; addPopup(pu.x, pu.y - 30, '⚡ +Speed', '#9be8ff'); }
        else if (pu.kind === 'magnet') { player.magnet = 8; addPopup(pu.x, pu.y - 30, '🧲 Magnet', '#f6b8ff'); }
        else if (pu.kind === 'double') { player.doublePts = 9; addPopup(pu.x, pu.y - 30, '×2 Points', '#ffe07d'); }
        else if (pu.kind === 'time') { timeLeft = Math.min(99, timeLeft + 10); addPopup(pu.x, pu.y - 30, '+10s', '#9dffb0'); }
        powerups.splice(i, 1);
        syncHud();
      }
    }

    // Snowballs
    for (let i = snowballs.length - 1; i >= 0; i--) {
      const sb = snowballs[i];
      sb.x += sb.vx * dt;
      sb.rot += (sb.vx / sb.r) * dt;
      if (sb.x < -60 || sb.x > W + 60) { snowballs.splice(i, 1); continue; }
      if (Math.hypot(sb.x - player.x, (sb.y - player.y) * 1.4) < sb.r + 18 && player.z < 22) {
        snowballs.splice(i, 1);
        damagePlayer();
      }
    }

    // Icicles
    for (let i = icicles.length - 1; i >= 0; i--) {
      const ic = icicles[i];
      if (!ic.falling) {
        ic.warn -= dt;
        if (ic.warn <= 0) ic.falling = true;
      } else {
        ic.dropY += 540 * dt;
        if (ic.dropY >= ic.y) {
          burst(ic.x, ic.y, '#cfefff', 10);
          if (Math.hypot(ic.x - player.x, (ic.y - player.y) * 1.3) < 34 && player.z < 26) {
            damagePlayer();
          }
          icicles.splice(i, 1);
        }
      }
    }

    // Particles, footprints, popups
    for (let i = footprints.length - 1; i >= 0; i--) {
      footprints[i].life -= dt;
      if (footprints[i].life <= 0) footprints.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 180 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      popups[i].y -= 36 * dt;
      popups[i].life -= dt;
      if (popups[i].life <= 0) popups.splice(i, 1);
    }

    // Hint text near bag
    const nearBag = Math.hypot(player.x - BAG.x, (player.y - BAG.y) * 1.35) < 96;
    hudHint.textContent = nearBag
      ? (carrying > 0 ? t.nearDeliver : t.nearOpen)
      : `${t.player}: ${playerName}. ${t.controlsHint}`;
    hudTime.textContent = String(Math.ceil(Math.max(0, timeLeft)));
  }

  function render() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = stageEl.getBoundingClientRect();
    const cw = Math.max(300, Math.round(rect.width * dpr));
    const ch = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    ctx.save();
    ctx.scale(cw / W, ch / H);

    if (shakeTimer > 0 && !reducedMotion) {
      ctx.translate((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7);
    }

    // Background forest
    if (bgImg.complete && bgImg.naturalWidth) {
      ctx.drawImage(bgImg, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#13273b';
      ctx.fillRect(0, 0, W, H);
    }

    // Lantern flicker glow (upper-right)
    const flicker = reducedMotion ? 1 : 0.88 + Math.sin(elapsed * 7.3) * 0.08 + Math.sin(elapsed * 13.1) * 0.04;
    const lg = ctx.createRadialGradient(808, 120, 8, 808, 120, 175 * flicker);
    lg.addColorStop(0, 'rgba(255, 198, 108, 0.45)');
    lg.addColorStop(1, 'rgba(255, 198, 108, 0)');
    ctx.fillStyle = lg;
    ctx.fillRect(600, 0, 360, 320);

    // Snowdrifts
    for (const d of drifts) {
      ctx.save();
      ctx.fillStyle = 'rgba(220, 238, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 170, 205, 0.45)';
      ctx.stroke();
      ctx.restore();
    }

    // Footprints
    for (const fp of footprints) {
      ctx.fillStyle = `rgba(38, 66, 92, ${Math.min(0.35, fp.life * 0.12)})`;
      ctx.beginPath();
      ctx.ellipse(fp.x, fp.y, 4.5, 2.2, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Icicle warning rings
    for (const ic of icicles) {
      ctx.save();
      ctx.strokeStyle = 'rgba(130, 225, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(ic.x, ic.y, 20, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (ic.falling) {
        ctx.fillStyle = '#d9f4ff';
        ctx.beginPath();
        ctx.moveTo(ic.x - 7, ic.dropY - 26);
        ctx.lineTo(ic.x + 7, ic.dropY - 26);
        ctx.lineTo(ic.x, ic.dropY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Depth-sorted draw queue (NPCs, Player, Bag, Tokens, Powerups, Snowballs)
    const queue = [];

    for (const npc of npcActors) {
      queue.push({
        y: npc.y,
        draw: () => {
          const depthScale = 0.72 + (npc.y - 290) / 480;
          const pose = computeHeroPose({
            state: npc.state, dir: npc.facing > 0 ? 'right' : 'left',
            time: npc.walkTime, facing: npc.facing, reducedMotion
          });
          drawHeroOnCanvas(ctx, images.get(HEROES[npc.hero].image), {
            x: npc.x, y: npc.y, height: 112 * depthScale, pose, label: npc.name
          });
        }
      });
    }

    for (const tk of tokens) {
      queue.push({
        y: tk.y,
        draw: () => {
          const bob = reducedMotion ? 0 : Math.sin(tk.phase) * 4;
          ctx.save();
          ctx.fillStyle = 'rgba(255, 215, 110, 0.32)';
          ctx.beginPath();
          ctx.arc(tk.x, tk.y - 16 + bob, 19, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = tk.kind === 'gift' ? '#d9534f' : '#fff3d6';
          ctx.strokeStyle = '#d6a44e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(tk.x - 11, tk.y - 24 + bob, 22, 16, 3);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      });
    }

    for (const pu of powerups) {
      queue.push({
        y: pu.y,
        draw: () => {
          const bob = reducedMotion ? 0 : Math.sin(pu.phase) * 4;
          const icons = { speed: '⚡', magnet: '🧲', double: '×2', time: '⏱' };
          ctx.save();
          ctx.fillStyle = 'rgba(110, 215, 255, 0.28)';
          ctx.beginPath();
          ctx.arc(pu.x, pu.y - 16 + bob, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = 'bold 17px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(icons[pu.kind], pu.x, pu.y - 16 + bob);
          ctx.restore();
        }
      });
    }

    for (const sb of snowballs) {
      queue.push({
        y: sb.y,
        draw: () => {
          ctx.save();
          ctx.fillStyle = 'rgba(10, 22, 34, 0.38)';
          ctx.beginPath();
          ctx.ellipse(sb.x, sb.y + 4, sb.r * 0.9, sb.r * 0.35, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.translate(sb.x, sb.y - sb.r * 0.5);
          ctx.rotate(sb.rot);
          const g = ctx.createRadialGradient(-3, -4, 2, 0, 0, sb.r);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(1, '#b6d2e8');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, sb.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      });
    }

    // Santa Bag
    queue.push({
      y: BAG.y,
      draw: () => {
        const near = Math.hypot(player.x - BAG.x, (player.y - BAG.y) * 1.35) < 96;
        const bScale = 1 + (BAG.bounce > 0 ? Math.sin(BAG.bounce * 18) * 0.14 : 0);
        ctx.save();
        if (near) {
          ctx.shadowColor = '#ffd57a';
          ctx.shadowBlur = 18;
        }
        ctx.translate(BAG.x, BAG.y);
        ctx.scale(bScale, 2 - bScale);
        if (bagImg.complete && bagImg.naturalWidth) {
          ctx.drawImage(bagImg, -46, -100, 92, 100);
        } else {
          ctx.fillStyle = '#9a2432';
          ctx.beginPath();
          ctx.ellipse(0, -40, 38, 44, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    });

    // Player
    queue.push({
      y: player.y,
      draw: () => {
        const depthScale = 0.8 + (player.y - 295) / 560;
        const isMoving = Math.hypot(player.vx, player.vy) > 18;
        const pState = player.celebrate > 0 ? 'celebrate' : (player.z > 0 ? 'jump' : (isMoving ? 'walk' : 'idle'));
        const pose = computeHeroPose({
          state: pState, dir: player.dir, time: player.walkTime,
          jumpVel: player.vz, jumpHeight: player.z,
          hitTimer: player.hitTimer, facing: player.facing, reducedMotion
        });
        const badge = carrying > 0 ? `${playerName} (${carrying}✉)` : playerName;
        drawHeroOnCanvas(ctx, images.get(HEROES[heroIdx].image), {
          x: player.x, y: player.y, height: 132 * depthScale, jumpHeight: player.z, pose, label: badge
        });
      }
    });

    queue.sort((a, b) => a.y - b.y);
    for (const item of queue) item.draw();

    // Particles
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score popups
    for (const pop of popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.4));
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0a1622';
      ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    // Falling snow parallax
    for (const f of snowflakes) {
      ctx.fillStyle = `rgba(240, 248, 255, ${f.alpha})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft vignette
    const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.32, W / 2, H / 2, W * 0.65);
    vig.addColorStop(0, 'rgba(6, 14, 24, 0)');
    vig.addColorStop(1, 'rgba(6, 14, 24, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();
  }

  // Event wiring
  const keyMap = {
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down'
  };

  window.addEventListener('keydown', event => {
    if (!container.isConnected) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (state === 'playing') audio.unlock();
    const dir = keyMap[event.code];
    if (dir) {
      if (state === 'playing') event.preventDefault();
      if (!event.repeat) heldKeys.set(event.code, dir);
      return;
    }
    if (event.code === 'Space') {
      if (state === 'playing' && !(event.target instanceof Element && event.target.closest('button'))) {
        event.preventDefault();
        triggerJump();
      }
      return;
    }
    if (event.code === 'KeyE' || (event.code === 'Enter' && event.target === canvas)) {
      if (state === 'playing') { event.preventDefault(); triggerInteract(); }
      return;
    }
    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (state === 'playing') {
        event.preventDefault();
        state = 'paused';
        heldKeys.clear();
        syncOverlays();
      } else if (state === 'paused' && event.code === 'KeyP') {
        event.preventDefault();
        state = 'playing';
        syncOverlays();
      }
    }
  }, { signal });

  window.addEventListener('keyup', event => heldKeys.delete(event.code), { signal });
  window.addEventListener('blur', () => heldKeys.clear(), { signal });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') {
      state = 'paused';
      heldKeys.clear();
      syncOverlays();
    }
  }, { signal });

  // Touch / on-screen D-pad & action buttons
  for (const btn of container.querySelectorAll('[data-direction]')) {
    const dir = btn.dataset.direction;
    btn.addEventListener('pointerdown', event => {
      audio.unlock();
      if (dir === 'jump') { triggerJump(); return; }
      btn.setPointerCapture(event.pointerId);
      heldKeys.set(event.pointerId, dir);
    }, { signal });
    btn.addEventListener('lostpointercapture', event => heldKeys.delete(event.pointerId), { signal });
    btn.addEventListener('click', event => {
      if (event.detail) return;
      audio.unlock();
      if (dir === 'jump') triggerJump();
      else {
        heldKeys.set(btn, dir);
        setTimeout(() => heldKeys.delete(btn), 160);
      }
    }, { signal });
  }

  // Click/tap canvas directly on the bag to deliver/open
  canvas.addEventListener('pointerdown', event => {
    audio.unlock();
    if (state !== 'playing') return;
    const rect = canvas.getBoundingClientRect();
    const wx = ((event.clientX - rect.left) / rect.width) * W;
    const wy = ((event.clientY - rect.top) / rect.height) * H;
    if (Math.hypot(wx - BAG.x, wy - (BAG.y - 45)) < 85) {
      triggerInteract();
    }
  }, { signal });

  container.addEventListener('click', event => {
    const btn = event.target.closest('[data-mg]');
    if (!btn) return;
    audio.unlock();
    const act = btn.dataset.mg;
    if (act === 'prev-hero' || act === 'next-hero') {
      heroIdx = (heroIdx + (act === 'next-hero' ? 1 : HEROES.length - 1)) % HEROES.length;
      heroLabelEl.textContent = heroName(heroIdx, lang);
      onHeroChange?.(heroIdx);
    } else if (act === 'start' || act === 'restart') {
      resetRound();
      state = 'playing';
      syncOverlays();
      canvas.focus({ preventScroll: true });
    } else if (act === 'pause') {
      if (state === 'playing') { state = 'paused'; heldKeys.clear(); syncOverlays(); }
      else if (state === 'paused') { state = 'playing'; syncOverlays(); canvas.focus({ preventScroll: true }); }
    } else if (act === 'resume') {
      state = 'playing';
      syncOverlays();
      canvas.focus({ preventScroll: true });
    } else if (act === 'mute') {
      audio.muted = !audio.muted;
      muteBtn.textContent = audio.muted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-label', audio.muted ? t.muteOn : t.muteOff);
    } else if (act === 'interact') {
      triggerInteract();
    } else if (act === 'open-bag' && onOpenBag) {
      cleanupAndRun(onOpenBag);
    } else if (act === 'close' && onClose) {
      cleanupAndRun(onClose);
    }
  }, { signal });

  initAmbient();
  syncOverlays();

  let rafId = 0;
  let lastTs = 0;
  let destroyed = false;

  function loop(ts) {
    if (destroyed || !container.isConnected) {
      destroy();
      return;
    }
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    update(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(rafId);
    ac.abort();
    heldKeys.clear();
    audio.destroy();
  }

  function cleanupAndRun(fn) {
    destroy();
    fn();
  }

  rafId = requestAnimationFrame(loop);
  return { destroy };
}
