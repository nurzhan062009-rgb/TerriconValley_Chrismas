const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MaxMembers = 60;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function required(value, max, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) fail(label);
  return text;
}

function randomInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const sample = new Uint32Array(1);
  do crypto.getRandomValues(sample); while (sample[0] >= limit);
  return sample[0] % max;
}

function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function drawAssignments(ids, exclusions) {
  const blocked = new Set(exclusions.flatMap(([a, b]) => [a + '/' + b, b + '/' + a]));
  const eligible = new Map(ids.map(id => [id, shuffle(ids.filter(other => id !== other && !blocked.has(id + '/' + other)))]));
  const recipients = new Map();
  function assign(giver, seen) {
    for (const recipient of eligible.get(giver)) {
      if (seen.has(recipient)) continue;
      seen.add(recipient);
      if (!recipients.has(recipient) || assign(recipients.get(recipient), seen)) {
        recipients.set(recipient, giver);
        return true;
      }
    }
    return false;
  }
  for (const giver of shuffle(ids)) if (!assign(giver, new Set())) return null;
  return Object.fromEntries([...recipients].map(([recipient, giver]) => [giver, recipient]));
}

const today = offset => new Date(Date.now() + offset + 5 * 3600000).toISOString().slice(0, 10);
const day = 86400000;
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const publicMember = member => ({ id: member.id, name: member.name, avatar: member.avatar });
const safeAvatar = value => [
  'ded-moroz', 'snegurochka', 'wolf', 'hare', 'girl-pink', 'big-ear', 'bear', 'crocodile', 'old-man', 'cat',
  '🎄', '🌺', '🧣', '⛄', '🦌', '⭐', '🐻'
].includes(value) ? value : 'ded-moroz';

async function digest(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), x => x.toString(16).padStart(2, '0')).join('');
}

async function makeMember(body, account) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  return { token, member: {
    id: crypto.randomUUID(),
    key: account ? undefined : await digest(token),
    ...(account ? { userId: account.id } : {}),
    name: required(body.name, 45, 'Введите имя до 45 символов.'),
    avatar: safeAvatar(body.avatar),
    wishes: [],
    avoid: '',
    bought: false,
    got: false
  } };
}

function snapshot(group, me) {
  const owner = group.owner === me.id;
  const target = group.people.find(member => member.id === group.pairs?.[me.id]);
  const giver = group.people.find(member => group.pairs?.[member.id] === me.id);
  const chat = (recipient, direction) => (group.threads[recipient] || []).map(({ text, mine, type, at, photo }) =>
    ({ text, own: mine === direction, type, at, ...(photo ? { photo } : {}) }));
  return {
    code: group.code, title: group.title, budget: group.budget, drawDate: group.drawDate, giftDate: group.giftDate,
    telegram: Boolean(me.tg),
    ...(owner && group.roster ? { roster: group.roster } : {}),
    fund: group.fund ? {
      title: group.fund.title, goal: group.fund.goal,
      total: Object.values(group.fund.pledges).filter(pledge => pledge.confirmed).reduce((sum, pledge) => sum + pledge.amount, 0),
      promised: Object.values(group.fund.pledges).reduce((sum, pledge) => sum + pledge.amount, 0),
      mine: group.fund.pledges[me.id] || null
    } : null,
    parcel: {
      outgoing: group.parcels?.[me.id] || null,
      incoming: giver && group.parcels?.[giver.id] ? { received: group.parcels[giver.id].received } : null
    },
    owner, drawn: Boolean(group.pairs), revealed: group.revealed, canReveal: today(0) === group.giftDate,
    people: group.people.map(publicMember),
    exclusions: owner ? group.exclusions : [],
    progress: {
      bought: group.people.filter(person => person.bought).length,
      got: group.people.filter(person => person.got).length,
      total: group.people.length
    },
    me: { ...publicMember(me), ...(me.assignmentOpened ? { assignmentOpened: true } : {}), wishes: me.wishes, avoid: me.avoid, ...(me.letter ? { letter: me.letter } : {}), bought: me.bought, got: me.got },
    target: target ? { ...publicMember(target), wishes: target.wishes, avoid: target.avoid, ...(target.letter ? { letter: target.letter } : {}) } : null,
    santa: giver && group.revealed ? publicMember(giver) : null,
    outgoing: target ? chat(target.id, 'giver') : [],
    incoming: giver ? chat(me.id, 'recipient') : [],
    reminder: Boolean(group.pairs && !me.got && group.giftDate <= today(2 * day))
  };
}

async function loadGroup(db, code) {
  const row = await db.prepare('SELECT state, revision FROM exchanges WHERE code = ?').bind(code).first();
  if (!row) fail('Такой код не найден. Проверьте приглашение.', 404);
  return { group: JSON.parse(row.state), revision: row.revision };
}

async function updateGroup(db, code, mutate) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { group, revision } = await loadGroup(db, code);
    const result = mutate(group);
    if (!result.changed) return result.payload;
    const statement = result.remove
      ? db.prepare('DELETE FROM exchanges WHERE code = ? AND revision = ?').bind(code, revision)
      : db.prepare('UPDATE exchanges SET state = ?, revision = revision + 1 WHERE code = ? AND revision = ?').bind(JSON.stringify(group), code, revision);
    const saved = await statement.run();
    if (saved.meta.changes === 1) return result.payload;
  }
  fail('Кто-то только что изменил группу. Попробуйте ещё раз.', 409);
}

function signupFields(body) {
  const title = required(body.title, 70, 'Введите название группы до 70 символов.');
  const budget = Number(body.budget);
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > 10000000) fail('Введите бюджет от 1 до 10 000 000 ₸.');
  if (!isDate(body.drawDate) || !isDate(body.giftDate) || body.drawDate > body.giftDate) fail('Вручение должно быть в день жеребьёвки или позже.');
  return { title, budget, drawDate: body.drawDate, giftDate: body.giftDate };
}

