const home = document.querySelector('#home');
const track = home.querySelector('.winter-track');
const shot = track.querySelector('.winter-shot');
const landscape = shot.querySelector('.winter-landscape');
const canvas = landscape.querySelector('canvas');
const thread = home.querySelector('.winter-thread');
const panels = Array.from(home.querySelectorAll(':scope > section[id]'));
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
const weakDevice = (navigator.deviceMemory > 0 && navigator.deviceMemory <= 3) ||
  (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 3);
const clamp = value => Math.min(1, Math.max(0, value));
let modulePromise, scene, frame = 0, generation = 0;
let elapsed = 0, previousTime = 0;
let lite = motion.matches || weakDevice;
let sceneVisible = false, unavailable = false;

home.append(thread);
track.toggleAttribute('data-lite', lite);
document.documentElement.classList.add('has-reveal');

function storyDistance() {
  return Math.max(1, track.offsetWidth - shot.offsetWidth);
}

function pageLayout() {
  const width = thread.clientWidth, height = thread.clientHeight;
  const left = home.scrollLeft;
  if (!panels.length || !width || !height || left + width <= panels[0].offsetLeft) return;
  const sections = panels.map(section => section.offsetLeft);
  sections.push(home.scrollWidth + width * .18);
  return { width, height, left, sections };
}

function inactive() {
  return document.hidden || home.hidden || document.body.classList.contains('intro-playing');
}

// Small crystals drift slowly at the back. Near flakes tumble through the gusts.
const snowCanvas = shot.querySelector('.foreground-snow');
const snowContext = snowCanvas.getContext('2d');
const crystals = Array.from({length: 7}, (_, index) => {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const pen = sprite.getContext('2d');
  pen.translate(32, 32);
  pen.strokeStyle = '#eff8ff'; pen.lineCap = 'round';
  for (let arm = 0; arm < 6; arm++) {
    const length = 21 + 4 * Math.sin(index * 3 + arm);
    pen.lineWidth = index % 3 === 0 ? 4.2 : 2.6;
    pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(0, -length);
    for (let k = 1; k <= 3; k++) {
      const y = -k * length / 4;
      const twig = (4 - k) * (2 + index % 2);
      pen.moveTo(-twig, y - twig); pen.lineTo(0, y); pen.lineTo(twig, y - twig);
    }
    pen.stroke(); pen.rotate(Math.PI / 3);
  }
  return sprite;
});
const driftingSnow = Array.from({length: 108}, (_, i) => ({
  x: Math.random(), y: Math.random(), depth: Math.random() ** 1.6,
  phase: Math.random() * 6.283, sprite: crystals[i % crystals.length]
}));
function paintSnow(time) {
  if (!snowContext) return;
  const w = snowCanvas.clientWidth, h = snowCanvas.clientHeight;
  const ratio = Math.min(devicePixelRatio || 1, 1.5);
  const width = Math.round(w * ratio), height = Math.round(h * ratio);
  if (snowCanvas.width !== width || snowCanvas.height !== height) {
    snowCanvas.width = width; snowCanvas.height = height;
  }
  const ctx = snowContext;
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,w,h);
  const count = Math.min(lite ? 48 : 108, Math.ceil(w*h / 7800) + 24);
  for (const flake of driftingSnow.slice(0,count)) {
    const {depth,phase,sprite} = flake;
    const turn = time * (.65 + depth) + phase;
    const x = (flake.x*(w+50) + time*(9+depth*19) + (1+Math.sin(turn*.65))*(8+depth*17)) % (w+50)-25;
    const y = (flake.y*(h+50) + time*(28+depth*88) + Math.sin(turn)*4 + 5) % (h+50)-25;
    const size = 3 + depth*depth*20;
    ctx.save(); ctx.translate(x,y); ctx.rotate(turn*.55);
    ctx.scale(.38+.62*Math.abs(Math.cos(turn)),1);
    ctx.globalAlpha = .37 + depth*.52;
    ctx.drawImage(sprite,-size/2,-size/2,size,size); ctx.restore();
  }
}

