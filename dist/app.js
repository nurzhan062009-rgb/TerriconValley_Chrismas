import { AVATARS, renderAvatarHtml, renderAvatarPickerHtml } from '/avatars.js';
import { HEROES, resolveHeroIndex, heroName, heroDescription } from '/heroes.js';
import { mountMiniGame } from '/minigame.js';
const $ = (selector, root = document) => root.querySelector(selector);
const home = $('#home');
const room = $('#room');
const modal = $('#modal');
const modalBody = $('#modal-body');
const intro = $('#intro');
const video = $('video', intro);
const introPlay = $('.intro-play', intro);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const storageKey = 'podyolkoy.rooms.v1';
const present = '<div class="present" aria-hidden="true"><i></i><b></b><span>✦</span></div>';
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const normalizeCode = value => String(value || '').toUpperCase().replace(/[\s-]/g, '');
const formatDate = date => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date));
const dateInput = offset => {
  const now = new Date();
  now.setDate(now.getDate() + offset);
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
};
let active;
let activeMiniGame = null;
let refreshTimer;
let toastTimer;
let introTimer;
let introRun = 0;
let introFrame = null;
let introPrepared = false;
let introBusy = false;
let sessions = {};
let account;
let notices = [];
let authMode = "login";
let resumeExchange;
const previousOrnaments = new Map();
try { sessions = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* storage is optional */ }

try { Object.assign(sessions, JSON.parse(sessionStorage.getItem('podyolkoy.demo') || '{}')); } catch { /* storage is optional */ }

function saveSessions() {
  try {
    const demos = Object.entries(sessions).filter(([, entry]) => entry.token && entry.demo);
    sessionStorage.setItem('podyolkoy.demo', JSON.stringify(Object.fromEntries(demos.slice(-1))));
  } catch { /* storage is optional */ }
  try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(Object.entries(sessions).filter(([, entry]) => entry.token && !entry.demo)))); } catch { /* private browsing */ }
}

