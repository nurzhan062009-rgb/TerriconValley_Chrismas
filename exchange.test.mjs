import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase, fetchLocal } from './local.mjs';
import { drawAssignments, handleApi } from './server.mjs';

test('draw finds a complete match under exclusions and reports impossible matches', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  for (let attempt = 0; attempt < 40; attempt++) {
    const pairs = drawAssignments(ids, [['a', 'b'], ['c', 'd']]);
    assert.deepEqual(Object.values(pairs).sort(), ids);
    for (const id of ids) assert.notEqual(pairs[id], id);
    for (const [a, b] of [['a', 'b'], ['c', 'd']]) {
      assert.notEqual(pairs[a], b);
      assert.notEqual(pairs[b], a);
    }
  }
  assert.equal(drawAssignments(['a', 'b', 'c'], [['a', 'b']]), null);
});

test('three sessions exchange gifts without exposing assignments or anonymous authors', async () => {
  const db = openDatabase();
  const call = async (path, body, token) => {
    const response = await fetchLocal(new Request('http://127.0.0.1/api/groups' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: token ? { Authorization: 'Bearer ' + token } : {}
    }), db);
    return { status: response.status, data: await response.json() };
  };
  try {
    const created = await call('', { title: 'Тестовый обмен', name: 'Амина', budget: 5000, drawDate: '2026-12-01', giftDate: '2026-12-01' });
    assert.equal(created.status, 201);
    const a = created.data;
    const base = '/' + a.group.code;
    const [b, c] = (await Promise.all([call(base + '/join', { name: 'Борис' }), call(base + '/join', { name: 'Саша' })])).map(r => r.data);
    const actors = [a, b, c];
    const [ai, bi] = actors.map(actor => actor.group.me.id);
    assert.equal((await call(base)).status, 401);
    assert.equal((await call(base + '/draw', {}, b.token)).status, 403);
    assert.equal((await call(base + '/exclude', { a: ai, b: bi }, a.token)).status, 200);
    assert.match((await call(base + '/draw', {}, a.token)).data.error, /невозможно/);
    await call(base + '/exclude', { a: ai, b: bi, remove: true }, a.token);
    await call(base + '/wish', { wishes: [{ title: 'Книга', note: 'На русском', link: 'https://example.org/book' }], avoid: 'Сладкое' }, b.token);
    assert.equal((await call(base + '/draw', {}, a.token)).status, 200);
    const states = await Promise.all(actors.map(async actor => (await call(base, undefined, actor.token)).data));
    assert.equal(new Set(states.map(state => state.target.id)).size, 3);
    assert.equal((await call(base + '/openassignment', {}, a.token)).data.me.assignmentOpened, true);
    const reopened = (await call(base, undefined, a.token)).data;
    assert.equal(reopened.me.assignmentOpened, true);
    assert.equal(reopened.target.id, states[0].target.id);
    assert.equal((await call(base, undefined, b.token)).data.me.assignmentOpened, undefined);
    assert.ok(states.every(state => state.santa === null && !('pairs' in state) && state.people.every(person => !('key' in person) && !('wishes' in person))));
    assert.equal((await call(base + '/join', { name: 'Лена' })).status, 409);
    const giverIndex = states.findIndex(state => state.target.id === bi);
    const giver = actors[giverIndex];
    assert.equal(states[giverIndex].target.wishes[0].title, 'Книга');
    await call(base + '/message', { direction: 'giver', text: 'Какой жанр?' }, giver.token);
    const afterMessage = (await call(base, undefined, b.token)).data;
    assert.deepEqual({ ...afterMessage.incoming[0], at: null }, { text: 'Какой жанр?', type: 'message', own: false, at: null });
    assert.equal(afterMessage.santa, null);
    assert.equal((await call(base + '/message', { direction: 'recipient', text: 'Спасибо!', card: true }, b.token)).status, 400);
    await Promise.all([call(base + '/status', { status: 'got' }, b.token), call(base + '/status', { status: 'bought' }, giver.token)]);
    await call(base + '/message', { direction: 'recipient', text: 'Спасибо!', card: true }, b.token);
    const afterCard = (await call(base, undefined, giver.token)).data;
    assert.equal(afterCard.outgoing[1].type, 'card');
    assert.deepEqual(afterCard.progress, { bought: 1, got: 1, total: 3 });
    assert.equal((await call(base + '/delete', {}, b.token)).status, 200);
    assert.equal((await call(base, undefined, b.token)).status, 401);
    const afterDeletion = (await call(base, undefined, giver.token)).data;
    assert.equal(afterDeletion.target.name, 'Участник удалён');
    assert.deepEqual(afterDeletion.outgoing, []);
  } finally {
    db.close();
  }
});