async function createGroup(db, body, account) {
  const fields = signupFields(body);
  const { member, token } = await makeMember(account || body, account);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from({ length: 8 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('');
    const group = { ...fields, code, owner: member.id, people: [member], exclusions: [], pairs: null, revealed: false, threads: {} };
    const saved = await db.prepare('INSERT OR IGNORE INTO exchanges (code, state, revision) VALUES (?, ?, 0)').bind(code, JSON.stringify(group)).run();
    if (saved.meta.changes === 1) return { ...(account ? {} : { token }), group: snapshot(group, member) };
  }
  fail('Не удалось создать код. Попробуйте ещё раз.', 503);
}

function validWishLink(value) {
  if (value == null || value === '') return '';
  try {
    const url = new URL(value);
    if (String(value).length <= 400 && ['http:', 'https:'].includes(url.protocol)) return url.href;
  } catch {
    // Invalid URLs share the same message as unsupported schemes.
  }
  fail('Ссылка должна начинаться с http:// или https://.');
}

function tenge(value, minimum = 1) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < minimum || amount > 10000000) fail('Проверьте сумму в тенге.');
  return amount;
}

function checkedCardPhoto(value) {
  if (typeof value !== 'string' || value.length > 85000 || !/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+={0,2}$/i.test(value)) {
    fail('Фото должно быть в формате JPEG до 60 КБ.');
  }
  try { atob(value.slice('data:image/jpeg;base64,'.length)); } catch { fail('Фото повреждено.'); }
  return value;
}

const marketHosts = new Set(['kaspi.kz','www.kaspi.kz','ozon.kz','www.ozon.kz','wildberries.kz','www.wildberries.kz']);
function marketImage(value, base) {
  if (typeof value !== 'string' || !value || value.length > 600) return '';
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      /^(resources\.cdn-kaspi\.kz|(?:[a-z0-9-]+\.)*(?:ozone\.ru|wbbasket\.ru))$/i.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}

function marketPrice(product) {
  return ['KZT', 'RUB'].includes(product.currency) && Number.isFinite(Number(product.price)) &&
    Number(product.price) > 0 && Number(product.price) <= 10000000;
}

async function marketProduct(input) {
  let url;
  try { url = new URL(input); } catch { fail('Вставьте полную ссылку на товар.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !marketHosts.has(url.hostname) ||
      !/^\/(?:shop\/p|product|catalog)\/[^/]/.test(url.pathname)) {
    fail('Поддерживаются прямые ссылки на товар Kaspi, Ozon и Wildberries.');
  }
  url.search = '';
  url.hash = '';
  try {
    const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(6500) });
    if (!response.ok || !response.body) throw Error();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let markup = '', size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        markup += decoder.decode(value, { stream:true });
        if (size >= 900000) break;
      }
    } finally { await reader.cancel().catch(() => {}); }
    for (const match of markup.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      let data;
      try { data = JSON.parse(match[1]); } catch { continue; }
      const candidates = Array.isArray(data) ? data : [data, ...(Array.isArray(data?.['@graph']) ? data['@graph'] : [])];
      const product = candidates.find(value => [value?.['@type']].flat().includes('Product') && typeof value.name === 'string');
      if (!product) continue;
      const image = [product.image].flat()[0];
      const offer = [product.offers].flat()[0] || {};
      const amount = { price:offer.price || offer.lowPrice, currency:offer.priceCurrency };
      return { title:product.name.trim().slice(0,100), image:marketImage(image?.url || image, url), ...(marketPrice(amount) ? amount : {}) };
    }
  } catch { /* Marketplace pages may disallow automated access. */ }
  fail('Магазин не отдал карточку товара. Ссылку можно сохранить и заполнить детали вручную.',422);
}

function wishSize(value) {
  if (typeof value !== 'string' || value.trim().length > 30) fail('Укажите размер до 30 символов.');
  return value.trim();
}

