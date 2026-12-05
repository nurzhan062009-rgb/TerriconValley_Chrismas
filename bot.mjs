import { handleTelegramUpdate, runReminders, tg } from './server.mjs';

// Локальный режим: бот опрашивает Telegram (long polling) в том же процессе, что и сайт.
// На хостинге вместо этого используется webhook: см. README, раздел «Telegram-бот».
export function startBot(db, env) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.log('Telegram: TELEGRAM_BOT_TOKEN не задан, бот выключен.');
    return;
  }
  if (env.TELEGRAM_MODE === 'webhook') {
    console.log('Telegram: режим webhook, опрос не запускается.');
    return;
  }
  (async () => {
    const me = await tg(env, 'getMe');
    if (!me?.ok) return console.error('Telegram: не удалось проверить токен. Проверьте TELEGRAM_BOT_TOKEN и интернет.');
    env.TELEGRAM_BOT_USERNAME ||= me.result.username;
    console.log('Telegram: бот @' + env.TELEGRAM_BOT_USERNAME + ' запущен');
    await tg(env, 'deleteWebhook');
    await tg(env, 'setMyCommands', { commands: [
      { command: 'groups', description: 'Мои группы и подарки' },
      { command: 'new', description: 'Создать обмен' },
      { command: 'join', description: 'Вступить по коду' },
      { command: 'wish', description: 'Добавить пожелание' },
      { command: 'start', description: 'О боте' }
    ] });
    let offset = 0;
    for (;;) {
      const updates = await tg(env, 'getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, 65000);
      if (!updates?.ok) { await new Promise(resolve => setTimeout(resolve, 3000)); continue; }
      for (const update of updates.result) {
        offset = update.update_id + 1;
        handleTelegramUpdate(update, db, env);
      }
    }
  })();
  const remind = () => runReminders(db, env).catch(error => console.error('reminders:', error.message));
  setTimeout(remind, 15000);
  setInterval(remind, 3600000).unref();
}
