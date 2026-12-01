const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('search chooses the language field, separates cache entries and preserves filters', async () => {
  const storage = new Map();
  const requests = [];
  const window = { addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/api.js'), 'utf8'), {
    window, URL, URLSearchParams, Headers, FormData, console,
    document: { querySelector: () => null },
    location: { protocol: 'http:', port: '8000', origin: 'http://localhost:8000', href: 'http://localhost:8000/' },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    fetch: async url => {
      requests.push(new URL(url));
      return { ok: true, status: 200, text: async () => JSON.stringify({ results: [], count: 0 }) };
    },
  });
  const api = window.DeckItAPI;
  const searches = () => requests.filter(url => url.pathname.endsWith('/cards/search/'));
  for (const [language, field] of [[null, 'name_pt'], ['en', 'name'], ['pt-BR', 'name_pt']]) {
    if (language) storage.set('deckit.local.language', language);
    await api.searchCards('Dragon', { level: 8, deck_section: 'main' }, 2);
    const matching = searches().find(url => url.searchParams.has(field));
    assert.equal(matching.searchParams.get(field), 'Dragon');
    assert.equal(matching.searchParams.has(field === 'name' ? 'name_pt' : 'name'), false);
    assert.equal(matching.searchParams.get('page'), '2');
    assert.equal(matching.searchParams.get('level'), '8');
    assert.equal(matching.searchParams.get('deck_section'), 'main');
  }
  assert.equal(searches().length, 2, 'returning to Portuguese reuses only the Portuguese cache');
  await api.cardById(42);
  const byId = searches().at(-1).searchParams;
  assert.equal(byId.get('id'), '42');
  assert.equal(byId.has('name'), false);
  assert.equal(byId.has('name_pt'), false);
});