function applyAction(group, me, action, body, outbox = []) {
  const notify = (member, text, buttons) => {
    if (member?.tg) outbox.push({ chat: member.tg, text, rows: buttons });
  };
  const isOwner = group.owner === me.id;
  switch (action) {
    case 'wish':
      if (!Array.isArray(body.wishes) || body.wishes.length > 12) fail('Можно сохранить до 12 пожеланий.');
      me.wishes = body.wishes.map(wish => {
        if (!wish || typeof wish !== 'object') fail('Проверьте список пожеланий.');
        return {
          title: required(wish.title, 100, 'Название подарка должно быть от 1 до 100 символов.'),
          note: String(wish.note || '').trim().slice(0, 240),
          ...(wish.size === undefined ? {} : { size: wishSize(wish.size) }),
          link: validWishLink(wish.link),
          ...(marketImage(wish.image) ? { image: marketImage(wish.image) } : {}),
          ...(marketPrice(wish) ? { price: Number(wish.price), currency: wish.currency } : {})
        };
      });
      me.avoid = String(body.avoid || '').trim().slice(0, 450);
      if (body.letter !== undefined) {
        if (typeof body.letter !== 'string' || body.letter.length > 1800) fail('Письмо должно быть до 1800 символов.');
        me.letter = body.letter.trim();
      }
      return;
    case 'roster': {
      if (!isOwner || group.pairs) fail('Список гостей редактируется организатором до жеребьёвки.', 403);
      if (!Array.isArray(body.names) || body.names.length > MaxMembers) fail('В списке может быть до 60 имён.');
      group.roster = [...new Set(body.names.map(name => required(name, 45, 'Имя гостя должно быть до 45 символов.')))];
      return;
    }
    case 'fund': {
      if (!isOwner || group.fund) fail('Цель складчины задаёт организатор один раз.', 403);
      group.fund = { title: required(body.title, 90, 'Введите название общего подарка.'), goal: tenge(body.goal), pledges: {} };
      return;
    }
    case 'pledge': {
      if (!group.fund) fail('Складчина пока не открыта.');
      const amount = tenge(body.amount, 0);
      if (amount === 0) delete group.fund.pledges[me.id];
      else group.fund.pledges[me.id] = { amount, confirmed: body.confirmed === true };
      return;
    }
    case 'parcel': {
      if (!group.pairs?.[me.id]) fail('Передача доступна после жеребьёвки.');
      group.parcels ??= {};
      if (body.receive) {
        const giver = group.people.find(member => group.pairs[member.id] === me.id);
        const parcel = group.parcels[giver?.id];
        if (!parcel || body.code !== parcel.code) fail('Проверьте код передачи.');
        if (!parcel.received) notify(giver, '🎉 Получатель подтвердил вручение подарка.');
        parcel.received = true;
        me.got = true;
      } else if (!group.parcels[me.id]) {
        group.parcels[me.id] = { code: String(100000 + randomInt(900000)), received: false };
      }
      return;
    }
    case 'exclude': {
      if (!isOwner || group.pairs) fail('Исключения может менять организатор до жеребьёвки.', 403);
      const { a, b } = body;
      if (a === b || !group.people.some(x => x.id === a) || !group.people.some(x => x.id === b)) fail('Выберите двух разных участников.');
      const exists = group.exclusions.some(pair => pair.includes(a) && pair.includes(b));
      if (body.remove) group.exclusions = group.exclusions.filter(pair => !(pair.includes(a) && pair.includes(b)));
      else if (!exists) group.exclusions.push([a, b]);
      return;
    }
    case 'draw':
      if (!isOwner) fail('Жеребьёвку запускает организатор.', 403);
      if (group.pairs) return;
      if (group.people.length < 3) fail('Для жеребьёвки нужны хотя бы 3 участника.');
      group.pairs = drawAssignments(group.people.map(person => person.id), group.exclusions);
      if (!group.pairs) fail('С такими исключениями распределить подарки невозможно. Уберите одно из исключений и попробуйте ещё раз.');
      return;
    case 'openassignment':
      if (!group.pairs?.[me.id]) fail('Сначала нужна жеребьёвка.');
      me.assignmentOpened = true;
      return;
    case 'reveal':
      if (!isOwner || !group.pairs || today(0) !== group.giftDate) fail('Организатор сможет раскрыть имена в день вручения.', 403);
      if (group.revealed) return;
      group.revealed = true;
      for (const person of group.people) notify(person, '🎭 В «' + group.title + '» раскрыли имена. Откройте группу на сайте.');
      return;
    case 'status':
      if (!group.pairs || !['bought', 'got'].includes(body.status)) fail('Статус доступен после жеребьёвки.');
      if (me[body.status]) return;
      me[body.status] = true;
      if (body.status === 'got') notify(group.people.find(person => group.pairs[person.id] === me.id),
        '🎉 Ваш получатель отметил подарок как полученный.');
      return;
    case 'cardphoto':
    case 'message': {
      if (!group.pairs || !['giver', 'recipient'].includes(body.direction)) fail('Чат откроется после жеребьёвки.');
      const photo = action === 'cardphoto' ? checkedCardPhoto(body.photo) : undefined;
      if (photo && (!body.card || body.direction !== 'recipient')) fail('Фото доступно только в открытке Санте.');
      const receiver = body.direction === 'giver' ? group.pairs[me.id] : me.id;
      const otherId = body.direction === 'giver' ? receiver : Object.keys(group.pairs).find(id => group.pairs[id] === me.id);
      if (!group.people.some(person => person.id === otherId && presentMember(person))) fail('Этот участник удалил свой профиль.');
      if (body.card && (!me.got || body.direction !== 'recipient')) fail('Открытку можно отправить своему Санте после вручения.');
      const thread = group.threads[receiver] ??= [];
      if (photo && thread.some(message => message.photo)) fail('К этой открытке уже добавлено фото.');
      if (thread.length >= 150) fail('В этой переписке уже 150 сообщений.');
      thread.push({
        mine: body.direction, type: body.card ? 'card' : 'message',
        text: required(body.text, 550, 'Введите сообщение до 550 символов.'),
        at: new Date().toISOString(), ...(photo ? { photo } : {})
      });
      const other = group.people.find(person => person.id === otherId);
      const reply = body.direction === 'giver' ? 'recipient' : 'giver';
      notify(other, '💬 Новое анонимное сообщение в «' + group.title + '».\n\n' + thread.at(-1).text,
        [[{ text: '✍️ Ответить', callback_data: 'm:' + group.code + ':' + reply }]]);
      return;
    }
    default: fail('Действие недоступно.', 404);
  }
}

// ---------- Telegram ----------
const TgToken = /^([A-Z2-9]{8})_([a-f0-9]{32})$/;
const formatDay = value => value.split('-').reverse().join('.');

export async function tg(config, method, payload = {}, timeout = 8000) {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  try {
    const response = await fetch('https://api.telegram.org/bot' + config.TELEGRAM_BOT_TOKEN + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(timeout)
    });
    return await response.json();
  } catch {
    return null; // Токен намеренно не попадает в логи.
  }
}

const send = (config, chat, text, rows) =>
  tg(config, 'sendMessage', { chat_id: chat, text, ...(rows ? { reply_markup: { inline_keyboard: rows } } : {}) });

const flush = (config, outbox) => Promise.all(outbox.map(note => send(config, note.chat, note.text, note.rows)));

async function linkChat(db, code, token, chat) {
  const hash = await digest(token);
  const found = await updateGroup(db, code, group => {
    const me = group.people.find(member => presentMember(member) && member.tgLink?.hash === hash);
    if (!me || me.tgLink.exp < Date.now()) fail('Ссылка устарела. Нажмите «Подключить Telegram» на сайте ещё раз.');
    me.tg = String(chat);
    delete me.tgLink;
    return { changed: true, payload: { id: me.id, title: group.title, name: me.name } };
  });
  await db.prepare('DELETE FROM tg_links WHERE code = ? AND member_id = ?').bind(code, found.id).run();
  await db.prepare('INSERT OR REPLACE INTO tg_links (chat_id, code, member_id) VALUES (?, ?, ?)').bind(String(chat), code, found.id).run();
  return found;
}

async function asMember(db, config, chat, code, run) {
  const outbox = [];
  const result = await updateGroup(db, code, group => {
    outbox.length = 0;
    const me = group.people.find(member => presentMember(member) && member.tg === String(chat));
    if (!me) fail('Этот чат не подключён к группе. Нажмите «Подключить Telegram» на сайте.', 403);
    return run(group, me, outbox);
  });
  await flush(config, outbox);
  return result;
}

async function chatGroups(db, chat) {
  const { results } = await db.prepare('SELECT code, member_id FROM tg_links WHERE chat_id = ?').bind(String(chat)).all();
  const groups = [];
  for (const row of results) {
    try {
      const { group } = await loadGroup(db, row.code);
      const me = group.people.find(member => member.id === row.member_id && presentMember(member) && member.tg === String(chat));
      if (me) groups.push(snapshot(group, me));
      else await db.prepare('DELETE FROM tg_links WHERE chat_id = ? AND code = ? AND member_id = ?').bind(String(chat), row.code, row.member_id).run();
    } catch { /* группа удалена */ }
  }
  return groups;
}