test('three accounts can reopen an exchange, receive private assignments and retain wishlist size', async () => {
  const db = openDatabase();
  const call = async (path, body, cookie) => {
    const r = await fetchLocal(new Request('http://localhost/api/' + path,{
      method:body ? 'POST' : 'GET',body:body && JSON.stringify(body),headers:cookie ? {Cookie:cookie} : {}
    }),db);
    return {status:r.status, data:await r.json(), cookie:r.headers.get('Set-Cookie')?.split(';')[0]};
  };
  const credentials = i => ({ email:'person'+i+'@example.org',password:'test-password' });
  const date = new Date(Date.now()+5*3600000).toISOString().slice(0,10);
  try {
    const accounts = await Promise.all([1,2,3].map(i => call('account/register',{...credentials(i),name:'Участник '+i})));
    assert.ok(accounts.every(account => account.status === 201 && account.cookie));
    const [a,b,c] = accounts.map(account => account.cookie);
    const created = await call('groups',{title:'Обмен',budget:3000,drawDate:date,giftDate:date},a);
    assert.equal(created.status,201);
    assert.equal(created.data.token,undefined);
    const group = 'groups/'+created.data.group.code;
    await call(group+'/join',{},b);
    await call(group+'/join',{},c);
    assert.equal((await call(group+'/join',{},c)).data.group.people.length,3);
    assert.equal((await call(group+'/roster',{names:['Амина','Данияр']},b)).status,403);
    assert.deepEqual((await call(group+'/roster',{names:['Амина','Данияр']},a)).data.roster,['Амина','Данияр']);
    assert.equal((await call(group,null,c)).data.roster,undefined);
    assert.equal((await call(group+'/fund',{title:'Общий подарок',goal:5000},a)).status,200);
    assert.equal((await call(group+'/pledge',{amount:700,confirmed:true},b)).data.fund.mine.amount,700);
    assert.deepEqual((await call(group,null,c)).data.fund,
      {title:'Общий подарок',goal:5000,total:700,promised:700,mine:null});
    assert.equal((await call(group+'/wish',{wishes:[{title:'Свитер',size:'M'}],letter:'Дорогой Санта,\nмечтаю о свитере.'},b)).status,200);
    assert.equal((await call(group+'/wish',{wishes:[{title:'Свитер',size:'x'.repeat(31)}]},b)).status,400);
    assert.equal((await call(group+'/wish',{wishes:[],letter:'x'.repeat(1801)},b)).status,400);
    const fresh = await call('account/login',credentials(2));
    assert.equal((await call('account/login',{...credentials(2),password:'incorrect'})).status,401);
    assert.equal((await call('account/me',null,fresh.cookie)).data.groups.length,1);
    const views = await Promise.all([a,b,c].map(cookie => call(group,null,cookie)));
    assert.ok(views.every(({data}) => data.drawn && !data.santa && !data.pairs));
    assert.equal(new Set(views.map(({data}) => data.target.id)).size,3);
    const giver = views.findIndex(({data}) => data.target.id === views[1].data.me.id);
    assert.equal(views[giver].data.target.wishes[0].size,'M');
    assert.equal(views[1].data.me.letter,'Дорогой Санта,\nмечтаю о свитере.');
    assert.equal(views[giver].data.target.letter,views[1].data.me.letter);
    const giverCookie = [a,b,c][giver];
    const shipment = (await call(group+'/parcel',{},giverCookie)).data.parcel.outgoing;
    assert.match(shipment.code,/^[0-9]{6}$/);
    assert.deepEqual((await call(group,null,b)).data.parcel.incoming,{received:false});
    assert.equal((await call(group+'/parcel',{receive:true,code:'bad'},b)).status,400);
    assert.equal((await call(group+'/parcel',{receive:true,code:shipment.code},b)).data.me.got,true);
    const photo = 'data:image/jpeg;base64,/9j/2Q==';
    assert.equal((await call(group+'/cardphoto',{direction:'recipient',card:true,text:'Спасибо!',photo},b)).status,200);
    assert.ok((await call(group,null,giverCookie)).data.outgoing.some(message => message.photo === photo));
    const outsiderCookie = [a,b,c].find(cookie => cookie !== b && cookie !== giverCookie);
    assert.ok(!JSON.stringify((await call(group,null,outsiderCookie)).data).includes(photo));
    assert.equal((await call('account/me',null,giverCookie)).data.groups[0].recipient,undefined);
    await call(group+'/openassignment',{},giverCookie);
    assert.equal((await call('account/me',null,giverCookie)).data.groups[0].recipient,views[1].data.me.name);
    assert.equal(views.find((_,i) => i !== giver && i !== 1).data.target.letter,undefined);
    assert.equal((await call(group,null)).status,401);
    const before = (await call('account/me',null,b)).data.notices;
    await call(group,null,b);
    assert.deepEqual((await call('account/me',null,b)).data.notices,before);
    await call(group+'/message',{direction:'giver',text:'Какой цвет?'},[a,b,c][giver]);
    const feed = (await call('account/me',null,b)).data.notices;
    assert.ok(feed.some(notice => notice.message === 'У вас новое сообщение.'));
    assert.ok(feed.every(notice => !JSON.stringify(notice).includes('Какой цвет?')));
    assert.equal((await call('account/delete',{password:credentials(2).password},b)).status,200);
    assert.equal((await call('account/me',null,fresh.cookie)).status,401);
    const after = await call(group,null,[a,b,c][giver]);
    assert.equal(after.data.target.name,'Участник удалён');
    assert.equal(after.data.target.letter,undefined);
    const newEmail = 'updated@example.org';
    assert.equal((await call('account/credentials',{email:newEmail,password:'wrong',newPassword:'rotated-pass'},a)).status,401);
    assert.equal((await call('account/credentials',{email:newEmail,password:credentials(1).password,newPassword:'rotated-pass'},a)).status,200);
    assert.equal((await call('account/login',{email:newEmail,password:'rotated-pass'})).status,200);
    assert.equal((await call('account/login',credentials(1))).status,401);
  } finally {db.close();}
});

