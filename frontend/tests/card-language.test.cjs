const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

for (const language of ['fallback', 'pt-BR', 'en']) {
test(`localized card names and descriptions across screens (${language})`, async () => {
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
      if (url.pathname.includes('/api/')) return route.fulfill({ json: { results: [card], count: 1, next: null } });
      const file = path.join(__dirname, '..', decodeURIComponent(url.pathname));
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };
      try { return route.fulfill({ body: await fs.readFile(file), contentType: types[path.extname(file)] || 'application/octet-stream' }); }
      catch { return route.fulfill({ status: 404, body: '' }); }
    });
    for (const file of ['search.html?q=Dragon', 'favorites.html', 'deck.html?id=1', 'create-deck.html?edit=1']) {
      await page.addInitScript(() => localStorage.setItem('deckit.api.session.v1', JSON.stringify({access: 'test', user: {username: 'test'}})));
      await page.goto('http://deckit.test/' + file);
      const button = page.locator('[data-preview-card="42"]').first();
      await button.waitFor();
      const region = file.startsWith('create-deck') ? page.locator('.chosen-card').first() : button;
      assert.ok((await region.textContent()).includes(expectedName()));
      await button.click();
      const dialog = page.locator('.card-preview-dialog[open]');
      await dialog.waitFor();
      assert.equal(await dialog.locator('h2').textContent(), expectedName());
      assert.equal(await dialog.locator('.card-preview-description').textContent(), expectedDescription());
      assert.equal(await dialog.locator('img').getAttribute('alt'), expectedName());
      assert.equal(await dialog.locator('script').count(), 0);
    }
    await page.goto('http://deckit.test/account.html');
    await page.locator('.account-stats[aria-busy="false"]').waitFor();
    assert.equal(await page.locator('[data-profile-stat="most-used"]').textContent(), expectedName());
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
}