function notify(message) {
  const toast = $('#toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4300);
}

async function api(path = '', options = {}) {
  const headers = {};
  if (options.token) headers.Authorization = 'Bearer ' + options.token;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(options.account ? '/api/account/' + path : '/api/groups' + path, {
    credentials: options.anonymous ? 'omit' : 'same-origin',
    method: options.body ? 'POST' : 'GET', headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Связь с Лапландией прервалась. Попробуйте ещё раз.'), { status: response.status });
  return data;
}

function remember({ token, group }, demo = false) {
  sessions[group.code] = { title: group.title, name: group.me.name, token, demo };
  saveSessions();
  showRoom(group);
}

function showModal(title, content) {
  if (activeMiniGame) { activeMiniGame.destroy(); activeMiniGame = null; }
  modal.classList.remove('letter-modal', 'auth-modal', 'account-modal', 'hero-modal', 'game-modal');
  modal.setAttribute('aria-label', title);
  modalBody.innerHTML = '<div class="modal-header"><h2>' + html(title) + '</h2><button type="button" class="close" data-action="close" aria-label="Закрыть">×</button></div>' + content;
  if (!modal.open) modal.showModal();
  return modalBody;
}

const button = (label, action, kind = 'secondary', extra = '') =>
  '<button type="button" class="button ' + kind + '" data-action="' + action + '" ' + extra + '>' + html(label) + '</button>';
const field = (label, name, attributes = '') =>
  '<label class="field">' + label + '<input name="' + name + '" ' + attributes + '></label>';
const textarea = (label, name, limit, value = '') =>
  '<label class="field">' + label + '<textarea name="' + name + '" maxlength="' + limit + '">' + html(value) + '</textarea></label>';
const form = (contents, label) =>
  '<form class="form">' + contents + '<p class="form-error" role="alert"></p><div><button class="button primary">' + label + '</button></div></form>';

function bindForm(node, submit) {
  const formNode = $('form', node);
  formNode.addEventListener('submit', async event => {
    event.preventDefault();
    const submitButton = event.submitter;
    const errorNode = $('.form-error', formNode);
    errorNode.textContent = '';
    if (submitButton) submitButton.disabled = true;
    try { await submit(Object.fromEntries(new FormData(formNode)), formNode); }
    catch (error) { errorNode.textContent = error.message; }
    finally { if (submitButton) submitButton.disabled = false; }
  });
}

function signup(mode, code = '') {
  if (!account) return openAuth('login', () => signup(mode,code));
  const isCreate = mode === 'create';
  const contents = isCreate
    ? field('Название обмена', 'title', 'required maxlength="70" placeholder="Например, Тайный Санта в классе"') +
      field('Бюджет на подарок, ₸', 'budget', 'required type="number" min="1" max="10000000" value="5000"') +
      '<div class="fields-two">' + field('Жеребьёвка', 'drawDate', 'required type="date" value="' + dateInput(5) + '"') +
      field('Вручение', 'giftDate', 'required type="date" value="' + dateInput(20) + '"') + '</div>'
    : field('Код приглашения', 'code', 'required maxlength="11" autocapitalize="characters" autocomplete="off" value="' + html(code) + '"');
  const node = showModal(isCreate ? 'Создать обмен' : 'Войти по коду', form(contents, isCreate ? 'Создать группу' : 'Вступить в группу'));
  bindForm(node, async data => {
    const id = normalizeCode(data.code);
    if (!isCreate && !/^[A-Z2-9]{8}$/.test(id)) throw new Error('Введите восемь символов из приглашения.');
    if (!isCreate && sessions[id]) {
      try {
        await loadRoom(id);
        return;
      } catch (error) {
        if (error.status !== 401 && error.status !== 404) throw error;
        delete sessions[id];
        saveSessions();
      }
    }
    const result = await api(isCreate ? '' : '/' + id + '/join', { body: data });
    remember(result);
    notify(isCreate ? 'Группа создана. Пригласите друзей!' : 'Вы в группе. На ёлке появилась новая игрушка.');
  });
}

async function showRooms() {
  if (!account) return openAuth('login',showRooms);
  await refreshAccount();
  const items = Object.entries(sessions).reverse().map(([code, entry]) => '<li>' +
    button(entry.title + ' · ' + entry.name, 'open-room', 'secondary', 'data-code="' + html(code) + '"') + '</li>');
  showModal('Мои обмены', items.length ? '<ul class="room-list">' + items.join('') + '</ul>' :
    '<p class="muted">У вас пока нет обменов.</p><div class="button-row">' +
    button('Создать обмен', 'create', 'primary') + button('Войти по коду', 'join') + '</div>');
}

function accountCall(action, body) {
  return api(action,{ account:true, body });
}

async function refreshAccount() {
  const result = await accountCall('me');
  account = result.account;
  notices = result.notices;
  for (const [code, entry] of Object.entries(sessions)) if (!entry.token) delete sessions[code];
  for (const group of result.groups) sessions[group.code] = group;
  applyAccountLanguage();
}

function openAuth(mode = 'login', resume = resumeExchange) {
  authMode = mode;
  resumeExchange = resume;
  const create = mode === 'register';
  const [name, placeholder, avatarLabel, email, passwordLabel, length, show, hide, register, signIn, returning, firstVisit, switchLabel] = {
    ru: ['Имя','Как вас зовут?','Аватар','Электронная почта','Пароль','Минимум 8 символов','Показать','Скрыть','Создать аккаунт','Войти','Уже есть аккаунт?','Впервые здесь?','Зарегистрироваться'],
    kk: ['Аты','Атыңыз кім?','Аватар','Электрондық пошта','Құпиясөз','Кемінде 8 таңба','Көрсету','Жасыру','Аккаунт құру','Кіру','Аккаунтыңыз бар ма?','Алғаш рет келдіңіз бе?','Тіркелу'],
    en: ['Name','What is your name?','Avatar','Email','Password','At least 8 characters','Show','Hide','Create an account','Sign in','Already have an account?','New here?','Register']
  }[accountLanguage];
  const extra = create ? field(name, 'name', 'required maxlength="45" autocomplete="nickname" placeholder="' + html(placeholder) + '"') +
    renderAvatarPickerHtml(AVATARS[0].id, accountLanguage, avatarLabel) : '';
  const password = '<label class="field" for="auth-password">' + passwordLabel + '</label><div class="auth-password">' +
    '<input id="auth-password" name="password" required type="password" minlength="8" maxlength="128" autocomplete="' +
    (create ? 'new-password' : 'current-password') + '"' + (create ? ' aria-describedby="auth-password-hint"' : '') + '>' +
    '<button type="button" class="auth-visibility" aria-controls="auth-password">' + show + '</button></div>' +
    (create ? '<small id="auth-password-hint" class="auth-hint">' + length + '</small>' : '');
  const node = showModal(create ? register : signIn + ' · Под ёлкой',
    '<div class="auth-picture" aria-hidden="true"></div><div class="auth-content">' + form(extra +
    field(email, 'email', 'required type="email" maxlength="254" autocomplete="email" placeholder="name@example.com"') + password,
    create ? register : signIn) + '<div class="auth-switch">' +
    ('<span>' + (create ? returning : firstVisit) + '</span>') +
    button(create ? signIn : switchLabel, 'switch-auth') + '</div></div>');
  modal.classList.add('auth-modal');
  const toggle = $('.auth-visibility', node);
  const passwordInput = $('#auth-password', node);
  toggle.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? hide : show;
  });
  $('input[name="' + (create ? 'name' : 'email') + '"]', node).focus({ preventScroll: true });
  bindForm(node,async data => {
    await accountCall(mode,data);
    // A legacy invitation token proves membership before it is attached to the account.
    for (const [code,entry] of Object.entries(sessions)) {
      if (!entry.token || entry.demo) continue;
      try {
        await api('/'+code+'/claim',{token:entry.token,body:{}});
        delete sessions[code];
      } catch (error) { if ([401,404].includes(error.status)) delete sessions[code]; }
    }
    saveSessions();
    await refreshAccount();
    const next = resumeExchange;
    resumeExchange = undefined;
    if (modal.open) modal.close();
    if (next) await next();
    else await showProfile();
  });
}

const accountWords = {
  ru: ['Личный кабинет','Имя','Электронная почта','Язык кабинета','Мои подарки','Открыть обмен','Уведомления',
    'Изменить профиль','Почта и пароль','Выйти','Удалить аккаунт','Пока нет обменов.','Пока нет уведомлений.',
    'Подарок куплен','Подарок получен','Жеребьёвка впереди','Получатель ещё не открыт','Подарок для','Создать обмен','Ждём вручения'],
  kk: ['Жеке кабинет','Аты','Электрондық пошта','Кабинет тілі','Менің сыйлықтарым','Алмасуды ашу','Хабарландырулар',
    'Профильді өзгерту','Пошта және құпиясөз','Шығу','Аккаунтты жою','Әзірге алмасу жоқ.','Әзірге хабарландыру жоқ.',
    'Сыйлық сатып алынды','Сыйлық алынды','Жеребе әлі өткен жоқ','Алушы әлі ашылған жоқ','Сыйлық алушысы','Алмасу құру','Табыстау алда'],
  en: ['My account','Name','Email','Account language','My gifts','Open exchange','Notifications',
    'Edit profile','Email and password','Sign out','Delete account','No exchanges yet.','No notifications yet.',
    'Gift bought','Gift received','Drawing pending','Recipient not revealed yet','Gift for','Create an exchange','Waiting for delivery']
};
let accountLanguage = 'ru';
try {
  const savedLanguage = localStorage.getItem('podyolkoy.language');
  if (Object.hasOwn(accountWords, savedLanguage)) accountLanguage = savedLanguage;
} catch { /* storage is optional */ }

const localizedHeadings = [
  ['.site-header a[href="/#how"]','Правила игры','Ойын ережелері','How it works'],
  ['.site-header a[href="/#ideas"]','Идеи подарков','Сыйлық идеялары','Gift ideas'],
  ['.site-header [data-action="rooms"]','Мои обмены','Менің алмасуларым','My exchanges'],
  ['#join-title','Вас уже позвали?','Сізді шақырды ма?','Already invited?'],
  ['#guide-title','Как это работает','Бұл қалай жұмыс істейді?','How it works'],
  ['#lounge-title','Новогоднее настроение','Жаңа жылдық көңіл күй','Holiday mood'],
  ['#sit','Сесть на диван','Диванға отыру','Sit on the couch'],
  ['#stand','Встать с дивана','Диваннан тұру','Stand up'],
  ['#program','Что смотрим?','Не көреміз?','What are we watching?'],
  ['#questions-title','Перед жеребьёвкой','Жеребе алдында','Before the draw']
];

function applyAccountLanguage() {
  const column = ['ru','kk','en'].indexOf(accountLanguage) + 1;
  for (const row of localizedHeadings) {
    const element = $(row[0]);
    if (element) element.textContent = row[column];
  }
  const profile = $('[data-action="profile"]');
  if (account) {
    profile.innerHTML = renderAvatarHtml(account.avatar, { size: 128, className: 'header-avatar', decorative: true, lang: accountLanguage }) +
      '<span>' + html({ ru:'Профиль', kk:'Профиль', en:'Profile' }[accountLanguage]) + '</span>';
  } else {
    profile.textContent = { ru:'Войти', kk:'Кіру', en:'Sign in' }[accountLanguage];
  }
}

async function showProfile() {
  if (!account) return openAuth('login', showProfile);
  await refreshAccount();
  const [title, name, email, language, gifts, open, notifications, edit, credentials, exit, remove,
    noGroups, noNotices, bought, got, pending, unopened, recipientLabel, create, waiting] = accountWords[accountLanguage];
  const items = Object.entries(sessions).filter(([, entry]) => !entry.demo).map(([code, entry]) => {
    const heading = entry.recipient ? recipientLabel + ' ' + entry.recipient : entry.drawn ? unopened : pending;
    const details = [entry.budget ? new Intl.NumberFormat(accountLanguage).format(entry.budget) + ' ₸' : '',
      entry.giftDate ? formatDate(entry.giftDate) : '', entry.bought ? bought : '', entry.got ? got : waiting].filter(Boolean);
    return '<li><div><strong>' + html(entry.title) + '</strong><p>' + html(heading) + '</p><small>' + html(details.join(' · ')) +
      '</small></div>' + button(open, 'open-room', 'secondary', 'data-code="' + html(code) + '"') + '</li>';
  }).join('');
  const options = [['ru','Русский'],['kk','Қазақша'],['en','English']].map(([key, label]) =>
    '<option value="' + key + '"' + (key === accountLanguage ? ' selected' : '') + '>' + label + '</option>').join('');
  const feed = notices.length ? '<ul class="room-list">' + notices.map(notice => '<li>' + html(notice.message) + '</li>').join('') +
    '</ul>' : '<p class="muted">' + noNotices + '</p>';
  const node = showModal(title, '<div class="account-banner"><span class="account-avatar" aria-hidden="true">' +
    renderAvatarHtml(account.avatar, { size: 256, className: 'account-avatar-img', decorative: true, lang: accountLanguage }) +
    '</span><div><small>' + name + '</small><strong>' + html(account.name) + '</strong><span>' + email + ' · ' + html(account.email) +
    '</span></div></div><div class="account-layout"><section class="account-gifts"><h3>' + gifts + '</h3>' +
    (items ? '<ul class="account-gift-list">' + items + '</ul>' : '<p class="muted">' + noGroups + '</p>') +
    button(create, 'create', 'primary') + '</section><section class="account-settings"><label class="field">' + language +
    '<select class="account-language">' + options + '</select></label>' + button(edit, 'edit-profile') + button(credentials, 'credentials') +
    button(exit, 'logout') + button(remove, 'delete-account') + '</section><section class="account-notices"><h3>' + notifications + '</h3>' +
    feed + '</section></div>');
  modal.classList.add('account-modal');
  $('.account-language', node).addEventListener('change', event => {
    accountLanguage = event.target.value;
    applyAccountLanguage();
    try { localStorage.setItem('podyolkoy.language', accountLanguage); } catch { /* storage is optional */ }
    showProfile().catch(error => notify(error.message));
  });
}

function editCredentials() {
  const labels = {
    ru: ['Почта и пароль','Электронная почта','Текущий пароль','Новый пароль (если меняете)','Сохранить','Пароль и почта обновлены.'],
    kk: ['Пошта және құпиясөз','Электрондық пошта','Ағымдағы құпиясөз','Жаңа құпиясөз (өзгертсеңіз)','Сақтау','Деректер жаңартылды.'],
    en: ['Email and password','Email','Current password','New password (optional)','Save','Credentials updated.']
  }[accountLanguage];
  const [title,email,current,next,save,done] = labels;
  const node = showModal(title, form(field(email,'email','required type="email" maxlength="254" autocomplete="email" value="' +
    html(account.email) + '"') + field(current,'password','required type="password" maxlength="128" autocomplete="current-password"') +
    field(next,'newPassword','type="password" minlength="8" maxlength="128" autocomplete="new-password"'), save));
  bindForm(node, async data => {
    await accountCall('credentials', data);
    await showProfile();
    notify(done);
  });
}

function editProfile() {
  const [title, nameLabel, avatarLabel, saveLabel] = {
    ru: ['Изменить профиль', 'Имя', 'Аватар', 'Сохранить'],
    kk: ['Профильді өзгерту', 'Аты', 'Аватар', 'Сақтау'],
    en: ['Edit profile', 'Name', 'Avatar', 'Save']
  }[accountLanguage];
  const node = showModal(title, form(
    field(nameLabel, 'name', 'required maxlength="45" value="' + html(account.name) + '"') +
    renderAvatarPickerHtml(account.avatar, accountLanguage, avatarLabel), saveLabel));
  bindForm(node, async data => {
    await accountCall('profile', data);
    await showProfile();
  });
}

function deleteAccount() {
  const node = showModal('Удалить аккаунт?', '<p>Ваш профиль и участие во всех обменах будут удалены.</p>' +
    form(field('Пароль','password','required type="password" autocomplete="current-password"'),'Удалить аккаунт') +
    '<div class="button-row">'+button('Отмена','profile')+'</div>');
  bindForm(node,async data => {
    await accountCall('delete',data);
    location.assign('/');
  });
}

function treeMarkup(group) {
  const colors = ['#cd6266', '#e4bc6b', '#91b9a2', '#b75869'];
  const positions = [[50,25],[43,38],[57,41],[38,51],[50,51],[63,53],[32,64],[44,64],[56,64],[70,66],[25,76],[37,76],[50,76],[62,76],[75,75],[18,83],[44,83],[56,83],[82,83]];
  const allPositions = positions.concat(
    Array.from({ length: 41 }, (_, index) => {
      const ring = Math.floor(index / 9);
      const count = 5 + ring;
      const y = 32 + ring * 12;
      return [50 + ((index + .5) % count / (count - 1) - .5) * (15 + ring * 13), y + index % 3 * 2];
    })
  );
  const previous = previousOrnaments.get(group.code) || new Set();
  const ornaments = group.people.map((person, index) => {
    const [x, y] = allPositions[index];
    return '<i class="ornament' + (previous.has(person.id) ? '' : ' new') + '" title="' + html(person.name) + '" style="--x:' + x + '%;--y:' + y + '%;--ornament:' + colors[index % colors.length] + '"></i>';
  }).join('');
  previousOrnaments.set(group.code, new Set(group.people.map(person => person.id)));
  const gifts = '<span>✦</span>'.repeat(Math.min(group.progress.bought, 11));
  return '<section class="tree-board' + (group.drawn && group.canReveal ? ' festival' : '') + '" aria-label="Ёлка группы"><h2>Наша ёлка</h2><div class="tree" aria-hidden="true">' +
    '<i class="tree-level"></i><i class="tree-level"></i><i class="tree-level"></i><span class="tree-star">✦</span>' +
    ornaments + '<div class="tree-gifts">' + gifts + '</div></div><p class="tree-caption">Участников у ёлки: ' + group.people.length + '</p></section>';
}

function wishList(wishes, avoid) {
  const items = wishes.map(wish => '<li><strong>' + html(wish.title) + '</strong>' +
    (wish.size ? '<span>Размер: ' + html(wish.size) + '</span>' : '') +
    (wish.note ? '<span>' + html(wish.note) + '</span>' : '') +
    (wish.image ? '<img class="wish-product-image" src="' + html(wish.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
    (wish.price ? '<small>' + html(new Intl.NumberFormat('ru',{style:'currency',currency:wish.currency}).format(wish.price)) + '</small>' : '') +
    (wish.link ? '<a href="' + html(wish.link) + '" target="_blank" rel="noopener noreferrer">Посмотреть подарок</a>' : '') + '</li>').join('');
  return (items ? '<ul class="wish-list">' + items + '</ul>' : '<p class="muted">Пожеланий пока нет.</p>') +
    (avoid ? '<p><strong>Что лучше не дарить</strong><br>' + html(avoid) + '</p>' : '');
}

function exchangePanel(group) {
  if (!group.drawn) return '<section class="panel"><h2>Жеребьёвка</h2><p class="muted">' +
    (group.people.length < 3 ? 'Нужно хотя бы 3 участника.' : 'Все могут заранее добавить пожелания.') + '</p>' +
    (group.owner ? '<div class="button-row">' + button('Начать жеребьёвку', 'confirm-draw', 'primary', group.people.length < 3 ? 'disabled' : '') +
      button('Исключения', 'exclusions', 'secondary', group.people.length < 2 ? 'disabled' : '') + '</div>' : '') + '</section>';
  if (!group.me.assignmentOpened) return '<section class="panel gift-action">' + present +
    '<div><h2>Мешок с именами</h2><p class="muted">Подойди к мешку и вытяни свой конверт.</p>' +
    button('Войти в мини-игру', 'unbox', 'primary') + '</div></section>';
  const target = group.target;
  if (!target) return '';
  return '<section class="panel"><h2>Подарок для ' + html(target.name) + ' ' +
    renderAvatarHtml(target.avatar, { size: 128, className: 'inline-avatar', decorative: true, lang: accountLanguage }) + '</h2>' +
    (target.letter ? '<blockquote class="received-letter">'+html(target.letter)+'</blockquote>' : '') +
    wishList(target.wishes, target.avoid) + '<div class="button-row">' +
    button('Написать получателю', 'outgoing') + button('Подобрать подарок', 'recipient-ideas') + button(group.me.bought ? '✓ Подарок куплен' : 'Подарок куплен', 'bought', 'primary', group.me.bought ? 'disabled' : '') +
    '</div></section>';
}

function progressPanel(group) {
  const { bought, got, total } = group.progress;
  const bar = count => '<div class="status-bar" aria-hidden="true"><b style="--progress:' + (count / total * 100) + '%"></b></div>';
  return '<section class="panel"><h2>Общий прогресс</h2><div class="panel-summary"><span>Подарки готовы</span><strong>' + bought + ' из ' + total +
    '</strong></div>' + bar(bought) + '<div class="panel-summary"><span>Подарки вручены</span><strong>' + got + ' из ' + total + '</strong></div>' + bar(got) +
    '<ul class="participants">' + group.people.map(person => '<li>' +
      renderAvatarHtml(person.avatar, { size: 128, className: 'inline-avatar', decorative: true, lang: accountLanguage }) +
      '<span>' + html(person.name) + (person.id === group.me.id ? ' (вы)' : '') + '</span></li>').join('') + '</ul></section>';
}

function inboxPanel(group) {
  if (!group.drawn) return '';
  const messages = group.incoming.filter(message => !message.own).length;
  return '<section class="panel santa-inbox"><h2>Анонимный чат с Сантой</h2><p class="muted">Задайте вопрос своему дарителю. Имя Санты откроется после раскрытия.</p>' +
    (group.reminder ? '<p class="muted">Вручение уже скоро. Проверьте дату вверху.</p>' : '') +
    (group.santa ? '<div class="button-row">' + button('Узнать, кто был Сантой', 'reveal-santa', 'primary') + '</div>' : '') +
    '<div class="button-row">' + button('Написать своему Санте' + (messages ? ' · ' + messages : ''), 'incoming', 'primary') +
    button(group.me.got ? '✓ Подарок получен' : 'Подарок получен', 'got', 'secondary', group.me.got ? 'disabled' : '') +
    (group.me.got ? button('Написать открытку', 'card') : '') +
    (group.owner && group.canReveal && !group.revealed ? button('Раскрыть имена', 'confirm-reveal') : '') +
    '</div></section>';
}

function telegramPanel(group) {
  if (sessions[group.code]?.demo) return '';
  return '<section class="panel"><h2>Telegram</h2><p class="muted">' + (group.telegram
    ? 'Бот подключён: он напишет о жеребьёвке, новых сообщениях и дне вручения.'
    : 'Подключите бота — уведомления о жеребьёвке, сообщениях и вручении придут в Telegram.') + '</p>' +
    (group.telegram ? button('Отключить Telegram', 'tg-unlink') : button('Подключить Telegram', 'tg-link', 'primary')) + '</section>';
}

const money = amount => new Intl.NumberFormat('ru').format(amount) + ' ₸';

function extrasPanel(group) {
  const fund = group.fund;
  const roster = group.roster || [];
  const rosterCopy = group.owner && !group.drawn ?
    '<details class="room-extra" data-room-extra="roster"><summary>Список гостей</summary><p class="muted">' +
    (roster.length ? html(roster.join(', ')) : 'Импортируйте имена из CSV или вставьте список. Гости вступают по коду группы.') +
    '</p>' + button('Импортировать список', 'import-roster') + '</details>' : '';
  const parcel = group.drawn ?
    '<details class="room-extra" data-room-extra="parcel"><summary>Передача подарка по коду</summary><p class="muted">Передайте подарок через пункт выдачи или посредника. Передайте ему код, чтобы получатель подтвердил вручение.</p>' +
    (group.parcel?.outgoing ? '<p>Ваш код передачи <strong>' + html(group.parcel.outgoing.code) + '</strong>' +
      (group.parcel.outgoing.received ? ' · получено' : '') + '</p>' : button('Создать код передачи', 'parcel-create')) +
    (group.parcel?.incoming?.received ? '<p>Получение подтверждено.</p>' :
      group.parcel?.incoming ? button('Ввести код с упаковки', 'parcel-receive') : '') + '</details>' : '';
  const funding = fund ?
    '<details class="room-extra" data-room-extra="fund"><summary>Складчина · ' + html(fund.title) + '</summary><p>Подтверждено <strong>' + money(fund.total) +
    '</strong> из ' + money(fund.goal) + '. Обещано ' + money(fund.promised) + '.</p>' +
    (fund.mine ? '<p>Ваш взнос ' + money(fund.mine.amount) + (fund.mine.confirmed ? ' · внесён' : ' · запланирован') + '</p>' : '') +
    button(fund.mine ? 'Изменить взнос' : 'Добавить взнос', 'pledge') + '</details>' :
    group.owner ? '<details class="room-extra" data-room-extra="fund"><summary>Складчина</summary><p class="muted">Учёт взносов для общего подарка.</p>' +
      button('Начать складчину', 'fund') + '</details>' : '';
  return rosterCopy + parcel + funding;
}

function importRoster() {
  const node = showModal('Список гостей', form(
    '<label class="field">Файл CSV или TXT<input type="file" name="rosterFile" accept=".csv,.txt,text/csv,text/plain"></label>' +
    textarea('Или вставьте по одному имени в строке', 'roster', 3000, (active.roster || []).join('\n')), 'Сохранить список'));
  bindForm(node, async data => {
    const file = data.rosterFile;
    if (file?.size > 16000) throw new Error('Файл списка должен быть до 16 КБ.');
    const contents = file?.size ? await file.text() : data.roster;
    let names = contents.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (file?.size) names = names.map(line => (line.match(/^"((?:""|[^"])*)"/)?.[1]?.replaceAll('""','"') || line.split(/[;,]/)[0]).trim());
    if (/^(имя|фио|name|full name|аты)$/i.test(names[0])) names.shift();
    await change('roster', { names: names.filter(Boolean) });
    modal.close();
    notify('Список гостей сохранён.');
  });
}

function recordFund(mode) {
  const starting = mode === 'fund';
  const mine = active.fund?.mine;
  const contents = starting ? field('Название общего подарка','title','required maxlength="90"') +
    field('Целевая сумма, ₸','goal','type="number" required min="1" max="10000000"') :
    field('Ваш взнос, ₸','amount','type="number" required min="0" max="10000000" value="' + (mine?.amount ?? 0) + '"') +
    '<label class="field"><span><input name="confirmed" type="checkbox"' + (mine?.confirmed ? ' checked' : '') +
    '> Взнос внесён</span></label><p class="muted">Укажите 0, чтобы убрать свой взнос.</p>';
  const node = showModal(starting ? 'Новая складчина' : 'Мой взнос', form(contents, 'Сохранить'));
  bindForm(node, async data => {
    await change(mode, starting ? { title:data.title, goal:data.goal } : { amount:data.amount, confirmed:data.confirmed === 'on' });
    modal.close();
  });
}

function receiveParcel() {
  const node = showModal('Подтвердить вручение', form(
    field('Шесть цифр с упаковки', 'code', 'required inputmode="numeric" maxlength="6" pattern="[0-9]{6}"'), 'Подтвердить'));
  bindForm(node, async data => {
    await change('parcel', { receive:true, code:data.code });
    modal.close();
    notify('Вручение подтверждено.');
  });
}

function revealSanta() {
  if (!active?.santa) return;
  const { santa } = active;
  const node = showModal('Кто был вашим Сантой?', '<div class="reveal-card"><div aria-hidden="true">' +
    renderAvatarHtml(santa.avatar, { size: 256, className: 'reveal-avatar', decorative: true, lang: accountLanguage }) +
    '</div><strong>' + html(santa.name) + '</strong></div>' +
    (active.me.got ? '<div class="button-row">' + button('Поблагодарить с фото', 'card','primary') + '</div>' : ''));
  $('.reveal-card', node).classList.add('reveal-card-open');
}

async function suggestForRecipient() {
  if (!active?.target || !active.me.assignmentOpened) return;
  const { code, target, budget } = active;
  const node = showModal('Подбор для получателя', form(field('Что ему интересно?', 'interests',
    'maxlength="140" placeholder="Например, походы и фотография"'), 'Подобрать подарок') +
    '<div class="recipient-idea" role="status"></div>');
  bindForm(node, async data => {
    const result = $('.recipient-idea', node);
    const preferences = [target.wishes.map(wish => wish.title).join(', '), target.avoid ? 'Не дарить: ' + target.avoid : ''].filter(Boolean).join('. ').slice(0,300);
    const filters = { budget: 'До ' + money(budget), max:budget, recipient:'', vibe:'', mood:'Любой', interest:data.interests || '',
      format:'Любой', occasion:'Новый год', wishes:preferences };
    result.textContent = 'Подбираем подарок…';
    let idea;
    let source = 'Подбор из коллекции';
    try {
      const response = await fetch('/api/gift-idea', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(filters) });
      if (!response.ok) throw Error();
      idea = await response.json();
      if (!idea.title || !idea.description) throw Error();
      source = 'Идея от ИИ';
    } catch {
      const match = pickCatalogIdea(catalog, { ...filters, interest:'' }, seenIdeas);
      idea = match?.idea || { title:'Загляните в вишлист', description:'Выберите одно из пожеланий получателя и проверьте цену перед покупкой.' };
    }
    if (!result.isConnected || active?.code !== code) return;
    result.innerHTML = '<strong>' + html(idea.title) + '</strong><p>' + html(idea.description) + '</p><small>' + source + '</small>';
  });
}

function renderRoom() {
  const group = active;
  const expanded = room.dataset.code === group.code ? new Set(Array.from(room.querySelectorAll('[data-room-extra][open]'), item => item.dataset.roomExtra)) : new Set();
  room.dataset.code = group.code;
  room.innerHTML = '<div class="room-heading"><div><p class="hero-label"><span aria-hidden="true">✧</span> ' +
    (sessions[group.code]?.demo ? 'Демо обмена' : 'Ваш обмен') + '</p><h1 tabindex="-1">' + html(group.title) + '</h1><p>' +
    new Intl.NumberFormat('ru').format(group.budget) + ' ₸ · Жеребьёвка ' + formatDate(group.drawDate) + ' · Вручение ' + formatDate(group.giftDate) +
    '</p></div>' + button('Пригласить · ' + group.code, 'invite') + '</div><div class="room-grid"><div class="room-column">' +
    treeMarkup(group) + progressPanel(group) + extrasPanel(group) + '</div><div class="room-column">' +
    (group.drawn ? '<div class="room-chat-shortcut">' + button('Анонимный чат с Сантой', 'incoming', 'primary') + '</div>' : '') +
    exchangePanel(group) + '<section class="panel"><h2>Письмо Санте</h2><p class="muted">' +
    (group.me.wishes.length || group.me.avoid || group.me.letter ? 'Ваши пожелания сохранены.' : 'Добавьте идеи и укажите, чего лучше избегать.') + '</p>' +
    button(group.me.wishes.length || group.me.avoid || group.me.letter ? 'Изменить пожелания' : 'Написать пожелания', 'wish') + '</section>' +
    inboxPanel(group) + telegramPanel(group) + '</div></div><div class="room-foot"><button class="text-button" data-action="confirm-delete">Удалить мой профиль из группы</button></div>';
  for (const details of room.querySelectorAll('[data-room-extra]')) details.open = expanded.has(details.dataset.roomExtra);
}

function showRoom(group) {
  active = group;
  const url = new URL(location.href);
  url.search = '?room=' + group.code;
  url.hash = '';
  if (location.href !== url.href) history.replaceState(null, '', url);
  renderRoom();
  home.hidden = true;
  room.hidden = false;
  document.body.classList.add('in-room');
  if (modal.open) modal.close();
  window.scrollTo({ top: 0, behavior: 'instant' });
  $('h1', room).focus({ preventScroll: true });
  clearInterval(refreshTimer);
  refreshTimer = setInterval(refreshRoom, 5000);
}

async function loadRoom(code) {
  if (!sessions[code]) return signup('join', code);
  showRoom(await api('/' + code, { token: sessions[code].token }));
}

async function refreshRoom() {
  if (!active || document.hidden) return;
  const previous = active;
  try {
    const group = await api('/' + previous.code, { token: sessions[previous.code].token });
    if (active !== previous || modal.open || JSON.stringify(previous) === JSON.stringify(group)) return;
    active = group;
    renderRoom();
    if (!previous.drawn && group.drawn) notify('Жеребьёвка прошла. Ваш подарок можно открыть.');
    else if (group.incoming.length + group.outgoing.length > previous.incoming.length + previous.outgoing.length) notify('У вас новое сообщение.');
  } catch (error) {
    if (active !== previous || ![401, 404].includes(error.status)) return;
    delete sessions[previous.code];
    saveSessions();
    location.replace('/');
  }
}

async function change(action, body = {}) {
  const code = active.code;
  const result = await api('/' + code + '/' + action, { token: sessions[code].token, body });
  if (action === 'delete') {
    delete sessions[code];
    saveSessions();
    location.replace('/');
    return;
  }
  active = result;
  renderRoom();
}

function wishRow({ title = '', note = '', link = '', size = '', image = '', price = '', currency = '' } = {}) {
  return '<div class="wish-row"><button type="button" class="close" data-action="remove-wish" aria-label="Удалить пожелание">×</button>' +
    field('Что хотелось бы получить', 'title', 'maxlength="100" value="' + html(title) + '"') +
    field('Размер', 'size', 'maxlength="30" value="' + html(size) + '"') +
    field('Цвет или комментарий', 'note', 'maxlength="240" value="' + html(note) + '"') +
    field('Ссылка на подарок', 'link', 'type="url" maxlength="400" value="' + html(link) + '"') +
    '<div class="wish-product">' + button('Подтянуть карточку', 'import-product') +
    '<small class="wish-product-note" role="status">' + (price ? html(price + ' ' + currency) : '') + '</small>' +
    '<input type="hidden" name="image" value="' + html(image) + '"><input type="hidden" name="price" value="' + html(price) +
    '"><input type="hidden" name="currency" value="' + html(currency) + '"></div></div>';
}

async function importProduct(control) {
  const row = control.closest('.wish-row');
  const note = $('.wish-product-note', row);
  const link = $('input[name="link"]', row).value.trim();
  note.textContent = 'Загружаем карточку…';
  try {
    const item = await accountCall('product', { url:link });
    if (!row.isConnected || $('input[name="link"]', row).value.trim() !== link) return;
    for (const name of ['title','image','price','currency']) $('input[name="' + name + '"]', row).value = item[name] ?? '';
    note.textContent = item.price ? item.price + ' ' + item.currency : 'Название добавлено.';
  } catch (error) { note.textContent = error.message; }
}

function compressedCardPhoto(file) {
  if (!file?.size) return Promise.resolve('');
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8000000) {
    return Promise.reject(new Error('Выберите JPEG, PNG или WebP до 8 МБ.'));
  }
  return createImageBitmap(file).then(bitmap => {
    try {
      const canvas = document.createElement('canvas');
      const factor = Math.min(1, 400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * factor));
      canvas.height = Math.max(1, Math.round(bitmap.height * factor));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', .65);
      if (data.length > 85000) throw new Error('Фото слишком детальное. Выберите другое фото.');
      return data;
    } finally { bitmap.close(); }
  });
}

