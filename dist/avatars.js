export const AVATARS = [
  { id: 'ded-moroz', emoji: '🎅', labels: { ru: 'Дед Мороз', kk: 'Аяз Ата', en: 'Grandfather Frost' } },
  { id: 'snegurochka', emoji: '❄️', labels: { ru: 'Снегурочка', kk: 'Ақшақар', en: 'Snow Maiden' } },
  { id: 'wolf', emoji: '🐺', labels: { ru: 'Волк с хлопушкой', kk: 'Қасқыр', en: 'Wolf with firecracker' } },
  { id: 'hare', emoji: '🐰', labels: { ru: 'Заяц в маске', kk: 'Қоян', en: 'Hare in mask' } },
  { id: 'girl-pink', emoji: '🎀', labels: { ru: 'Девочка с шаром', kk: 'Қыз бала', en: 'Girl with ornament' } },
  { id: 'big-ear', emoji: '🎁', labels: { ru: 'Ушастик в коробке', kk: 'Қораптағы дос', en: 'Creature in gift box' } },
  { id: 'bear', emoji: '🐻', labels: { ru: 'Медведь с рогами', kk: 'Аю', en: 'Bear with antlers' } },
  { id: 'crocodile', emoji: '🐊', labels: { ru: 'Крокодил с гармонью', kk: 'Қолтырауын', en: 'Crocodile with accordion' } },
  { id: 'old-man', emoji: '🧢', labels: { ru: 'Дедушка в ушанке', kk: 'Құлақшынды ата', en: 'Elder in ushanka' } },
  { id: 'cat', emoji: '🐱', labels: { ru: 'Кот с кружкой', kk: 'Мысық', en: 'Cat with mug' } }
].map(item => ({
  ...item,
  src: {
    128: `/assets/avatars/${item.id}-128.webp`,
    256: `/assets/avatars/${item.id}-256.webp`,
    512: `/assets/avatars/${item.id}-512.webp`
  },
  diecut: `/assets/avatars/${item.id}-diecut-256.webp`
}));

export const LEGACY_AVATAR_MAP = {
  '🎄': 'ded-moroz',
  '🌺': 'girl-pink',
  '🧣': 'cat',
  '⛄': 'old-man',
  '🦌': 'bear',
  '⭐': 'big-ear',
  '🐻': 'bear'
};

export const DEFAULT_AVATAR_ID = 'ded-moroz';

const BY_ID = new Map(AVATARS.map(item => [item.id, item]));

export function resolveAvatarId(value) {
  if (typeof value === 'string') {
    if (BY_ID.has(value)) return value;
    if (Object.hasOwn(LEGACY_AVATAR_MAP, value)) return LEGACY_AVATAR_MAP[value];
  }
  return DEFAULT_AVATAR_ID;
}

export function resolveAvatar(value) {
  return BY_ID.get(resolveAvatarId(value)) || AVATARS[0];
}

export function avatarLabel(value, lang = 'ru') {
  const item = resolveAvatar(value);
  return item.labels[lang] || item.labels.ru;
}

const escapeAttr = value => String(value ?? '').replace(/[&<>"']/g, ch => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
));

export function renderAvatarHtml(value, options = {}) {
  const {
    size = 128,
    className = 'photo-avatar',
    decorative = false,
    lang = 'ru',
    diecut = false
  } = options;
  const item = resolveAvatar(value);
  const alt = decorative ? '' : escapeAttr(avatarLabel(item.id, lang));
  if (diecut) {
    return `<img class="${escapeAttr(className)}" src="${item.diecut}" width="256" height="256" alt="${alt}" loading="lazy" decoding="async">`;
  }
  const px = size <= 128 ? 128 : size <= 256 ? 256 : 512;
  return `<img class="${escapeAttr(className)}" src="${item.src[px]}" srcset="${item.src[128]} 128w, ${item.src[256]} 256w, ${item.src[512]} 512w" sizes="${px}px" width="${px}" height="${px}" alt="${alt}" loading="lazy" decoding="async">`;
}

export function renderAvatarPickerHtml(selectedValue, lang = 'ru', legend = '') {
  const selectedId = resolveAvatarId(selectedValue);
  const items = AVATARS.map(item => {
    const label = escapeAttr(item.labels[lang] || item.labels.ru);
    const checked = item.id === selectedId ? ' checked' : '';
    return `<label title="${label}"><input type="radio" name="avatar" value="${item.id}" aria-label="${label}"${checked}>` +
      `<span aria-hidden="true">${renderAvatarHtml(item.id, { size: 128, decorative: true, lang })}</span></label>`;
  }).join('');
  return `<fieldset class="auth-avatars"><legend>${escapeAttr(legend)}</legend>${items}</fieldset>`;
}