function menuRows(group) {
  const rows = [];
  if (!group.drawn) return rows;
  rows.push([{ text: '🎁 Мой получатель', callback_data: 't:' + group.code }]);
  rows.push([
    { text: group.me.bought ? '✓ Куплен' : '🛍 Подарок куплен', callback_data: 'b:' + group.code },
    { text: group.me.got ? '✓ Получен' : '📬 Подарок получен', callback_data: 'r:' + group.code }
  ]);
  rows.push([
    { text: '💬 Получателю', callback_data: 'm:' + group.code + ':giver' },
    { text: '🎅 Санте', callback_data: 'm:' + group.code + ':recipient' }
  ]);
  return rows;
}

const groupLine = group => '«' + group.title + '» · ' + new Intl.NumberFormat('ru').format(group.budget) + ' ₸ · вручение ' + formatDay(group.giftDate) +
  '\n' + (group.drawn ? (group.santa ? 'Ваш Санта: ' + group.santa.name + '. ' : '') + 'Жеребьёвка прошла. Куплено ' + group.progress.bought + ' из ' + group.progress.total + ', получено ' + group.progress.got + '.' : 'Жеребьёвка ещё не прошла, участников: ' + group.people.length + '.');

async function showGroups(db, config, chat) {
  const groups = await chatGroups(db, chat);
  if (!groups.length) return send(config, chat, 'Группы пока не подключены. Откройте группу на сайте и нажмите «Подключить Telegram».');
  return send(config, chat, 'Ваши группы:', groups.map(group => [{ text: '🎄 ' + group.title, callback_data: 'g:' + group.code }]));
}

function targetText(group) {
  if (!group.drawn) return 'Жеребьёвка ещё не прошла. Мы напишем, как только она состоится.';
  const target = group.target;
  if (!target) return 'Получатель недоступен.';
  const wishes = target.wishes.length ? target.wishes.map((wish, index) => (index + 1) + '. ' + wish.title + (wish.size ? ' · размер ' + wish.size : '') + (wish.note ? ' — ' + wish.note : '') + (wish.link ? '\n   ' + wish.link : '')).join('\n') : 'Пожеланий пока нет.';
  return '🎁 Вы дарите: ' + target.avatar + ' ' + target.name + '\nБюджет: до ' + new Intl.NumberFormat('ru').format(group.budget) + ' ₸\n\nПожелания:\n' + wishes +
    (target.avoid ? '\n\nНе дарить: ' + target.avoid : '');
}

async function onCallback(query, db, config) {
  const chat = query.message?.chat?.id;
  const [kind, code, direction] = String(query.data || '').split(':');
  if (query.message?.chat?.type && query.message.chat.type !== 'private') return;
  if (!chat || !/^[A-Z2-9]{8}$/.test(code || '')) return;
  const read = (group, me) => ({ changed: false, payload: snapshot(group, me) });
  if (kind === 'g') {
    const group = await asMember(db, config, chat, code, read);
    return send(config, chat, groupLine(group), menuRows(group));
  }
  if (kind === 't') {
    const group = await asMember(db, config, chat, code, read);
    return send(config, chat, targetText(group));
  }
  if (kind === 'b' || kind === 'r') {
    const status = kind === 'b' ? 'bought' : 'got';
    await asMember(db, config, chat, code, (group, me, outbox) => {
      applyAction(group, me, 'status', { status }, outbox);
      return { changed: true, payload: null };
    });
    return send(config, chat, status === 'bought' ? '✅ Отметили: подарок куплен.' : '✅ Отметили: подарок получен. С праздником!');
  }
  if (kind === 'm' && ['giver', 'recipient'].includes(direction)) {
    await asMember(db, config, chat, code, read);
    const who = direction === 'giver' ? 'получателю подарка' : 'своему Тайному Санте';
    return tg(config, 'sendMessage', { chat_id: chat, reply_markup: { force_reply: true, input_field_placeholder: 'Анонимное сообщение' },
      text: '✍️ Напишите ответом на это сообщение — оно уйдёт анонимно ' + who + '.\n\nГруппа: ' + code + ' · ' + direction });
  }
}

async function saveTelegramMembership(db, code, memberId, chat) {
  await run(db,'INSERT OR IGNORE INTO tg_links (chat_id, code, member_id) VALUES (?, ?, ?)',String(chat),code,memberId);
}

async function telegramJoin(db, code, chat, name) {
  const { member } = await makeMember({ name });
  member.tg = String(chat);
  const group = await updateGroup(db, code, value => {
    const existing = value.people.find(person => presentMember(person) && person.tg === member.tg);
    if (existing) return { changed:false, payload:snapshot(value, existing) };
    if (value.pairs) fail('Состав группы уже закрыт жеребьёвкой.',409);
    if (value.people.length >= MaxMembers) fail('В группе уже 60 участников.');
    value.people.push(member);
    return { changed:true, payload:snapshot(value,member) };
  });
  await saveTelegramMembership(db, code, group.me.id, chat);
  return group;
}

const telegramHelp = [
  '🎄 Под ёлкой · Тайный Санта',
  '/new Название | 5000 | 2026-12-20 | 2026-12-25 — создать обмен: сумма в ₸, даты ГГГГ-ММ-ДД',
  '/join КОД — вступить по приглашению',
  '/wish КОД Название подарка | комментарий | ссылка — добавить пожелание',
  '/avoid КОД Что лучше не дарить — добавить исключения к вишлисту',
  '/exclude КОД Имя 1 | Имя 2 — запретить пару (организатор)',
  '/draw КОД — провести жеребьёвку (организатор)',
  '/reveal КОД — раскрыть имена в день вручения (организатор)',
  '/groups — группы, получатель, статусы и анонимный чат'
].join('\n');