function editWishes() {
  const { wishes, avoid, letter = '' } = active.me;
  const flakes = Array.from({ length: 32 }, (_, index) =>
    '<i style="--x:' + ((index * 37 + 3) % 100) + '%;--size:' + (2 + index % 5) + 'px;--duration:' + (4 + index % 7) +
    's;--delay:-' + ((index * 13) % 73 / 10) + 's;--drift:' + (index % 2 ? 28 : -32) + 'px"></i>').join('');
  const decorations = '<div class="letter-launch"><div class="letter-snow" aria-hidden="true">' + flakes + '</div><button class="letter-envelope" type="button" data-action="open-letter">' +
    '<span class="letter-envelope-body" aria-hidden="true"><i class="letter-preview-sheet"></i><i class="letter-envelope-front"></i>' +
    '<i class="letter-flap"></i><i class="letter-wax">✦</i></span><span class="letter-envelope-label">Открыть конверт</span></button></div>';
  const paper = '<section class="santa-paper" hidden><div class="letter-stamp" aria-hidden="true">✧</div>' +
    '<p class="letter-greeting">Дорогой Санта,</p>' +
    form('<label class="letter-writing"><span class="letter-field-label">Текст письма</span>' +
      '<textarea name="letter" maxlength="1800" placeholder="В этом году я мечтаю…">' + html(letter) + '</textarea></label>' +
      '<details class="letter-details"' + (wishes.length || avoid ? ' open' : '') + '><summary>Подарки, размеры и ссылки</summary>' +
      '<div class="wish-rows">' + (wishes.length ? wishes.map(wishRow).join('') : wishRow()) + '</div>' +
      '<div>' + button('Добавить пожелание', 'add-wish') + '</div>' +
      textarea('Что лучше не дарить', 'avoid', 450, avoid) + '</details>', 'Готово') + '</section>';
  const node = showModal('Письмо Санте',
    '<div class="letter-workspace" data-phase="sealed">' + decorations + paper +
    '<div class="letter-delivery" aria-hidden="true"><span class="letter-slot"></span>' +
    '<span class="letter-flight">✦</span><span class="letter-sparks">✧　✦　✧</span></div></div>');
  modal.classList.add('letter-modal');
  const workspace = $('.letter-workspace', node);
  node.addEventListener('input', event => {
    if (event.target.name !== 'link') return;
    const row = event.target.closest('.wish-row');
    for (const name of ['image','price','currency']) $('input[name="' + name + '"]', row).value = '';
    $('.wish-product-note', row).textContent = '';
  });
  $('.letter-envelope', workspace).focus();
  bindForm(node, async (data, formNode) => {
    const items = Array.from(formNode.querySelectorAll('.wish-row'), row => Object.fromEntries(
      Array.from(row.querySelectorAll('input'), input => [input.name, input.value.trim()])
    )).filter(wish => wish.title || wish.note || wish.link || wish.size);
    await change('wish', { wishes: items, avoid: data.avoid, letter: data.letter });
    if (workspace.isConnected && modal.open) {
      if (!reduced.matches) {
        formNode.inert = true;
        node.scrollTop = 0;
        modal.scrollTop = 0;
        workspace.dataset.phase = 'sent';
        await new Promise(resolve => setTimeout(resolve, 2050));
      }
      if (workspace.isConnected && modal.open) modal.close();
    }
    notify('Письмо Санте в почтовом ящике.');
  });
}