function draw(timestamp) {
  frame = 0;
  if (inactive()) {
    previousTime = 0;
    thread.classList.remove('is-connected');
    return;
  }
  const bounds = shot.getBoundingClientRect();
  const inShot = bounds.right > 0 && bounds.left < home.clientWidth;
  elapsed += previousTime && !document.querySelector('#intro[open]') ? Math.min(.056, (timestamp - previousTime) / 1000) : 0;
  previousTime = timestamp;
  const progress = clamp(home.scrollLeft / storyDistance());
  if (inShot) {
    // Clearing follows the orbit even when WebGL is unavailable or the camera is idle.
    const cleared = clamp(progress / .14);
    const veil = 1 - cleared * cleared * (3 - 2 * cleared);
    const strength = veil.toFixed(3);
    if (landscape.style.getPropertyValue('--flurry') !== strength) {
      landscape.style.setProperty('--flurry', strength);
      landscape.style.setProperty('--snow-blur', (veil * (lite ? 4 : 6)).toFixed(2) + 'px');
      landscape.classList.toggle('air-clear', veil === 0);
    }
  }
  if (inShot) paintSnow(motion.matches ? 0 : elapsed);
  const layout = pageLayout();
  if (!scene && (inShot || layout)) loadScene();
  const orbit = !motion.matches && !document.querySelector('#intro[open]');
  const onPage = scene?.render(progress, orbit ? elapsed : 0, { inShot, layout, orbit });
  thread.classList.toggle('is-connected', Boolean(onPage));
  // Snow and lamps keep moving while the story is on screen, even before the first scroll.
  if ((orbit && inShot) || (scene && !lite && onPage)) schedule();
  else previousTime = 0;
}

function schedule() {
  if (!frame && !inactive()) frame = requestAnimationFrame(draw);
}

function disposeScene() {
  generation++;
  cancelAnimationFrame(frame);
  frame = 0;
  previousTime = 0;
  scene?.dispose();
  scene = undefined;
  landscape.classList.remove('is-rendered');
  shot.classList.remove('is-ready');
  thread.classList.remove('is-connected');
}

async function loadScene(prepareIntro = false) {
  if (scene || unavailable) return;
  const current = generation;
  shot.classList.add('is-loading');
  try {
    const { createWinterScene } = await (modulePromise ||= import('/guide-scene.bundle.js'));
    const paused = prepareIntro ? document.hidden || home.hidden : inactive();
    if (scene || unavailable || generation !== current || paused || (!sceneVisible && !pageLayout())) return;
    scene = createWinterScene(canvas, () => {
      landscape.classList.add('is-rendered');
      shot.classList.add('is-ready');
      shot.classList.remove('is-loading');
    }, { lite, thread });
    if (prepareIntro) captureIntro();
    schedule();
  } catch {
    if (generation === current) unavailable = true;
    shot.classList.remove('is-loading');
  }
}

/* Smooth wheel: vertical wheel turns into an eased horizontal glide (our own Lenis-like damping). */
let glide = null;

function stopGlide() {
  if (glide) cancelAnimationFrame(glide.frame);
  glide = null;
}

function glideStep(timestamp) {
  if (!glide) return;
  const dt = glide.time ? Math.min(.05, (timestamp - glide.time) / 1000) : 1 / 60;
  glide.time = timestamp;
  if (Math.abs(home.scrollLeft - glide.written) > 3) { stopGlide(); return; }
  glide.position += (glide.target - glide.position) * (1 - Math.exp(-dt * 8.5));
  if (Math.abs(glide.target - glide.position) < .4) glide.position = glide.target;
  home.scrollLeft = glide.position;
  glide.written = home.scrollLeft;
  schedule();
  if (glide.position === glide.target) glide = null;
  else glide.frame = requestAnimationFrame(glideStep);
}