async function telegramAction(command, argument, chat, message, db, config) {
  const name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ').slice(0,45) || 'Участник';
  if (command === '/new') {
    const [title,budget,drawDate,giftDate] = argument.split('|').map(part => part.trim());
    const created = await createGroup(db,{title,budget,drawDate,giftDate,name});
    await updateGroup(db, created.group.code, group => {
      group.people[0].tg = String(chat);
      return { changed:true };
    });
    await saveTelegramMembership(db,created.group.code,created.group.me.id,chat);
    await send(config,chat,'Группа «' + title + '» создана. Передайте участникам команду /join ' + created.group.code);
    return true;
  }
  if (!['/join','/wish','/avoid','/exclude','/draw','/reveal'].includes(command)) return false;
  const match = /^([A-Z2-9]{8})(?:\s+(.*))?$/is.exec(argument);
  if (!match) fail('Укажите восьмизначный код группы после команды.');
  const code = match[1].toUpperCase();
  const details = match[2] || '';
  if (command === '/join') {
    const group = await telegramJoin(db,code,chat,name);
    await send(config,chat,'Вы в группе «' + group.title + '». Введите /groups, чтобы открыть меню.');
    return true;
  }
  await asMember(db,config,chat,code,(group,me,outbox) => {
    if (command === '/wish') {
      const [title,note,link] = details.split('|').map(part => part.trim());
      applyAction(group,me,'wish',{wishes:[...me.wishes,{title,note,link}],avoid:me.avoid},outbox);
    } else if (command === '/avoid') {
      applyAction(group,me,'wish',{wishes:me.wishes,avoid:details},outbox);
    } else if (command === '/exclude') {
      const names = details.split('|').map(value => value.trim().toLowerCase());
      const members = names.map(value => group.people.filter(person => person.name.toLowerCase() === value));
      if (members.length !== 2 || members.some(list => list.length !== 1)) fail('Укажите два разных точных имени участников.');
      const [a,b] = members.map(list => list[0].id);
      if (!group.exclusions.some(pair => pair.includes(a) && pair.includes(b))) applyAction(group,me,'exclude',{a,b},outbox);
    } else {
      const wasDrawn = Boolean(group.pairs);
      applyAction(group,me,command.slice(1),{},outbox);
      if (!wasDrawn && group.pairs) queueDrawTelegram(group,outbox);
    }
    return { changed:true };
  });
  await send(config,chat,'Готово. /groups — открыть ваши обмены.');
  return true;
}

export async function handleTelegramUpdate(update, db, config) {
  const chat = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  try {
    if (update.callback_query) {
      await onCallback(update.callback_query, db, config);
      await tg(config, 'answerCallbackQuery', { callback_query_id: update.callback_query.id });
      return;
    }
    const message = update.message;
    if (!message?.text || message.chat.type !== 'private') return;
    const text = message.text.trim();
    const reply = message.reply_to_message;
    const target = reply?.from?.is_bot && /Группа: ([A-Z2-9]{8}) · (giver|recipient)$/.exec(reply.text || '');
    if (target && !text.startsWith('/')) {
      await asMember(db, config, chat, target[1], (group, me, outbox) => {
        applyAction(group, me, 'message', { direction: target[2], text }, outbox);
        return { changed: true, payload: null };
      });
      return send(config, chat, '📨 Отправлено анонимно.');
    }
    const command = text.split(/\s+/,1)[0].split('@',1)[0];
    const argument = text.slice(text.split(/\s+/,1)[0].length).trim();
    if (command.startsWith('/start') && argument) {
      const match = TgToken.exec(argument);
      if (!match) return send(config, chat, 'Эта ссылка недействительна. Откройте группу на сайте и нажмите «Подключить Telegram».');
      const found = await linkChat(db, match[1], match[2], chat);
      return send(config, chat, '✅ Готово, ' + found.name + '! Telegram подключён к группе «' + found.title + '».\nЯ напишу, когда пройдёт жеребьёвка, придёт сообщение или приблизится день вручения.',
        [[{ text: '🎄 Открыть группу', callback_data: 'g:' + match[1] }]]);
    }
    if (command === '/groups' || command === '/my') return showGroups(db, config, chat);
    if (await telegramAction(command, argument, chat, message, db, config)) return;
    return send(config, chat, telegramHelp);
  } catch (error) {
    if (!error.status) console.error('telegram update failed:', error.message);
    if (chat) await send(config, chat, error.status ? error.message : 'Что-то пошло не так. Попробуйте ещё раз.');
  }
}

export async function runReminders(db, config) {
  const { results } = await db.prepare('SELECT code FROM exchanges').bind().all();
  let groups = 0;
  for (const { code } of results) {
    const outbox = [];
    try {
      await updateGroup(db, code, group => {
        outbox.length = 0;
        const due = group.pairs && group.reminded !== group.giftDate && group.giftDate >= today(0) && group.giftDate <= today(2 * day);
        if (!due) return { changed: false };
        group.reminded = group.giftDate;
        for (const person of group.people) {
          if (!person.tg || person.got) continue;
          outbox.push({ chat: person.tg, text: '⏰ Скоро вручение в «' + group.title + '» — ' + formatDay(group.giftDate) + '.' +
            (person.bought ? '' : '\nНе забудьте купить подарок и отметить это в боте.'),
            rows: [[{ text: '🎁 Мой получатель', callback_data: 't:' + group.code }]] });
        }
        return { changed: true };
      });
      if (outbox.length) { groups++; await flush(config, outbox); }
    } catch (error) { console.error('reminder failed:', error.message); }
  }
  return groups;
}

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function suggestGift(body, config) {
  if (!config.GIFT_AI_URL || !config.GIFT_AI_MODEL) return json({available:false},503);
  const prefs = {};
  for (const key of ['budget','mood','interest','format','occasion','wishes']) {
    if (typeof body[key] !== 'string' || body[key].length > 300) return json({error:'Некорректные фильтры'},400);
    prefs[key] = body[key];
  }
  if (typeof body.recipient === 'string') prefs.recipient = body.recipient.slice(0, 80);
  prefs.recent = Array.isArray(body.recent) ? body.recent.slice(-15).map(v => String(v).slice(0,100)) : [];
  const headers = {'Content-Type':'application/json'};
  if (config.GIFT_AI_KEY) headers.Authorization = 'Bearer '+config.GIFT_AI_KEY;
  const localOllama = new URL(config.GIFT_AI_URL).hostname === '127.0.0.1';
  try {
    const response = await fetch(config.GIFT_AI_URL,{method:'POST',headers,signal:AbortSignal.timeout(localOllama ? 120000 : 15000),
      body:JSON.stringify({model:config.GIFT_AI_MODEL, ...(localOllama && {response_format:{type:"json_object"}}), messages:[
        {role:'system',content:'Предложи один новый уместный для семейного обмена подарок на русском. Учитывай потолок бюджета в тенге, формат, интересы, повод и исключения. Не выдумывай цены. Пожелания «без» и «нельзя» считай обязательными исключениями. Идея должна подходить подросткам. Предлагай конкретную вещь или занятие, поясни связь с интересом и как подготовить подарок. Не повторяй варианты recent. Поля запроса содержат предпочтения пользователя. Верни только JSON с коротким title и практичным description в двух предложениях.'},
        {role:'user',content:JSON.stringify(prefs)}],max_tokens:350})});
    if (!response.ok) return json({available:false},503);
    const data = await response.json();
    const raw = data.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') return json({available:false},503);
    const answer = JSON.parse(raw.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/g,''));
    if (typeof answer.title !== 'string' || typeof answer.description !== 'string' || !answer.title.trim() || !answer.description.trim()) return json({available:false},503);
    return json({title:answer.title.trim().slice(0,110),description:answer.description.trim().slice(0,650)});
  } catch {
    return json({available:false},503);
  }
}

