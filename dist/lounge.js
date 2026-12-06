const scene = document.querySelector('.lounge-scene');
const screen = document.querySelector('#lounge-screen');
const sit = document.querySelector('#sit');
const stand = document.querySelector('#stand');
const external = document.querySelector('#external');
const status = document.querySelector('#lounge-status');
const channels = Array.from(document.querySelectorAll('.lounge-channels button'));
let selected = channels[0];
let seated = false;

function play() {
  const player = document.createElement('iframe');
  player.title = selected.querySelector('strong').textContent;
  player.src = selected.dataset.platform === 'ok'
    ? 'https://ok.ru/videoembed/' + selected.dataset.id + '?autoplay=1'
    : 'https://rutube.ru/play/embed/' + selected.dataset.id + '?autoplay=1';
  player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  player.allowFullscreen = true;
  player.referrerPolicy = 'strict-origin-when-cross-origin';
  scene.dataset.format = selected.dataset.format || 'wide';
  screen.replaceChildren(player);
  scene.dataset.power = 'on';
  status.textContent = 'На экране — ' + player.title + '.';
}

sit.addEventListener('click', () => {
  seated = true;
  scene.dataset.view = 'seated';
  sit.hidden = true;
  stand.hidden = false;
  stand.focus({ preventScroll: true });
  play();
});

function leaveSeat({ focus = false } = {}) {
  seated = false;
  screen.replaceChildren();
  delete scene.dataset.power;
  scene.dataset.view = 'standing';
  stand.hidden = true;
  sit.hidden = false;
  status.textContent = '';
  if (focus) sit.focus({ preventScroll: true });
}

stand.addEventListener('click', () => leaveSeat({ focus: true }));

const loungePanel = scene.closest('.lounge-panel');
new IntersectionObserver(([entry]) => {
  if (seated && !entry.isIntersecting) leaveSeat();
}).observe(loungePanel);

for (const channel of channels) {
  channel.addEventListener('click', () => {
    if (selected === channel && seated && screen.firstElementChild) {
      screen.firstElementChild.focus({ preventScroll: true });
      return;
    }
    selected.setAttribute('aria-pressed', 'false');
    selected = channel;
    selected.setAttribute('aria-pressed', 'true');
    const onOk = selected.dataset.platform === 'ok';
    external.href = onOk ? 'https://ok.ru/video/' + selected.dataset.id : 'https://rutube.ru/video/' + selected.dataset.id + '/';
    external.textContent = onOk ? 'Открыть в OK Видео ↗' : 'Открыть в RUTUBE ↗';
    if (seated) play();
    else status.textContent = 'Выбрано: ' + selected.querySelector('strong').textContent + '.';
  });
}