async function openLetter(control) {
  const workspace = control.closest('.letter-workspace');
  if (workspace.dataset.phase !== 'sealed') return;
  workspace.dataset.phase = 'opening';
  if (!reduced.matches) await new Promise(resolve => setTimeout(resolve, 900));
  if (!workspace.isConnected || !modal.open) return;
  $('.letter-launch', workspace).hidden = true;
  const paper = $('.santa-paper', workspace);
  paper.hidden = false;
  workspace.dataset.phase = 'writing';
  paper.querySelector('textarea').focus({ preventScroll: true });
}

function editExclusions() {
  const people = new Map(active.people.map(person => [person.id, person.name]));
  const list = active.exclusions.map(([a, b]) => '<li><span>' + html(people.get(a)) + ' и ' + html(people.get(b)) + '</span>' +
    '<button type="button" class="close" data-action="remove-rule" data-a="' + a + '" data-b="' + b + '" aria-label="Удалить исключение">×</button></li>').join('');
  const picker = (label, name) => '<label class="field">' + label + '<select name="' + name + '" required><option value="">Выберите</option>' +
    [...people].map(([id, entry]) => '<option value="' + id + '">' + html(entry) + '</option>').join('') + '</select></label>';
  const node = showModal('Исключения', '<p class="muted">Выбранные участники не будут дарить подарки друг другу.</p>' +
    (list ? '<ul class="exclusions">' + list + '</ul>' : '') +
    form('<div class="fields-two">' + picker('Первый участник', 'a') + picker('Второй участник', 'b') + '</div>', 'Добавить исключение'));
  bindForm(node, async data => {
    await change('exclude', data);
    editExclusions();
  });
}