function glideBy(delta) {
  const max = Math.max(0, home.scrollWidth - home.clientWidth);
  if (!glide) glide = { position: home.scrollLeft, target: home.scrollLeft, written: home.scrollLeft, time: 0, frame: 0 };
  glide.target = Math.min(max, Math.max(0, glide.target + delta));
  cancelAnimationFrame(glide.frame);
  glide.frame = requestAnimationFrame(glideStep);
}

function scrollToLeft(left) {
  if (lite) {
    stopGlide();
    home.scrollTo({ left, behavior: 'instant' });
    schedule();
    return;
  }
  glideBy(left - (glide ? glide.target : home.scrollLeft));
}

const observer = new IntersectionObserver(([entry]) => {
  sceneVisible = entry.isIntersecting;
  if (sceneVisible) loadScene();
  schedule();
});
observer.observe(shot);
const mutations = new MutationObserver(() => {
  if (home.hidden) disposeScene();
  else if (inactive()) { thread.classList.remove('is-connected'); previousTime = 0; }
  else { if (sceneVisible) loadScene(); schedule(); }
});
mutations.observe(home, { attributes: true, attributeFilter: ['hidden'] });
mutations.observe(document.body, { attributes: true, attributeFilter: ['class'] });
const lostContexts = new Set();
for (const surface of [canvas, thread]) {
  surface.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lostContexts.add(surface);
    unavailable = true;
    disposeScene();
  });
  surface.addEventListener('webglcontextrestored', () => {
    lostContexts.delete(surface);
    unavailable = lostContexts.size > 0;
    schedule();
  });
}

motion.addEventListener('change', () => {
  lite = motion.matches || weakDevice;
  track.toggleAttribute('data-lite', lite);
  shot.toggleAttribute('data-staged', !motion.matches);
  stopGlide();
  disposeScene();
  if (sceneVisible) loadScene();
  schedule();
});
home.addEventListener('scroll', schedule, { passive: true });
home.addEventListener('wheel', event => {
  if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY) || !event.deltaY) {
    stopGlide();
    return;
  }
  const panel = event.target.closest('section[id]');
  if (panel && panel.scrollHeight > panel.clientHeight + 2) {
    const canScroll = event.deltaY < 0 ? panel.scrollTop > 1 : panel.scrollTop + panel.clientHeight < panel.scrollHeight - 1;
    if (canScroll) return;
  }
  if (event.cancelable) event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? home.clientWidth : 1;
  if (lite) {
    home.scrollLeft += event.deltaY * units;
    schedule();
  } else glideBy(event.deltaY * units);
}, { passive: false });
for (const type of ['pointerdown', 'touchstart']) home.addEventListener(type, stopGlide, { passive: true });
document.addEventListener('click', event => {
  if (home.hidden || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const anchor = event.target.closest('a[href^="#"], a[href^="/#"]');
  if (!anchor) return;
  const hash = new URL(anchor.href).hash;
  const panel = document.getElementById(hash.slice(1));
  if (!panel || panel.parentElement !== home) return;
  event.preventDefault();
  history.pushState(null, '', hash);
  scrollToLeft(panel.offsetLeft);
});
document.addEventListener('keydown', event => {
  if (inactive() || document.querySelector('dialog[open]') || event.defaultPrevented ||
      event.target.closest('button,input,select,textarea,a,[contenteditable="true"]')) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    const offset = home.clientWidth * (event.key === 'ArrowRight' ? .7 : -.7);
    scrollToLeft((glide?.target ?? home.scrollLeft) + offset);
  }
});
function followHash() {
  stopGlide();
  const panel = document.getElementById(location.hash.slice(1));
  if (panel?.parentElement === home) home.scrollTo({ left: panel.offsetLeft, behavior: 'instant' });
  schedule();
}
window.addEventListener('hashchange', followHash);
window.addEventListener('popstate', followHash);
window.addEventListener('resize', schedule);
function captureIntro() {
  const target = document.querySelector('.topper-frame canvas');
  scene.captureTopper(target);
  target.parentElement.dataset.ready = 'true';
}
document.addEventListener('winter:prepare', () => scene ? captureIntro() : loadScene(true));
window.addEventListener('resize', () => {
  if (scene && document.querySelector('#intro[open] .topper-frame[data-ready]')) captureIntro();
});
document.addEventListener('winter:enter', () => { if (sceneVisible) loadScene(); schedule(); });
document.addEventListener('visibilitychange', () => { previousTime = 0; schedule(); });

