const guide = document.querySelector('#how');
const stage = guide.querySelector('#guide-scene');
const video = stage.querySelector('video');
const caption = stage.querySelector('#guide-caption');
const buttons = Array.from(guide.querySelectorAll('[data-guide-step]'));
const cues = [0, 3.2, 6.7];
let inView = false;
let pausedByViewer = false;
let pendingCue;

function highlight(index) {
  stage.dataset.step = String(index);
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  caption.textContent = buttons[index].querySelector('strong').textContent;
}

function seek() {
  if (pendingCue === undefined || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
  video.currentTime = Math.min(pendingCue, video.duration);
  pendingCue = undefined;
}

function canAutoplay() {
  return inView && !document.hidden;
}

function syncPlayback() {
  if (!canAutoplay()) {
    video.pause();
  } else if (!pausedByViewer && video.paused) {
    video.play().catch(() => {});
  }
}

function choose(index) {
  highlight(index);
  pendingCue = cues[index];
  seek();
  pausedByViewer = false;
  video.play().catch(() => {});
}

video.muted = true;
new IntersectionObserver(([entry]) => {
  inView = entry.intersectionRatio >= .35;
  syncPlayback();
}, { threshold: .35 }).observe(video);

video.addEventListener('pause', () => {
  if (canAutoplay() && video.paused) pausedByViewer = true;
});
video.addEventListener('play', () => { pausedByViewer = false; });

video.addEventListener('loadedmetadata', seek);
video.addEventListener('timeupdate', () => {
  if (pendingCue !== undefined) return;
  const index = Math.max(0, cues.findLastIndex(time => video.currentTime >= time));
  if (stage.dataset.step !== String(index)) highlight(index);
});
document.addEventListener('visibilitychange', syncPlayback);

buttons.forEach((button, index) => {
  button.addEventListener('click', () => choose(index));
  button.addEventListener('keydown', event => {
    const offset = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!offset && !['Home', 'End'].includes(event.key)) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (index + offset + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
    choose(next);
  });
});