function chat(direction, card = false) {
  const isGiver = direction === 'giver';
  const messages = isGiver ? active.outgoing : active.incoming;
  const other = isGiver ? active.target.name : (active.santa?.name || 'Тайный Санта');
  const log = messages.map(message => '<li class="' + (message.own ? 'own ' : '') + (message.type === 'card' ? 'card' : '') + '"><b>' +
    (message.type === 'card' ? '✦ Открытка · ' : '') + html(message.own ? 'Вы' : other) + '</b>' + html(message.text) + (message.photo ? '<img class="card-photo" src="' + html(message.photo) + '" alt="Фото подарка" loading="lazy">' : '') + '</li>').join('');
  const node = showModal(card ? 'Открытка для Санты' : isGiver ? 'Чат с получателем' : 'Анонимный чат с Сантой', (log ? '<ul class="chat-log" aria-label="Переписка">' + log + '</ul>' :
    '<p class="muted">Сообщений пока нет.</p>') +
    form('<label class="field">' + (card ? 'За что хотите поблагодарить?' : isGiver ? 'Сообщение получателю' : 'Сообщение своему Санте') + '<textarea name="text" maxlength="550" required></textarea></label>' +
      (card ? '<label class="field">Фото подарка (по желанию)<input type="file" name="photoFile" accept="image/jpeg,image/png,image/webp"></label>' : '<div>' + button('Обновить сообщения', isGiver ? 'outgoing' : 'incoming') + '</div>'), card ? 'Отправить открытку' : 'Отправить'));
  const logNode = $('.chat-log', node);
  if (logNode) logNode.scrollTop = logNode.scrollHeight;
  bindForm(node, async data => {
    const photo = card ? await compressedCardPhoto(data.photoFile) : '';
    await change(photo ? 'cardphoto' : 'message', { text: data.text, direction, card, ...(photo ? { photo } : {}) });
    chat(direction);
    if (card) notify('Открытка отправлена вашему Санте.');
  });
}

function confirmChange(action, title, copy, label) {
  const node = showModal(title, form('<p>' + copy + '</p>', label));
  bindForm(node, async () => {
    await change(action);
    modal.close();
    if (action === 'draw') notify('Жеребьёвка прошла. Откройте свой подарок.');
  });
}

function invite() {
  const url = new URL('/?join=' + active.code, location.origin);
  showModal('Пригласить участников', '<p>Отправьте друзьям код <strong>' + active.code + '</strong> или ссылку.</p>' +
    field('Ссылка-приглашение', 'inviteLink', 'readonly value="' + html(url.href) + '"') + '<br>' + button('Скопировать ссылку', 'copy', 'primary'));
}

function setupIntro() {
  const section = [...home.children].some(panel => panel.id && '#' + panel.id === location.hash);
  const query = new URLSearchParams(location.search);
  if (section || query.has('room') || query.has('join') || home.hidden || intro.open) return;
  introRun++;
  home.scrollLeft = 0;
  introBusy = false;
  introPrepared = false;
  intro.classList.remove('finish', 'match-cut', 'title-frame');
  video.src = $('meta[name="intro-video"]')?.content || video.dataset.source;
  video.hidden = false;
  video.muted = true;
  const matchGiftStar = !$('meta[name="intro-video"]')?.content;
  video.onended = () => finishIntro(matchGiftStar);
  video.onerror = closeIntro;
  const frame = intro.querySelector('.topper-frame');
  delete frame.dataset.ready;
  intro.classList.remove('topper-active');
  video.ontimeupdate = () => { if (matchGiftStar && !introBusy) updateGiftFrame(video.currentTime); };
  video.onplaying = () => {
    if (matchGiftStar && video.requestVideoFrameCallback && introFrame === null) {
      introFrame = video.requestVideoFrameCallback(watchGiftFrame);
    }
  };
  document.body.classList.add('intro-playing');
  intro.showModal();
  video.focus({ preventScroll: true });
  playIntro();
}

function watchGiftFrame(_now, { mediaTime }) {
  introFrame = null;
  if (!intro.open || introBusy) return;
  updateGiftFrame(mediaTime);
  introFrame = video.requestVideoFrameCallback(watchGiftFrame);
}

function updateGiftFrame(mediaTime) {
  if (!intro.open) return;
  if (!introPrepared && mediaTime >= 3.35) {
    introPrepared = true;
    document.dispatchEvent(new Event('winter:prepare'));
  }
  if (mediaTime >= 6) intro.classList.add('title-frame');
  const frame = intro.querySelector('.topper-frame');
  if (frame.dataset.ready && mediaTime >= 6 && mediaTime < 6.4) intro.classList.add('topper-active');
  if (!intro.classList.contains('topper-active')) return;
  const fade = (value, duration) => {
    const u = Math.max(0, Math.min(1, value / duration));
    return u * u * (3 - 2 * u);
  };
  frame.style.setProperty('--spark', fade(mediaTime - 6.3, .65));
  frame.style.setProperty('--caption', fade(mediaTime - 6.98, .30) * (1 - fade(mediaTime - 8.28, .22)));
}

async function playIntro() {
  const run = introRun;
  introPlay.hidden = true;
  try {
    await video.play();
    if (run === introRun && document.activeElement === introPlay) video.focus({ preventScroll: true });
  } catch (error) {
    if (run !== introRun || introBusy) return;
    if (error.name === 'NotAllowedError') {
      introPlay.hidden = false;
      introPlay.focus({ preventScroll: true });
    } else {
      closeIntro();
    }
  }
}

function closeIntro() {
  clearTimeout(introTimer);
  if (introFrame !== null) video.cancelVideoFrameCallback(introFrame);
  introFrame = null;
  introRun++;
  video.pause();
  introPlay.hidden = true;
  if (intro.open) intro.close();
  document.body.classList.remove('intro-playing');
  document.dispatchEvent(new Event('winter:enter'));
}

function finishIntro(matchGiftStar = false) {
  if (introBusy || !intro.open) return;
  introBusy = true;
  if (reduced.matches && !matchGiftStar) return closeIntro();
  if (matchGiftStar) {
    video.pause();
    intro.classList.add('match-cut');
  }
  intro.classList.add('finish');
  document.body.classList.remove('intro-playing');
  document.dispatchEvent(new Event('winter:enter'));
  introTimer = setTimeout(closeIntro, matchGiftStar ? 1850 : 930);
}

async function runDemo() {
  const existing = Object.entries(sessions).find(([, session]) => session.demo);
  if (existing) return loadRoom(existing[0]);
  const result = await api('', { anonymous:true, body: {
    title: 'Зимний вечер', name: 'Вы', avatar: 'ded-moroz', budget: 5000, drawDate: dateInput(0), giftDate: dateInput(0)
  } });
  const base = '/' + result.group.code;
  const people = await Promise.all([
    api(base + '/join', { anonymous:true, body: { name: 'Амина', avatar: 'snegurochka' } }),
    api(base + '/join', { anonymous:true, body: { name: 'Данияр', avatar: 'bear' } })
  ]);
  const giftIdeas = [{ title: 'Блокнот с плотной бумагой', note: 'Лучше без разлиновки' }, { title: 'Набор для какао', note: 'Тёмный шоколад и маршмеллоу' }];
  await Promise.all(people.map((entry, index) => api(base + '/wish', { anonymous:true, token: entry.token, body: { wishes: [giftIdeas[index]] } })));
  result.group = await api(base + '/draw', { anonymous:true, body: {}, token: result.token });
  remember(result, true);
}

