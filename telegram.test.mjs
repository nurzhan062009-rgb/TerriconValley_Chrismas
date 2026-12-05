import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase, fetchLocal } from './local.mjs';
import { handleTelegramUpdate, runReminders } from './server.mjs';

test('telegram: привязка с сайта, уведомления и анонимность', async () => {
  const env = { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_BOT_USERNAME: 'test_bot' };
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.telegram.org/bot')) return realFetch(url, init);
    sent.push({ method: String(url).split('/').pop(), ...JSON.parse(init.body) });
    return Response.json({ ok: true, result: {} });
  };
  const savedEnv = { ...process.env };
  Object.assign(process.env, env);
  const db = openDatabase();
  const call = async (path, body, token) => {
    const response = await fetchLocal(new Request('http://127.0.0.1/api/groups' + path, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: token ? { Authorization: 'Bearer ' + token } : {}
    }), db);
    return { status: response.status, data: await response.json() };
  };
  const bot = (chat, text) => handleTelegramUpdate({ update_id: 1, message: { chat: { id: chat, type: 'private' }, text } }, db, env);
  const texts = chat => sent.filter(m => m.chat_id === chat || m.chat_id === String(chat)).map(m => m.text);
  try {
    const a = (await call('', { title: 'Тест', name: 'Амина', budget: 5000, drawDate: '2026-12-01', giftDate: '2026-12-31' })).data;
    const base = '/' + a.group.code;
    const b = (await call(base + '/join', { name: 'Борис' })).data;
    const c = (await call(base + '/join', { name: 'Саша' })).data;

    // ссылка без авторизации недоступна
    assert.equal((await call(base + '/telegram', {})).status, 401);
    const link = (await call(base + '/telegram', {}, b.token)).data;
    assert.match(link.telegramUrl, /^https:\/\/t\.me\/test_bot\?start=[A-Z2-9]{8}_[a-f0-9]{32}$/);
    const startArg = new URL(link.telegramUrl).searchParams.get('start');

    // неверный токен не привязывает
    await bot(222, '/start ' + base.slice(1) + '_' + '0'.repeat(32));
    assert.match(texts(222).at(-1), /недействительна|устарела/);
    await bot(111, '/start ' + startArg);
    assert.match(texts(111).at(-1), /Telegram подключён/);
    assert.equal((await call(base, undefined, b.token)).data.telegram, true);
    assert.equal((await call(base, undefined, a.token)).data.telegram, false);
    // одноразовость
    await bot(333, '/start ' + startArg);
    assert.match(texts(333).at(-1), /устарела/);

    // жеребьёвка → уведомление только привязанному
    await call(base + '/draw', {}, a.token);
    assert.ok(texts(111).some(t => /Жеребьёвка/.test(t)));
    assert.equal(texts(444).length, 0);

    // сообщение даритель → получатель (Борис) приходит анонимно
    const states = await Promise.all([a, b, c].map(async x => (await call(base, undefined, x.token)).data));
    const giverIdx = states.findIndex(s => s.target.id === states[1].me.id);
    const giver = [a, b, c][giverIdx];
    sent.length = 0;
    await call(base + '/message', { direction: 'giver', text: 'Какой размер?' }, giver.token);
    const msg = texts(111).at(-1);
    assert.match(msg, /Какой размер\?/);
    assert.ok(!msg.includes(states[giverIdx].me.name), 'имя дарителя не должно раскрываться');

    // ответ через бота (reply на force_reply) доходит до дарителя
    const prompt = '✍️ ...\n\nГруппа: ' + base.slice(1) + ' · recipient';
    await handleTelegramUpdate({ update_id: 2, message: { chat: { id: 111, type: 'private' }, text: 'Размер M',
      reply_to_message: { from: { is_bot: true }, text: prompt } } }, db, env);
    const after = (await call(base, undefined, giver.token)).data;
    assert.equal(after.outgoing.at(-1).text, 'Размер M');
    assert.equal(after.outgoing.at(-1).own, false);

    // чужой чат не может писать от имени участника
    await handleTelegramUpdate({ update_id: 3, message: { chat: { id: 999, type: 'private' }, text: 'взлом',
      reply_to_message: { from: { is_bot: true }, text: prompt } } }, db, env);
    assert.match(texts(999).at(-1), /не подключён/);

    // напоминание: вручение через 2 дня
    const soon = new Date(Date.now() + 5 * 3600000 + 86400000).toISOString().slice(0, 10);
    const row = await db.prepare('SELECT state FROM exchanges').bind().first();
    const group = JSON.parse(row.state); group.giftDate = soon;
    await db.prepare('UPDATE exchanges SET state = ?').bind(JSON.stringify(group)).run();
    sent.length = 0;
    assert.equal(await runReminders(db, env), 1);
    assert.ok(texts(111).some(t => /Скоро вручение/.test(t)));
    sent.length = 0;
    assert.equal(await runReminders(db, env), 0, 'повторно не напоминаем');

    // отключение
    assert.equal((await call(base + '/telegram', { unlink: true }, b.token)).data.telegram, false);
    sent.length = 0;
    await call(base + '/message', { direction: 'giver', text: 'ещё одно' }, giver.token);
    assert.equal(texts(111).length, 0);
    await bot(444,'/new Новая группа | 5000 | 2025-12-20 | 2025-12-25');
    const newCode = /\/join ([A-Z2-9]{8})/.exec(texts(444).at(-1))?.[1];
    assert.ok(newCode);
    await bot(555,'/join '+newCode);
    await bot(666,'/join '+newCode);
    await bot(555,'/wish '+newCode+' Книга | в мягкой обложке');
    await bot(444,'/draw '+newCode);
    assert.ok(texts(555).some(text => /Жеребьёвка/.test(text)));
  } finally {
    globalThis.fetch = realFetch;
    for (const key of Object.keys(env)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    db.close();
  }
});