test('notifications send only once and chat email contains neither sender nor message', async context => {
  const { handleApi, maintainExchanges } = await import('./server.mjs');
  const db = openDatabase();
  context.after(() => db.close());
  const emails = [];
  const seenKeys = new Set();
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const key = options.headers['Idempotency-Key'];
    assert.ok(key);
    assert.ok(!seenKeys.has(key), 'email was submitted twice');
    seenKeys.add(key);
    emails.push(JSON.parse(options.body));
    return Response.json({ id: key });
  });
  const config = { MAIL_FROM: 'sender@example.org', MAIL_API_KEY: 'test' };
  const request = async (route, body, cookie) => {
    const result = await handleApi(new Request('http://localhost/api/' + route, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: cookie ? { Cookie: cookie } : {}
    }), db, config);
    return { status: result.status, data: await result.json(), cookie: result.headers.get('Set-Cookie')?.split(';')[0] };
  };
  const today = offset => new Date(Date.now() + 5 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
  const accounts = await Promise.all([1, 2, 3].map(i => request('account/register', {
    email: 'mail' + i + '@example.org', password: 'test-password', name: 'Участник ' + i
  })));
  assert.ok(accounts.every(account => account.status === 201));
  const [a, b, c] = accounts.map(account => account.cookie);
  const created = await request('groups', { title: 'Проверка писем', budget: 3000, drawDate: today(0), giftDate: today(2) }, a);
  assert.equal(created.status, 201);
  const base = 'groups/' + created.data.group.code;
  assert.equal((await request(base + '/join', {}, b)).status, 201);
  assert.equal((await request(base + '/join', {}, c)).status, 201);
  const draw = await request(base + '/draw', {}, a);
  assert.equal(draw.status, 200);
  assert.equal(emails.filter(email => /Жеребьёвка прошла/.test(email.text)).length, 3);
  assert.equal(emails.filter(email => /Скоро вручение/.test(email.text)).length, 3);
  assert.equal((await request(base + '/message', { direction: 'giver', text: 'Это приватный текст.' }, a)).status, 200);
  const chat = emails.filter(email => email.text === 'У вас новое сообщение.');
  assert.equal(chat.length, 1);
  const recipient = accounts.find(account => account.data.account.name === draw.data.target.name);
  assert.deepEqual(chat[0].to, [recipient.data.account.email]);
  await Promise.all([maintainExchanges(db, config), maintainExchanges(db, config)]);
  assert.equal(emails.length, 7);
});


test('gift generator forwards preferences and accepts a structured idea or signals fallback', async t => {
  const filters = { budget:'До 5000 ₸', mood:'Уют', interest:'Музыка', format:'Вещь',
    occasion:'Новый год', wishes:'Без сладкого', recent:['Плакат'] };
  const config = { GIFT_AI_URL:'https://provider.invalid/v1/chat/completions', GIFT_AI_MODEL:'test-model' };
  const ask = () => handleApi(new Request('http://localhost/api/gift-idea', {
    method:'POST', body:JSON.stringify(filters)
  }), null, config);
  const idea = { title:'Закладки с нотами', description:'Подберите мотив из любимой песни.' };
  const provider = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, config.GIFT_AI_URL);
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, config.GIFT_AI_MODEL);
    assert.deepEqual(JSON.parse(payload.messages[1].content), filters);
    return Response.json({choices:[{message:{content:JSON.stringify(idea)}}]});
  });
  assert.deepEqual(await (await ask()).json(), idea);
  provider.mock.mockImplementation(async () => Response.json({choices:[{message:{content:'invalid JSON'}}]}));
  assert.equal((await ask()).status, 503);
  provider.mock.mockImplementation(async () => { throw new Error('offline'); });
  assert.deepEqual(await (await ask()).json(), {available:false});
});