const giftIdeas = {
  small: {
    cozy: [
      ['Чай с мандарином', 'Пакет ароматного чая, сушёный мандарин и записка, когда его заварить.'],
      ['Кружка для зимы', 'Простая керамическая кружка с пакетиком какао внутри.'],
      ['Тёплые носки', 'Мягкая пара в любимом цвете получателя.']
    ],
    creative: [
      ['Карманный скетчбук', 'Небольшой блокнот и мягкий карандаш для быстрых зарисовок.'],
      ['Чистые открытки', 'Несколько листов плотной бумаги и маркер для своих открыток.'],
      ['Бусины на браслет', 'Подберите два любимых цвета получателя и добавьте шнурок.']
    ],
    play: [
      ['Карточки для шарад', 'Напишите десять смешных заданий и положите их в конверт.'],
      ['Колода карт', 'Добавьте записку с правилами одной из своих любимых игр.'],
      ['Мини-головоломка', 'Задачка, которую удобно взять с собой в дорогу.']
    ]
  },
  medium: {
    cozy: [
      ['Какао на двоих', 'Какао, маршмеллоу и две маленькие шоколадки в одной коробке.'],
      ['Вечер с книгой', 'Книга из вишлиста, закладка и несколько пакетиков чая.'],
      ['Кухня пахнет зимой', 'Формочка для печенья, корица и ваш любимый рецепт.']
    ],
    creative: [
      ['Маленькая акварель', 'Несколько цветов, кисть и бумага для первого рисунка.'],
      ['Набор для коллажа', 'Цветная бумага, узорчатый скотч и плотный блокнот.'],
      ['Глина для поделок', 'Самозатвердевающая глина и идеи двух простых фигурок.']
    ],
    play: [
      ['Игра на один вечер', 'Компактная карточная игра, которую легко объяснить друзьям.'],
      ['Пазл на каникулы', 'Небольшой пазл с рисунком на близкую получателю тему.'],
      ['Домашняя викторина', 'Набор вопросов для компании и маленький приз для победителя.']
    ]
  },
  large: {
    cozy: [
      ['Тёплый вечер', 'Небольшой плед, чай и записка с советом, что посмотреть вечером.'],
      ['Кофе по дороге', 'Термокружка и небольшая пачка любимого кофе получателя.'],
      ['Уютная кухня', 'Две керамические пиалы и домашняя смесь для какао.']
    ],
    creative: [
      ['Линогравюра дома', 'Небольшой стартовый набор для печати своих открыток.'],
      ['Нитки и пяльцы', 'Набор для вышивки с понятной схемой и двумя оттенками на выбор.'],
      ['Пленэр в кармане', 'Складная палитра, бумага и кисть с резервуаром.']
    ],
    play: [
      ['Настолка для компании', 'Подберите игру на нужное число человек и любимую длительность партии.'],
      ['Собери и разгадай', 'Механическая головоломка с деталями, которые можно собрать самому.'],
      ['Игровой вечер', 'Карточная игра, записка с приглашением и что-нибудь к чаю.']
    ]
  }
};

let ideaTurn = 0;
let giftRequest;
const recentIdeas = [];
const themes = {
  'Музыка': ['любимые альбомы', 'концертные афиши', 'зимние плейлисты', 'редкие записи'],
  'Кино': ['любимые фильмы', 'кинопостеры', 'саундтреки', 'герои мультфильмов'],
  'Книги': ['любимые книги', 'обложки', 'литературные герои', 'местные книжные магазины'],
  'Фото': ['городские детали', 'семейные кадры', 'зимний свет', 'снимки с прогулок'],
  'Путешествия': ['любимые маршруты', 'необычные места рядом', 'карты городов', 'поездки выходного дня']
};
const customInterests = [[/джаз|музык|гитар|плейлист/i,'Музыка'],[/кино|фильм/i,'Кино'],[/книг|чтени/i,'Книги'],[/фото|снимк/i,'Фото'],[/поход|поездк|путешеств/i,'Путешествия']];
function giftFilters() {
  const label = id => $(id).selectedOptions[0].textContent;
  return { budget: label('#gift-budget'), max: Number($('#gift-budget').value),
    recipient: $('#gift-recipient').value, recipientLabel: label('#gift-recipient'),
    vibe: $('#gift-vibe').value, vibeLabel: label('#gift-vibe'),
    interest: $('#gift-interest').value, format: label('#gift-format'), occasion: label('#gift-occasion'), wishes: $('#gift-custom').value.trim() };
}

// gift-picker:start
const giftTiers = [3000, 5000, 7000, 10000, 20000, 50000];
const interestPatterns = {
  'Музыка': /музык|плейлист|винил|гитар|наушник|колонк/i,
  'Кино': /кино|фильм|проектор|постер/i,
  'Книги': /книг|чтени|закладк/i,
  'Фото': /фото|снимк|камер|альбом/i,
  'Путешествия': /путешеств|чемодан|карт[аы]|поездк|дорог|рюкзак/i
};
const occasionFinish = {'Новый год':'Добавьте пожелание на будущий год.', 'День рождения':'Вложите личное поздравление имениннику.', 'Просто так':'Оставьте записку о том, что напомнило вам о человеке.'};
let catalog = [];

const seenIdeas = new Map();
const formatPatterns = {
  'Своими руками': /своими руками|самодельн|собери сам|сдела[йть]|набор для творчества/i,
  'Впечатление': /билет|мастер-класс|абонемент|квест|посещени|прогулк/i
};
const wordStems = text => (String(text).toLowerCase().match(/[а-яёa-z]{4,}/g) || []).map(word => word.slice(0, Math.max(4, word.length - 2)));
function pickCatalogIdea(ideas, filters, seen) {
  let relaxed = false;
  let pool = ideas.filter(idea => idea.budget <= filters.max);
  const narrow = test => {
    const next = pool.filter(test);
    if (next.length) pool = next; else relaxed = true;
  };
  const text = idea => (idea.title + ' ' + idea.description).toLowerCase();
  if (filters.recipient) narrow(idea => idea.tags.includes(filters.recipient));
  if (filters.vibe) narrow(idea => idea.tags.includes(filters.vibe));
  if (filters.interest) narrow(idea => interestPatterns[filters.interest]?.test(text(idea)));
  if (formatPatterns[filters.format]) narrow(idea => formatPatterns[filters.format].test(text(idea)));
  else if (filters.format === 'Вещь') narrow(idea => !formatPatterns['Впечатление'].test(text(idea)));
  const excluded = String(filters.wishes).match(/(?:без|не дарить|исключить)\s+([^,.!?]+)/gi) || [];
  const blocked = wordStems(excluded.map(phrase => phrase.replace(/^(?:без|не дарить|исключить)\s+/i, '')).join(' '));
  if (blocked.length) pool = pool.filter(idea => !blocked.some(stem => text(idea).includes(stem)));
  const stems = wordStems(String(filters.wishes).replace(/(?:без|не дарить|исключить)\s+[^,.!?]+/gi, ''));
  if (stems.length) narrow(idea => stems.some(stem => text(idea).includes(stem)));
  const low = giftTiers[giftTiers.indexOf(filters.max) - 1] || 0;
  const near = pool.filter(idea => idea.budget >= low);
  if (near.length >= 3) pool = near;
  if (!pool.length) return null;
  const key = [filters.max, filters.recipient, filters.vibe, filters.interest, filters.format, filters.wishes].join('|');
  const used = seen.get(key) || new Set();
  let fresh = pool.filter(idea => !used.has(idea.title));
  if (!fresh.length) { used.clear(); fresh = pool; }
  const idea = fresh[Math.floor(Math.random() * fresh.length)];
  used.add(idea.title);
  seen.set(key, used);
  return { idea, relaxed, total: pool.length };
}
// gift-picker:end
function collectionIdea(filters) {
  const interest = filters.interest || customInterests.find(([pattern]) => pattern.test(filters.wishes))?.[1];
  const n = ideaTurn;
  const mood = {cozy:'cozy', romantic:'cozy', practical:'cozy', fun:'play', geek:'play', sport:'play'}[filters.vibe] || 'cozy';
  const budgetKey = filters.max <= 3000 ? 'small' : filters.max <= 7000 ? 'medium' : 'large';
  const format = filters.format === 'Любой' ? ['Вещь','Впечатление','Своими руками'][n % 3] : filters.format;
  const theme = (themes[interest] || {cozy:['зимние вечера','любимые места дома','семейные истории','маленькие радости'],creative:['узоры','коллажи','скетчи','цвета зимы'],play:['загадки','настольные игры','викторины','головоломки']}[mood])[Math.floor(n/3) % 4];
  const packs = {
    'Своими руками': [['Мини-зин','Сложите из листа книжку на восемь страниц и заполните её рисунками'],['Карточки на память','Сделайте шесть двусторонних карточек с иллюстрациями и подписями'],['Календарь на стол','Соберите перекидные листы на кольце, по одному сюжету на месяц']],
    'Впечатление': [['Маршрут-сюрприз','Наметьте три остановки для совместной прогулки и подготовьте для каждой одно задание'],['Вечер открытий','Пригласите человека на вечер, где каждый приносит три находки и рассказывает о них'],['Фотоохота','Подготовьте список из пяти кадров и вдвоём отправьтесь искать сюжеты']],
    'Вещь': [['Набор открыток','Найдите небольшую серию открыток у иллюстратора'],['Карманный блокнот','Подберите блокнот с подходящей обложкой и заполните первую страницу'],['Мини-принт','Выберите авторскую иллюстрацию небольшого формата']]
  };
  const [title, how] = packs[format][Math.floor(n / (filters.format === 'Любой' ? 3 : 1)) % 3];
  const finish = occasionFinish[filters.occasion];
  if (!interest && !filters.wishes && format === 'Вещь') {
    const base = giftIdeas[budgetKey][mood][Math.floor(n/3)%3];
    return [base[0],base[1]+' '+finish];
  }
  const scale = {small:'Ограничьтесь одной деталью и сделайте упаковку сами.',medium:'Дополните подарок небольшой тематической открыткой.',large:'Добавьте к основной идее небольшой альбом на ту же тему.'}[budgetKey];
  return [title+' · '+theme, how+'. Тема — '+theme+'. '+scale+' '+finish];
}
function showGift(pair, filters, source, price) {
  $('#idea-budget').textContent = price ? 'До ' + new Intl.NumberFormat('ru').format(price) + ' ₸' : filters.budget;
  $('#idea-title').textContent = pair[0];
  $('#idea-description').textContent = pair[1];
  $('#gift-source').textContent = source;
}
function catalogGift(filters) {
  const found = catalog.length && pickCatalogIdea(catalog, filters, seenIdeas);
  if (!found) {
    if (catalog.length) return { pair: ['Подходящих идей пока нет', 'Попробуйте изменить фильтры или уточнить пожелания.'], source: 'Подбор из коллекции' };
    return { pair: collectionIdea(filters), source: 'Подбор из коллекции' };
  }
  const { idea, relaxed, total } = found;
  return {
    pair: [idea.title, idea.description + ' ' + occasionFinish[filters.occasion]], price: idea.budget,
    source: 'Подбор из коллекции · ' + catalog.length + ' идей' + (relaxed ? ' · точных совпадений нет, показаны близкие' : ' · подходит ' + total)
  };
}
function renderIdea() {
  giftRequest?.abort();
  const filters = giftFilters();
  const { pair, price, source } = catalogGift(filters);
  showGift(pair, filters, source, price);
}
(window.__giftIdeas ? Promise.resolve(window.__giftIdeas) : fetch('/gift-ideas.json').then(response => response.ok ? response.json() : []))
  .then(list => {
    catalog = (Array.isArray(list) ? list : []).filter(idea => idea && typeof idea.title === 'string' && typeof idea.description === 'string' &&
      Number.isFinite(idea.budget) && Array.isArray(idea.tags));
    if (catalog.length && !giftRequest) renderIdea();
  })
  .catch(() => {});
