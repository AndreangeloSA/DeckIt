const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

for (const language of ['pt-BR', 'en', 'es']) {
test(`deck read-only view, translations and statistics layout (${language})`, async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const card = { id: 42, name: 'The Very Long Name of the Legendary Dragon of the Ancient Kingdom', small_image_url: 'https://images.test/small.jpg', image_url: 'https://images.test/full.jpg', desc: '<script>unsafe</script>\nDescription', atk: 0, defense: 2500, level: 8, type: 'Monster', race: 'Dragon' };
    if (language !== 'fallback') {
      card.name_pt = 'Dragão Lendário do Antigo Reino com Nome Muito Longo';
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
    await page.addInitScript(() => localStorage.setItem('deckit.api.session.v1', JSON.stringify({access:'test', user:{username:'test'}})));
    const messages = {
      'pt-BR': ['Nenhuma carta adicionada à seção Principal.', 'Nenhuma carta adicionada à seção Extra.', 'Nenhuma carta adicionada à seção Adicional.'],
      en: ['No cards added to the Main section.', 'No cards added to the Extra section.', 'No cards added to the Side section.'],
      es: ['No hay cartas añadidas a la sección Principal.', 'No hay cartas añadidas a la sección Extra.', 'No hay cartas añadidas a la sección Banquillo.'],
    };
    await page.goto('http://deckit.test/deck.html?id=1');
    await page.locator('[data-quantity]').waitFor();
    assert.equal(await page.locator('.card-quantity button').count(), 0);
    assert.equal(await page.locator('[data-quantity]').textContent(), '1');
    for (const width of [360, 1280]) {
      await page.setViewportSize({width,height:900});
      const tabs = await page.locator('.single-deck-section-bar').boundingBox();
      const counter = await page.locator('#deck-section-count').boundingBox();
      const grid = await page.locator('#deck-card-list').boundingBox();
      assert.ok(counter.y >= tabs.y + tabs.height);
      assert.ok(grid.y >= counter.y + counter.height);
      assert.equal(await page.locator('#deck-section-count').evaluate(el => getComputedStyle(el).textAlign), 'right');
    }
    await page.locator('[data-view-section="side"]').click();
    assert.equal(await page.locator('.empty-decks').textContent(), messages[language][2]);
    await page.locator('#edit-deck-button').click();
    await page.waitForURL('**/create-deck.html?edit=1');
    await page.locator('.chosen-card').waitFor();
    assert.equal(await page.locator('.chosen-card select').count(), 1);
    await page.goto('http://deckit.test/create-deck.html');
    assert.equal(await page.locator('.deck-info-editor').getAttribute('open'), '');
    for (const [i, section] of ['main','extra','side'].entries()) {
      await page.locator('[data-deck-section="'+section+'"]').click();
      assert.equal(await page.locator('.chosen-card-items p').textContent(), messages[language][i]);
    }
    await page.goto('http://deckit.test/account.html');
    await page.locator('.account-stats[aria-busy="false"]').waitFor();
    for (const width of [360,1280]) {
      await page.setViewportSize({width,height:900});
      const positions = await page.locator('.stat-label').evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
      assert.ok(Math.max(...positions) - Math.min(...positions) < 1);
      const name = page.locator('[data-profile-stat="most-used"]');
      assert.equal(await name.evaluate(el => getComputedStyle(el).whiteSpace), 'normal');
      assert.ok(await name.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (width === 360) assert.ok(await name.evaluate(el => el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight)));
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
}