/* Section entrances: each panel plays its own entrance once it slides into view. */
const reveals = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add('is-in');
      reveals.unobserve(entry.target);
    }
  }
}, { root: home, threshold: .3 });
for (const panel of panels) reveals.observe(panel);

/* Join: a soft shake every time the code is rejected. */
const joinForm = document.querySelector('#quick-join');
const codeInput = document.querySelector('#invite-code');
function restart(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}
joinForm?.addEventListener('submit', () => {
  requestAnimationFrame(() => {
    if (codeInput.getAttribute('aria-invalid') === 'true') restart(joinForm, 'is-shaking');
  });
});
joinForm?.addEventListener('animationend', () => joinForm.classList.remove('is-shaking'));

/* Ideas: budget and mood as chips that drive the original selects. */
const ideaFields = document.querySelector('.idea-fields');
if (ideaFields) {
  for (const select of ideaFields.querySelectorAll('select')) {
    const label = select.closest('label');
    const group = document.createElement('fieldset');
    group.className = 'idea-chips';
    const legend = document.createElement('legend');
    legend.textContent = label.firstChild.textContent.trim();
    group.append(legend);
    for (const option of select.options) {
      const chip = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = select.id + '-chip';
      input.value = option.value;
      input.checked = option.selected;
      const text = document.createElement('span');
      text.textContent = option.textContent;
      chip.append(input, text);
      group.append(chip);
      input.addEventListener('change', () => {
        if (!input.checked || select.value === input.value) return;
        select.value = input.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    select.addEventListener('change', () => {
      for (const input of group.querySelectorAll('input')) input.checked = input.value === select.value;
    });
    ideaFields.append(group);
  }
  ideaFields.classList.add('has-chips');
}

const note = document.querySelector('.idea-note');
const ideaTitle = document.querySelector('#idea-title');
if (note && ideaTitle) {
  new MutationObserver(() => {
    if (!motion.matches) restart(note, 'is-fresh');
  }).observe(ideaTitle, { childList: true, characterData: true, subtree: true });
  note.addEventListener('animationend', () => note.classList.remove('is-fresh'));
  note.addEventListener('pointermove', event => {
    if (motion.matches || !finePointer.matches) return;
    const box = note.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - .5;
    const y = (event.clientY - box.top) / box.height - .5;
    note.style.setProperty('--tilt-x', (-y * 9).toFixed(2) + 'deg');
    note.style.setProperty('--tilt-y', (x * 11).toFixed(2) + 'deg');
    note.style.setProperty('--glare-x', ((x + .5) * 100).toFixed(1) + '%');
    note.style.setProperty('--glare-y', ((y + .5) * 100).toFixed(1) + '%');
    note.classList.add('is-tilting');
  });
  note.addEventListener('pointerleave', () => {
    note.classList.remove('is-tilting');
    note.style.removeProperty('--tilt-x');
    note.style.removeProperty('--tilt-y');
  });
}

/* Guide: the caption under the scene changes with a short crossfade. */
const guideCaption = document.querySelector('#guide-caption');
if (guideCaption) {
  new MutationObserver(() => {
    if (!motion.matches) restart(guideCaption, 'is-fresh');
  }).observe(guideCaption, { childList: true, characterData: true, subtree: true });
}

window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    observer.disconnect();
    mutations.disconnect();
    reveals.disconnect();
    stopGlide();
    disposeScene();
  }
});
window.addEventListener('pageshow', followHash);
requestAnimationFrame(followHash);