async function nextGift() {
  giftRequest?.abort();
  const controller = new AbortController(); giftRequest = controller;
  const filters = giftFilters(); ideaTurn++;
  const showCatalog = () => {
    const { pair, price, source } = catalogGift(filters);
    showGift(pair, filters, source, price);
  };
  if (location.protocol === 'file:') return showCatalog();
  $('#gift-source').textContent = 'Подбираем подарок…';
  try {
    const res = await fetch('/api/gift-idea', {method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({budget:filters.budget, mood:filters.vibeLabel, interest:filters.interest, format:filters.format, occasion:filters.occasion,
        wishes:filters.wishes, recipient:filters.recipientLabel, recent:recentIdeas.slice(-15)}),signal:controller.signal});
    if (!res.ok) throw Error();
    const result = await res.json();
    if (controller.signal.aborted) return;
    if (!result.title || !result.description || recentIdeas.includes(result.title)) throw Error();
    recentIdeas.push(result.title); if (recentIdeas.length > 20) recentIdeas.shift();
    showGift([result.title,result.description],filters,'Идея от ИИ');
  } catch {
    if (!controller.signal.aborted) showCatalog();
  }
}


// The three envelopes stage the same private result already assigned by the server.
let lobbyHero = 0;
try {
  lobbyHero = resolveHeroIndex(localStorage.getItem('podyolkoy.lobbyHero'));
} catch { /* private browsing */ }

function drawPuppet(hero, player = false) {
  return '<span class="draw-puppet hero-' + resolveHeroIndex(hero) + (player ? ' draw-player' : '') + '" aria-hidden="true"></span>';
}

function openDrawGame() {
  if (!active?.drawn || !active.target) return;
  const [title, enterLabel] = {
    ru: ['Выбери героя', 'Войти в лобби'],
    kk: ['Кейіпкерді таңда', 'Лоббиге кіру'],
    en: ['Choose your hero', 'Enter lobby']
  }[accountLanguage];
  const node = showModal(title,
    '<div class="draw-hero-picker" data-code="' + html(active.code) + '">' +
    HEROES.map((hero, index) => {
      const name = heroName(index, accountLanguage);
      const desc = heroDescription(index, accountLanguage);
      const selected = index === lobbyHero;
      return '<button type="button" class="draw-hero-option' + (selected ? ' is-reacting' : '') + '" data-action="draw-select-hero" data-hero="' + index + '" aria-pressed="' + selected + '" style="--hero-accent:' + hero.accent + '">' +
        drawPuppet(index) + '<strong>' + html(name) + '</strong><small>' + html(desc) + '</small></button>';
    }).join('') + '</div>' +
    '<div class="button-row">' + button(enterLabel, 'draw-enter', 'primary') + '</div>');
  modal.classList.add('hero-modal');
  $('.draw-hero-option[aria-pressed="true"]', node).focus();
}

function selectLobbyHero(control) {
  const picked = Number(control.dataset.hero);
  if (!Number.isInteger(picked) || !HEROES[picked]) return;
  lobbyHero = picked;
  try { localStorage.setItem('podyolkoy.lobbyHero', String(picked)); } catch { /* private browsing */ }
  for (const option of control.closest('.draw-hero-picker').querySelectorAll('button')) {
    const isThis = option === control;
    option.setAttribute('aria-pressed', isThis);
    option.classList.remove('is-reacting');
    if (isThis && !reduced.matches) {
      void option.offsetWidth;
      option.classList.add('is-reacting');
    }
  }
}

function enterDrawLobby() {
  const picker = $('.draw-hero-picker', modal);
  if (!active?.drawn || !active.target || picker?.dataset.code !== active.code) return;
  const { people, me, code } = active;
  const cast = people.filter(member => member.id !== me.id).slice(0, 5);
  const title = { ru: 'Мешок с именами', kk: 'Есімдер салынған қап', en: 'Bag with Names' }[accountLanguage];
  const node = showModal(title,
    '<div class="draw-game" data-code="' + html(code) + '" data-stage="roam">' +
    '<div class="mg-mount"></div>' +
    '<p class="draw-instruction mg-bag-hint" role="status" hidden></p>' +
    '<div class="draw-next"></div></div>');
  modal.classList.add('game-modal');
  const game = $('.draw-game', node);
  const mountEl = $('.mg-mount', game);

  const openBagStage = () => {
    if (!game.isConnected || active?.code !== code) return;
    game.dataset.stage = 'choose';
    mountEl.hidden = true;
    const hint = $('.mg-bag-hint', game);
    hint.hidden = false;
    hint.textContent = { ru: 'Выбери один конверт.', kk: 'Бір конвертті таңдаңыз.', en: 'Choose an envelope.' }[accountLanguage];
    $('.draw-next', game).innerHTML = ['✦', '❄', '☾'].map((mark, i) =>
      '<button type="button" class="draw-envelope" data-action="draw-envelope" aria-label="Вытянуть конверт ' + (i + 1) + '"><span aria-hidden="true">' + mark + '</span></button>').join('');
    $('.draw-envelope', game).focus();
  };

  activeMiniGame = mountMiniGame({
    container: mountEl,
    playerName: me.name,
    initialHero: lobbyHero,
    npcs: cast,
    lang: accountLanguage,
    reducedMotion: reduced.matches,
    onHeroChange: nextHero => {
      lobbyHero = nextHero;
      try { localStorage.setItem('podyolkoy.lobbyHero', String(nextHero)); } catch { /* private browsing */ }
    },
    onOpenBag: openBagStage,
    onClose: () => modal.close()
  });
}

const lobbyKeys = {
  KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',
  KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',Space:'jump'
};

function enableLobby(game) {
  const player = $('.draw-player',game);
  const field = $('.draw-set',game);
  const trail = $('.draw-trail',game);
  const instruction = $('.draw-instruction',game);
  const initialHint = instruction.textContent;
  const input = new Map();
  const listeners = new AbortController();
  const {signal} = listeners;
  let x = 16, y = 81, vx = 0, vy = 0, height = 0, velocity = 0, previous = 0, near = false;
  let distanceWalked = 0, leftFoot = false;
  const bagDistance = (px,py) => Math.hypot(px - 85,(py - 87) * 1.4);
  function footprint() {
    if (reduced.matches) return;
    const mark = document.createElement('i');
    mark.style.left = (x + (leftFoot ? -.8 : .8)) + '%';
    mark.style.top = (y + (leftFoot ? -.9 : .9)) + '%';
    leftFoot = !leftFoot;
    trail.append(mark);
    if (trail.childElementCount > 18) trail.firstElementChild.remove();
  }
  const pressed = direction => Array.from(input.values()).includes(direction);
  function join(key,direction) {
    input.set(key,direction);
    if (direction === 'jump' && height === 0) velocity = 175;
  }
  game.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = lobbyKeys[event.code];
    if (!direction || (direction === 'jump' && event.target.closest('button'))) return;
    event.preventDefault();
    if (!event.repeat) join(event.code,direction);
  },{signal});
  window.addEventListener('keyup', event => input.delete(event.code),{signal});
  window.addEventListener('blur', () => input.clear(),{signal});
  for (const control of game.querySelectorAll('[data-direction]')) {
    let held = false;
    control.addEventListener('pointerdown', event => {
      held = true;
      control.setPointerCapture(event.pointerId);
      join(event.pointerId,control.dataset.direction);
    },{signal});
    control.addEventListener('lostpointercapture', event => input.delete(event.pointerId),{signal});
    control.addEventListener('click', event => {
      if (held && event.detail) { held = false; return; }
      const direction = control.dataset.direction;
      join(control,direction);
      setTimeout(() => input.delete(control),130);
    },{signal});
  }
  function update(time) {
    if (!game.isConnected || !modal.open || game.dataset.stage !== 'roam') {
      listeners.abort();
      player.classList.remove('is-walking');
      return;
    }
    const dt = previous ? Math.min(.04,(time - previous) / 1000) : 0;
    previous = time;
    const dx = Number(pressed('right')) - Number(pressed('left'));
    const dy = Number(pressed('down')) - Number(pressed('up'));
    const magnitude = Math.hypot(dx,dy) || 1;
    const response = 1 - Math.exp(-dt * (dx || dy ? 9 : 6));
    vx += (43 * dx / magnitude - vx) * response;
    vy += (30 * dy / magnitude - vy) * response;
    const nextX = Math.max(8,Math.min(92,x + vx * dt));
    const nextY = Math.max(57,Math.min(96,y + vy * dt));
    const wall = bagDistance(x,y);
    let travelled = 0;
    if (bagDistance(nextX,y) >= Math.min(wall,12)) {
      travelled += Math.abs(nextX - x);
      x = nextX;
    } else vx = 0;
    if (bagDistance(x,nextY) >= Math.min(bagDistance(x,y),12)) {
      travelled += Math.abs(nextY - y);
      y = nextY;
    } else vy = 0;
    if (dt && (height > 0 || velocity > 0)) {
      const landing = height > 0;
      height = Math.max(0,height + velocity * dt);
      velocity = height ? velocity - 465 * dt : 0;
      if (landing && !height) {
        footprint();
        if (!reduced.matches) player.animate?.(
          [{scale:'1.06 .92'},{scale:'1 1'}],{duration:170,easing:'ease-out'});
      }
    }
    if (!height) {
      distanceWalked += travelled;
      if (distanceWalked >= 3.6) { footprint(); distanceWalked = 0; }
    }
    field.style.setProperty('--x',x+'%');
    field.style.setProperty('--y',y+'%');
    field.style.setProperty('--jump',height+'px');
    field.style.setProperty('--depth',.67 + (y - 57) / 100);
    field.style.setProperty('--shadow',Math.max(.18,.63-height/90));
    if (dx) player.style.setProperty('--facing',Math.sign(dx));
    player.style.zIndex = y > 87 ? '4' : '2';
    player.classList.toggle('is-walking',Math.hypot(vx,vy) > 3 && !height);
    const inRange = bagDistance(x,y) < 18 && height < 12;
    if (inRange !== near) {
      near = inRange;
      game.toggleAttribute('data-near',near);
      instruction.textContent = near ? 'Мешок рядом. Нажми на него.' : initialHint;
    }
    requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
}

