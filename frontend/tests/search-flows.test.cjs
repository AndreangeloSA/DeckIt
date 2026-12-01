const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

for (const language of ['pt-BR', 'en']) {
test(`search requests across home, search, creation and editing (${language})`, async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const card = { id: 42, name: 'Test Dragon', small_image_url: 'https://images.test/small.jpg', image_url: 'https://images.test/full.jpg', desc: '<script>unsafe</script>\nDescription', atk: 0, defense: 2500, level: 8, type: 'Monster', race: 'Dragon' };
    if (language !== 'fallback') {
      card.name_pt = 'Dragão de Teste';
      card.desc_pt = '<script>inseguro</script>\nDescrição em português';
      await page.addInitScript(value => localStorage.setItem('deckit.local.language', value), language);
    }
    const expectedName = () => language === 'pt-BR' ? card.name_pt : card.name;
    const expectedDescription = () => language === 'pt-BR' ? card.desc_pt : card.desc;
    const images = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'images.test') {
        images.push(url.pathname);
        return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="421" height="614"><rect width="421" height="614" fill="tan"/></svg>' });
      }
      if (url.pathname === '/api/users/general-info/') return route.fulfill({ json: { email: 'test@example.com', date_joined: '2026-01-01T00:00:00Z' } });
      if (url.pathname === '/api/decks/card_usage_stats/') return route.fulfill({ json: { total_cards_used: 1, most_used_card: { card__name: card.name, card__name_pt: card.name_pt } } });
      if (url.pathname === '/api/users/favorite/') return route.fulfill({ json: { cards: [{ card: 42 }], favorite_card_count: 1 } });
      if (url.pathname.includes('/api/decks/decks/')) return route.fulfill({ json: { id: 1, name: 'Test deck', description: 'Full width description', card: [{card: 42, card_quantity: 1}] } });
      if (url.pathname.endsWith('/cards/search/')) return route.fulfill({ json: { results: [card], count: 2, next: url.searchParams.get('page') === '2' ? null : '?page=2' } });
      if (url.pathname.includes('/api/')) return route.fulfill({ json: { results: [card], count: 1, next: null } });
      const file = path.join(__dirname, '..', decodeURIComponent(url.pathname));
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };
      try { return route.fulfill({ body: await fs.readFile(file), contentType: types[path.extname(file)] || 'application/octet-stream' }); }
      catch { return route.fulfill({ status: 404, body: '' }); }
    });
    await page.addInitScript(() => localStorage.setItem('deckit.api.session.v1', JSON.stringify({access:'test', user:{username:'test'}})));
    const field = language === 'pt-BR' ? 'name_pt' : 'name';
    async function checkRequest(action, query, expected = {}) {
      const pending = page.waitForRequest(request => {
        const url = new URL(request.url());
        return url.pathname.endsWith('/cards/search/') && url.searchParams.get(field) === query
          && Object.entries(expected).every(([key, value]) => url.searchParams.get(key) === value);
      });
      const [request] = await Promise.all([pending, action()]);
      const params = new URL(request.url()).searchParams;
      assert.equal(params.has(field === 'name' ? 'name_pt' : 'name'), false);
    }
    await page.goto('http://deckit.test/index.html');
    await page.locator('#card-search').fill('Home');
    await checkRequest(() => page.locator('.card-search-submit').click(), 'Home');
    await page.waitForURL('**/search.html?**');
    await page.locator('#card-query').fill('Manual');
    await checkRequest(() => page.locator('.card-search-submit').click(), 'Manual');
    await checkRequest(() => page.locator('.search-load-more:not(#builder-favorites):visible').click(), 'Manual', {page:'2'});
    await checkRequest(() => page.locator('#card-query').fill('Automatic'), 'Automatic');
    for (const file of ['create-deck.html', 'create-deck.html?edit=1']) {
      await page.goto('http://deckit.test/' + file);
      await page.locator('#save-deck-button').waitFor();
      if (file.includes('edit=')) await page.locator('.chosen-card').waitFor();
      for (const section of ['main', 'extra', 'side']) {
        await page.locator('[data-deck-section="' + section + '"]').click();
        const query = file + section;
        await page.locator('#builder-search').fill(query);
        await checkRequest(() => page.locator('#search-cards-button').click(), query, {deck_section:section});
        await checkRequest(() => page.locator('.search-load-more:not(#builder-favorites):visible').click(), query, {deck_section:section, page:'2'});
      }
      await checkRequest(() => page.locator('#builder-search').fill(file + 'auto'), file + 'auto');
      await page.locator('#builder-search').fill(file + 'filtered');
      await page.locator('[aria-controls="builder-card-filters"]').click();
      await page.locator('#builder-card-filters [name="level"]').fill('8');
      await checkRequest(() => page.locator('#search-cards-button').click(), file + 'filtered', {level:'8', deck_section:'side'});
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
}
