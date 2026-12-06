import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const ideas = JSON.parse(readFileSync(new URL('./dist/gift-ideas.json', import.meta.url), 'utf8'));
const source = readFileSync(new URL('./dist/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const block = source.slice(source.indexOf('// gift-picker:start'), source.indexOf('// gift-picker:end'));
const { pickCatalogIdea, giftTiers } = new Function(block + '\nreturn { pickCatalogIdea, giftTiers };')();
const recipients = ['friend_m', 'friend_f', 'sibling', 'parents', 'colleague', 'teacher', 'partner_m', 'partner_f'];
const vibes = ['cozy', 'practical', 'geek', 'fun', 'sport', 'romantic'];

test('каталог идей корректен', () => {
  assert.ok(ideas.length >= 100);
  assert.equal(new Set(ideas.map(i => i.title)).size, ideas.length, 'названия уникальны');
  for (const idea of ideas) {
    assert.ok(idea.title.trim() && idea.description.trim());
    assert.ok(giftTiers.includes(idea.budget), idea.title + ': бюджет ' + idea.budget);
    assert.ok(idea.tags.length && idea.tags.every(tag => [...recipients, ...vibes].includes(tag)), idea.title + ': теги');
  }
});

test('подбор: любой фильтр даёт идею и не превышает бюджет', () => {
  const base = { recipient: '', vibe: '', interest: '', wishes: '' };
  for (const max of giftTiers) for (const recipient of ['', ...recipients]) for (const vibe of ['', ...vibes]) {
    const found = pickCatalogIdea(ideas, { ...base, max, recipient, vibe }, new Map());
    if (max >= 5000 || !recipient) assert.ok(found, [max, recipient, vibe].join('/'));
    if (found) assert.ok(found.idea.budget <= max);
  }
});

test('подбор: фильтры учитываются, идеи не повторяются, пока не кончится выбор', () => {
  const seen = new Map();
  const filters = { max: 10000, recipient: 'partner_f', vibe: 'romantic', interest: '', wishes: '' };
  const first = pickCatalogIdea(ideas, filters, seen);
  assert.ok(!first.relaxed && first.idea.tags.includes('partner_f') && first.idea.tags.includes('romantic'));
  const titles = new Set([first.idea.title]);
  for (let i = 1; i < first.total; i++) titles.add(pickCatalogIdea(ideas, filters, seen).idea.title);
  assert.equal(titles.size, first.total);
  const wished = pickCatalogIdea(ideas, { max: 50000, recipient: '', vibe: '', interest: '', wishes: 'книги' }, new Map());
  assert.match((wished.idea.title + wished.idea.description).toLowerCase(), /книг/);
  assert.equal(pickCatalogIdea(ideas, { max: 3000, recipient: 'partner_m', vibe: 'sport', interest: '', wishes: 'абракадабра' }, new Map()).relaxed, true);
});