function openDrawBag(control) {
  const game = control.closest('.draw-game');
  if (game.dataset.stage !== 'roam' || active?.code !== game.dataset.code) return;
  const instruction = $('.draw-instruction',game);
  if (!game.hasAttribute('data-near')) {
    instruction.textContent = 'Подойди ближе к мешку.';
    $('.draw-set',game).focus();
    return;
  }
  game.dataset.stage = 'choose';
  instruction.textContent = 'Выбери один конверт.';
  $('.draw-next',game).innerHTML = ['✦','❄','☾'].map((mark,i) =>
    '<button type="button" class="draw-envelope" data-action="draw-envelope" aria-label="Вытянуть конверт '+(i+1)+'"><span aria-hidden="true">'+mark+'</span></button>').join('');
  $('.draw-envelope',game).focus();
}

async function pickEnvelope(control) {
  const game = control.closest('.draw-game');
  if (game.dataset.stage !== 'choose' || active?.code !== game.dataset.code) return;
  game.dataset.stage = 'open';
  control.classList.add('is-picked');
  game.querySelectorAll('.draw-envelope').forEach(item => { item.disabled = true; });
  $('.draw-instruction',game).textContent = 'Открываем конверт…';
  if (!reduced.matches) await new Promise(resolve => setTimeout(resolve,720));
  if (!game.isConnected || !modal.open || active?.code !== game.dataset.code || !active.target) return;
  try {
    const result = await api('/' + active.code + '/openassignment', { token: sessions[active.code].token, body: {} });
    if (!game.isConnected || !modal.open || active?.code !== result.code) return;
    active = result;
    renderRoom();
  } catch {
    game.dataset.stage = 'choose';
    control.classList.remove('is-picked');
    game.querySelectorAll('.draw-envelope').forEach(item => { item.disabled = false; });
    $('.draw-instruction',game).textContent = 'Не удалось сохранить открытие. Нажмите на конверт ещё раз.';
    control.focus();
    return;
  }
  game.dataset.stage = 'result';
  $('.draw-instruction',game).textContent = 'Ты даришь подарок';
  $('.draw-next',game).innerHTML = '<p class="draw-result">' +
    renderAvatarHtml(active.target.avatar, { size: 128, className: 'inline-avatar', decorative: true, lang: accountLanguage }) +
    ' <span>' + html(active.target.name) + '</span></p>' +
    button('Посмотреть вишлист','draw-wishlist','primary');
  $('[data-action="draw-wishlist"]',game).focus();
}

const actions = {
  'tg-link': async () => {
    const code = active.code;
    const result = await api('/' + code + '/telegram', { token: sessions[code].token, body: {} });
    showModal('Подключить Telegram', '<p>Откройте бота и нажмите «Start». Ссылка действует 15 минут и привязывает Telegram к вашему профилю в этой группе.</p>' +
      '<p><a class="button primary" href="' + html(result.telegramUrl) + '" target="_blank" rel="noopener">Открыть Telegram</a></p>' +
      '<p class="muted">После нажатия «Start» вернитесь сюда: статус обновится сам.</p>');
  },
  'tg-unlink': () => change('telegram', { unlink: true }),

  profile: showProfile,
  'edit-profile': editProfile,
  credentials: editCredentials,
  'import-product': importProduct,
  'import-roster': importRoster,
  'recipient-ideas': suggestForRecipient,
  'reveal-santa': revealSanta,
  'parcel-create': async () => {
    await change('parcel', {});
    notify('Код передачи сохранён.');
  },
  'parcel-receive': receiveParcel,
  fund: () => recordFund('fund'),
  pledge: () => recordFund('pledge'),
  'switch-auth': () => openAuth(authMode === 'login' ? 'register' : 'login'),
  logout: async () => { await accountCall('logout',{}); location.assign('/'); },
  'delete-account': deleteAccount,
  create: () => signup('create'),
  join: () => signup('join'),
  rooms: showRooms,
  'open-room': element => loadRoom(element.dataset.code),
  close: () => modal.close(),
  skip: () => finishIntro(),
  demo: runDemo,
  'new-idea': nextGift,
  'copy-idea': async () => {
    const copy = $('#idea-title').textContent + ' — ' + $('#idea-description').textContent;
    if (!navigator.clipboard) throw new Error('Выделите текст на карточке, чтобы скопировать идею.');
    try { await navigator.clipboard.writeText(copy); }
    catch { throw new Error('Выделите текст на карточке, чтобы скопировать идею.'); }
    notify('Идея скопирована.');
  },
  invite,
  copy: async () => {
    const input = $('input[name="inviteLink"]', modal);
    try { await navigator.clipboard.writeText(input.value); notify('Ссылка скопирована.'); }
    catch { input.focus(); input.select(); }
  },
  wish: editWishes,
  'open-letter': openLetter,
  'add-wish': () => {
    const rows = $('.wish-rows', modal);
    if (rows.children.length < 12) {
      rows.insertAdjacentHTML('beforeend', wishRow());
      $('input', rows.lastElementChild).focus();
    }
  },
  'remove-wish': element => element.closest('.wish-row').remove(),
  exclusions: editExclusions,
  'remove-rule': async element => {
    await change('exclude', { a: element.dataset.a, b: element.dataset.b, remove: true });
    editExclusions();
  },
  'confirm-draw': () => confirmChange('draw', 'Начать жеребьёвку?', 'После запуска состав группы закроется. Каждый участник узнает только своего получателя.', 'Начать жеребьёвку'),
  'confirm-reveal': () => confirmChange('reveal', 'Раскрыть имена?', 'Каждый участник сможет увидеть имя своего Санты.', 'Раскрыть имена'),
  'confirm-delete': () => confirmChange('delete', 'Удалить профиль?', 'Ваши пожелания и переписка в этой группе будут удалены. Действие необратимо.', 'Удалить профиль'),
  unbox: openDrawGame,
  'draw-select-hero': selectLobbyHero,
  'draw-enter': enterDrawLobby,
  'draw-bag': openDrawBag,
  'draw-envelope': pickEnvelope,
  'draw-wishlist': () => {
    if (!active?.me.assignmentOpened) return;
    modal.close();
    renderRoom();
    $('[data-action="outgoing"]', room)?.focus();
  },
  bought: () => change('status', { status: 'bought' }),
  got: () => change('status', { status: 'got' }),
  outgoing: async () => {
    active = await api('/' + active.code, { token: sessions[active.code].token });
    chat('giver');
  },
  incoming: async () => {
    active = await api('/' + active.code, { token: sessions[active.code].token });
    chat('recipient');
  },
  card: () => chat('recipient', true)
};

modal.addEventListener('close', () => {
  if (activeMiniGame) { activeMiniGame.destroy(); activeMiniGame = null; }
});
document.addEventListener('click', async event => {
  const element = event.target.closest('[data-action]');
  if (!element || element.disabled) return;
  const action = actions[element.dataset.action];
  if (!action) return;
  element.disabled = true;
  try { await action(element); } catch (error) { notify(error.message); }
  finally { element.disabled = false; }
});
introPlay.addEventListener('click', playIntro);
intro.addEventListener('cancel', event => { event.preventDefault(); closeIntro(); });

$('#quick-join').addEventListener('submit', event => {
  event.preventDefault();
  const code = normalizeCode($('#invite-code').value);
  const feedback = $('#join-error');
  if (!/^[A-Z2-9]{8}$/.test(code)) {
    feedback.textContent = 'Проверьте код. В нём восемь букв и цифр.';
    feedback.hidden = false;
    $('#invite-code').setAttribute('aria-invalid', 'true');
    return;
  }
  feedback.hidden = true;
  $('#invite-code').removeAttribute('aria-invalid');
  if (sessions[code]) loadRoom(code).catch(error => {
    notify(error.message);
    signup('join', code);
  });
  else signup('join', code);
});
$('#invite-code').addEventListener('input', () => {
  $('#invite-code').removeAttribute('aria-invalid');
  $('#join-error').hidden = true;
});
for (const field of document.querySelectorAll('#ideas select, #gift-custom')) {
  field.addEventListener('change', () => {
    ideaTurn = 0;
    renderIdea();
  });
}
setupIntro();
applyAccountLanguage();

const params = new URLSearchParams(location.search);
const requested = normalizeCode(params.get('room') || params.get('join'));
refreshAccount().catch(error => { if (error.status !== 401 && location.protocol !== 'file:') console.warn(error.message); }).then(() => {
  if (/^[A-Z2-9]{8}$/.test(requested)) {
    if (!account && !sessions[requested]?.token) return openAuth('login',async () => loadRoom(requested));
    loadRoom(requested).catch(error => { notify(error.message); signup('join',requested); });
  }
});