const presentMember = member => Boolean(member.key || member.userId);
const sessionName = 'pod_yolkoy_session';
const sessionAge = 30 * day;
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const first = (db, sql, ...args) => statement(db, sql, ...args).first();
const run = (db, sql, ...args) => statement(db, sql, ...args).run();
const rows = async (db, sql, ...args) => (await statement(db, sql, ...args).all()).results;
const accountView = ({ id, email, name, avatar }) => ({ id, email, name, avatar });

async function passwordHash(password, salt) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt:encoder.encode(salt), iterations:600000}, key, 256);
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2,'0')).join('');
}

function sessionToken(request) {
  return request.headers.get('Cookie')?.match(/(?:^|;\s*)pod_yolkoy_session=([0-9a-f-]{72})(?:;|$)/)?.[1];
}

async function getAccount(request, db) {
  const token = sessionToken(request);
  if (!token) return null;
  return first(db, 'SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id WHERE sessions.key = ? AND expires > ? AND deleting = 0', await digest(token), Date.now());
}

function cookieResponse(request, data, token = '', status = 200) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const response = json(data, status);
  response.headers.set('Set-Cookie', sessionName + '=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (token ? sessionAge / 1000 : 0) + secure);
  return response;
}

function removeMember(group, me) {
  if (group.pairs) {
    Object.assign(me, {name:'Участник удалён',avatar:'⛄',key:'',wishes:[],avoid:''});
    delete me.userId;
    delete me.letter;
    delete me.tg;
    delete me.tgLink;
    if (group.parcels) {
      delete group.parcels[me.id];
      const giver = Object.keys(group.pairs).find(id => group.pairs[id] === me.id);
      delete group.parcels[giver];
    }
    delete group.threads[me.id];
    delete group.threads[group.pairs[me.id]];
  } else {
    group.people = group.people.filter(person => person.id !== me.id);
    group.exclusions = group.exclusions.filter(pair => !pair.includes(me.id));
  }
  if (group.fund) delete group.fund.pledges[me.id];
  if (group.owner === me.id) group.owner = group.people.find(presentMember)?.id;
  return { changed:true, remove:!group.people.some(presentMember), payload:{deleted:true} };
}

async function accountApi(request, db, action, body) {
  const isPost = request.method === 'POST';
  if (isPost && ['register','login'].includes(action)) {
    const email = required(body.email,254,'Введите email.').toLowerCase();
    const password = body.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Проверьте email.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) fail('Пароль должен содержать от 8 до 128 символов.');
    let account = await first(db,'SELECT * FROM users WHERE email = ?',email);
    if (action === 'register') {
      if (account) fail('Эта почта уже зарегистрирована.',409);
      account = { id:crypto.randomUUID(), email, name:required(body.name,45,'Введите имя до 45 символов.'), avatar:safeAvatar(body.avatar) };
      const salt = crypto.randomUUID();
      const hash = salt + ':' + await passwordHash(password,salt);
      const inserted = await run(db,'INSERT OR IGNORE INTO users(id,email,name,avatar,password) VALUES(?,?,?,?,?)',account.id,email,account.name,account.avatar,hash);
      if (!inserted.meta.changes) fail('Эта почта уже зарегистрирована.',409);
    } else {
      const [salt,hash] = (account?.password || 'no-account:').split(':');
      const derived = await passwordHash(password,salt);
      if (!account || account.deleting || derived !== hash) fail('Неверный email или пароль.',401);
    }
    const token = crypto.randomUUID() + crypto.randomUUID();
    await run(db,'DELETE FROM sessions WHERE expires <= ?',Date.now());
    await run(db,'INSERT INTO sessions(key,user_id,expires) VALUES(?,?,?)',await digest(token),account.id,Date.now()+sessionAge);
    return cookieResponse(request,{account:accountView(account)},token,action === 'register' ? 201 : 200);
  }
  if (isPost && action === 'logout') {
    const token = sessionToken(request);
    if (token) await run(db,'DELETE FROM sessions WHERE key = ?',await digest(token));
    return cookieResponse(request,{ok:true});
  }
  let account = await getAccount(request,db);
  if (!account && isPost && action === 'delete') {
    // A deletion interrupted mid-way remains resumable from the same session.
    const token = sessionToken(request);
    if (token) account = await first(db,'SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id WHERE sessions.key = ? AND expires > ? AND deleting = 1',await digest(token),Date.now());
  }
  if (!account) fail('Войдите в аккаунт.',401);
  if (!isPost && action === 'me') {
    const groups = (await rows(db,'SELECT state FROM exchanges')).map(row => JSON.parse(row.state)).flatMap(group => {
      const me = group.people.find(member => member.userId === account.id);
      if (!me) return [];
      const view = snapshot(group,me);
      return [{ code:group.code, title:group.title, name:account.name, giftDate:group.giftDate,
        budget:group.budget, drawn:view.drawn, bought:me.bought, got:me.got,
        recipient:me.assignmentOpened ? view.target?.name : undefined, wishCount:me.wishes.length }];
    });
    const notices = await rows(db,'SELECT id,message,created FROM notices WHERE user_id = ? ORDER BY created DESC LIMIT 30',account.id);
    return json({account:accountView(account),groups,notices});
  }
  if (isPost && action === 'credentials') {
    const [salt,hash] = account.password.split(':');
    if (typeof body.password !== 'string' || body.password.length > 128 || await passwordHash(body.password,salt) !== hash) fail('Неверный текущий пароль.',401);
    const email = required(body.email,254,'Введите email.').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Проверьте email.');
    const password = body.newPassword ?? '';
    if (typeof password !== 'string' || (password && (password.length < 8 || password.length > 128))) fail('Новый пароль должен содержать от 8 до 128 символов.');
    const nextSalt = crypto.randomUUID();
    const nextHash = password ? nextSalt + ':' + await passwordHash(password,nextSalt) : account.password;
    const updated = await run(db,'UPDATE OR IGNORE users SET email = ?, password = ? WHERE id = ? AND password = ? AND deleting = 0',email,nextHash,account.id,account.password);
    if (!updated.meta.changes) fail('Эта почта недоступна или данные аккаунта уже изменились.',409);
    if (password) await run(db,'DELETE FROM sessions WHERE user_id = ? AND key <> ?',account.id,await digest(sessionToken(request)));
    return json({account:accountView({...account,email})});
  }
  if (isPost && action === 'product') return json(await marketProduct(body.url));
  if (isPost && action === 'profile') {
    const name = required(body.name,45,'Введите имя до 45 символов.');
    const avatar = safeAvatar(body.avatar);
    await run(db,'UPDATE users SET name = ?, avatar = ? WHERE id = ?',name,avatar,account.id);
    for (const {code} of await rows(db,"SELECT code FROM exchanges WHERE EXISTS (SELECT 1 FROM json_each(state, '$.people') WHERE json_extract(value, '$.userId') = ?)",account.id)) {
      await updateGroup(db,code,group => {
        const me = group.people.find(person => person.userId === account.id);
        if (!me) return {changed:false};
        Object.assign(me,{name,avatar});
        return {changed:true};
      });
    }
    return json({account:accountView({...account,name,avatar})});
  }
  if (isPost && action === 'delete') {
    const [salt,hash] = account.password.split(':');
    if (typeof body.password !== 'string' || body.password.length > 128 || await passwordHash(body.password,salt) !== hash) fail('Неверный пароль.',401);
    await run(db,'UPDATE users SET deleting = 1 WHERE id = ?',account.id);
    for (const {code} of await rows(db,'SELECT code FROM exchanges')) {
      try {
        await updateGroup(db,code, group => {
          const me = group.people.find(member => member.userId === account.id);
          return me ? removeMember(group,me) : { changed:false };
        });
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    await run(db,'DELETE FROM users WHERE id = ?',account.id);
    return cookieResponse(request,{deleted:true});
  }
  fail('Страница недоступна.',404);
}

async function syncNotices(db, group, config) {
  const now = today(0);
  const add = async (member, type, message) => {
    if (!member?.userId) return;
    const id = [group.code, member.id, type].join('/');
    await run(db,'INSERT OR IGNORE INTO notices(id,user_id,message,created) SELECT ?,id,?,? FROM users WHERE id = ? AND deleting = 0',id,message,Date.now(),member.userId);
    const deliverEmail = config.MAIL_FROM && config.MAIL_API_KEY;
    const logEmail = config.MAIL_MODE === 'console';
    if (!deliverEmail && !logEmail) return;
    // A negative value is a temporary claim. A stopped process can be retried.
    const claim = -Date.now();
    const picked = await run(db,
      'UPDATE notices SET sent = ? WHERE id = ? AND (sent = 0 OR (sent < 0 AND sent > ?) OR (sent = 2 AND ? = 1))',
      claim,id,claim+60000,logEmail ? 0 : 1);
    if (!picked.meta.changes) return;
    try {
      const user = await first(db,'SELECT email FROM users WHERE id = ? AND deleting = 0',member.userId);
      if (!user) return;
      const payload = {subject:'Под ёлкой', text:message};
      if (logEmail) {
        console.info('[Под ёлкой] Письмо для проверки:', payload);
        await run(db,'UPDATE notices SET sent = 2 WHERE id = ? AND sent = ?',id,claim);
        return;
      }
      const response = await fetch('https://api.resend.com/emails',{
        method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.MAIL_API_KEY,'Idempotency-Key':id},
        body:JSON.stringify({from:config.MAIL_FROM,to:[user.email],...payload}),signal:AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error('Mail provider unavailable');
      await run(db,'UPDATE notices SET sent = 1 WHERE id = ? AND sent = ?',id,claim);
    } catch { await run(db,'UPDATE notices SET sent = 0 WHERE id = ? AND sent = ?',id,claim); }
  };
  if (group.pairs) {
    for (const member of group.people) {
      await add(member,'draw','Жеребьёвка прошла. Откройте обмен.');
      if (!member.got && now >= new Date(Date.parse(group.giftDate)-2*day).toISOString().slice(0,10) && now <= group.giftDate) {
        await add(member,'gift-'+group.giftDate,'Скоро вручение подарков. Проверьте дату в обмене.');
      }
    }
    for (const event of group.mailEvents || []) {
      await add(group.people.find(member => member.id === event.to), 'chat-'+event.id, 'У вас новое сообщение.');
    }
  } else if (group.drawError) {
    await add(group.people.find(member => member.id === group.owner),'draw-failed-'+group.drawDate,'Жеребьёвка не состоялась. Проверьте состав группы и исключения.');
  }
}

function autoDraw(group) {
  if (group.pairs || !group.people.some(member => member.userId) || !group.drawDate || today(0) < group.drawDate) return false;
  const attempt = JSON.stringify([group.drawDate,group.people.map(member => member.id),group.exclusions]);
  if (group.drawError === attempt) return false;
  group.pairs = group.people.length >= 3 ? drawAssignments(group.people.map(member => member.id),group.exclusions) : null;
  group.drawError = group.pairs ? null : attempt;
  return true;
}

function queueDrawTelegram(group, outbox) {
  for (const person of group.people) {
    if (person.tg) outbox.push({ chat:person.tg, text:'🎅 Жеребьёвка в «' + group.title + '» состоялась!',
      rows:[[{ text:'🎁 Мой получатель', callback_data:'t:' + group.code }]] });
  }
}

export async function maintainExchanges(db, config = {}) {
  for (const {code} of await rows(db,'SELECT code FROM exchanges')) {
    try {
      const outbox = [];
      const group = await updateGroup(db,code, value => {
        outbox.length = 0;
        const changed = autoDraw(value);
        if (changed && value.pairs) queueDrawTelegram(value, outbox);
        return { changed, payload:value };
      });
      await flush(config, outbox);
      await syncNotices(db,group,config);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
}

export async function handleApi(request, db, config = {}) {
  try {
    const { pathname, origin } = new URL(request.url);
    const route = /^\/api\/groups(?:\/([A-Z2-9]{8})(?:\/([a-z]+))?)?$/.exec(pathname);
    const isPost = request.method === 'POST';
    if (!isPost && request.method !== 'GET') fail('Метод недоступен.', 405);
    if (isPost && request.headers.get('Origin') && request.headers.get('Origin') !== origin) fail('Запрос с другого сайта отклонён.', 403);
    let body = {};
    if (isPost) {
      const raw = await request.text();
      if (raw.length > (route?.[2] === 'cardphoto' ? 87000 : 18000)) fail('Слишком большой запрос.', 413);
      try { body = JSON.parse(raw); } catch { fail('Некорректные данные.'); }
      if (!body || typeof body !== 'object') fail('Некорректные данные.');
    }
    if (pathname === '/api/gift-idea' && isPost) return await suggestGift(body, config);
    if (pathname === '/api/telegram/webhook' && isPost) {
      if (!config.TELEGRAM_WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== config.TELEGRAM_WEBHOOK_SECRET) fail('Нет доступа.', 403);
      await handleTelegramUpdate(body, db, config);
      return json({ ok: true });
    }
    if (pathname === '/api/telegram/remind' && isPost) {
      if (!config.TELEGRAM_WEBHOOK_SECRET || request.headers.get('Authorization') !== 'Bearer ' + config.TELEGRAM_WEBHOOK_SECRET) fail('Нет доступа.', 403);
      return json({ groups: await runReminders(db, config) });
    }
    if (pathname.startsWith('/api/account/')) return await accountApi(request,db,pathname.split('/').at(-1),body);
    if (!route) fail('Страница недоступна.', 404);
    const [, code, action] = route;
    const account = await getAccount(request,db);
    if (!code && isPost) return json(await createGroup(db, body, account), 201);
    if (!code) fail('Страница недоступна.', 404);
    if (isPost && action === 'join') {
      const { member, token } = await makeMember(account || body, account);
      return json(await updateGroup(db, code, group => {
        const existing = account && group.people.find(person => person.userId === account.id);
        if (existing) return {changed:false,payload:{group:snapshot(group,existing)}};
        if (group.pairs) fail('Состав группы уже закрыт жеребьёвкой.', 409);
        if (group.people.length >= MaxMembers) fail('В группе уже 60 участников.');
        group.people.push(member);
        return { changed: true, payload: { ...(account ? {} : { token }), group: snapshot(group, member) } };
      }), 201);
    }
    const bearer = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{72})$/)?.[1];
    if (!account && !bearer) fail('Войдите в группу по приглашению.',401);
    const key = bearer && await digest(bearer);
    const outbox = [];
    const linkToken = isPost && action === 'telegram' && !body.unlink ? crypto.randomUUID().replaceAll('-', '') : '';
    const linkHash = linkToken && await digest(linkToken);
    let unlinkId;
    const result = await updateGroup(db,code, group => {
      outbox.length = 0;
      unlinkId = undefined;
      const me = group.people.find(member => (account && member.userId === account.id) || (key && member.key === key));
      if (!me) fail('Войдите в группу по приглашению.',401);
      if (isPost && action === 'claim') {
        if (!account || !key || me.key !== key || me.userId) fail('Обмен уже привязан или недоступен.',409);
        me.userId = account.id;
        delete me.key;
        return {changed:true,payload:{group,snapshot:snapshot(group,me)}};
      }
      if (isPost && action === 'delete') {
        unlinkId = me.id;
        return removeMember(group,me);
      }
      if (isPost && action === 'telegram') {
        if (body.unlink) {
          delete me.tg;
          delete me.tgLink;
          unlinkId = me.id;
          return { changed:true, payload:{ group, snapshot:snapshot(group,me) } };
        }
        const bot = String(config.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '');
        if (!config.TELEGRAM_BOT_TOKEN || !/^[a-z0-9_]{5,32}$/i.test(bot)) fail('Telegram-бот пока не подключён.', 503);
        me.tgLink = { hash:linkHash, exp:Date.now() + 15 * 60000 };
        return { changed:true, payload:{ group, snapshot:{ ...snapshot(group,me),
          telegramUrl:'https://t.me/' + bot + '?start=' + code + '_' + linkToken } } };
      }
      const wasDrawn = Boolean(group.pairs);
      if (isPost) {
        applyAction(group,me,action,body,outbox);
        if (action === 'message' || action === 'cardphoto') {
          const target = body.direction === 'giver' ? group.pairs[me.id] : Object.keys(group.pairs).find(id => group.pairs[id] === me.id);
          if (group.people.some(person => person.id === target && person.userId)) {
            group.mailEvents ??= [];
            group.mailEvents.push({id:crypto.randomUUID(),to:target});
          }
        }
      } else if (action) fail('Страница недоступна.',404);
      const drawn = account && !isPost && autoDraw(group);
      if (!wasDrawn && group.pairs) queueDrawTelegram(group, outbox);
      return {changed:Boolean(isPost || drawn),payload:{group,snapshot:snapshot(group,me)}};
    });
    if (unlinkId) await run(db,'DELETE FROM tg_links WHERE code = ? AND member_id = ?',code,unlinkId);
    if (result.deleted) return json(result);
    await flush(config, outbox);
    if (account) await syncNotices(db,result.group,config).catch(console.error);
    return json(result.snapshot);
  } catch (error) {
    if (!error.status) console.error(error);
    return json({ error: error.status ? error.message : 'Не удалось связаться с Лапландией. Попробуйте ещё раз.' }, error.status || 500);
  }
}
