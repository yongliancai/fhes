// Synthetic, isolated review display. Routes substitute candidates only inside this context.
// No manifest or production asset file is changed and no account/student data is loaded.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setup, teardown, ROOT, shot } from './helpers.mjs';

after(teardown);

test('candidate WebP pair and cropped backdrop render in the real zoo without changing production fallback', async () => {
    const protectedFile = resolve(ROOT, 'src/data/art-manifest.js');
    const before = readFileSync(protectedFile, 'utf8');
    const { url, browser } = await setup();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    try {
        await page.goto(url + 'tests/fixtures/backup-v4.json');
        const fallback = await page.evaluate(async () => (await import('/src/art/sprites.js')).artUrl('land-03', 3));
        assert.equal(fallback, null, 'production still uses SVG for the unapproved capybara');
        // A fresh document/module graph gets a test-only manifest. This is not a publication.
        await context.route('**/src/data/art-manifest.js', route => route.fulfill({ contentType: 'text/javascript', body: "export const ART_ASSETS=Object.freeze({'land-01':Object.freeze(['adult']),'land-02':Object.freeze(['adult','young'])}); export const BACKDROPS=Object.freeze(['land']); export const PROPS=Object.freeze({});" }));
        for (const key of ['land-02_adult', 'land-02_young', 'bg-land']) {
            await context.route(`**/assets/creatures/${key}.webp`, route => route.fulfill({ path: resolve(ROOT, `assets/candidates/${key}.webp`), contentType: 'image/webp' }));
        }
        await page.reload();
        await page.evaluate(async () => {
            document.body.replaceChildren();
            const base = document.createElement('base');
            base.href = '/'; document.head.append(base);
            document.body.style.cssText = 'margin:0;padding:20px;box-sizing:border-box;background:#111a2a;color:#fff;font:16px sans-serif';
            document.documentElement.classList.add('reduce-motion');
            const css = document.createElement('link');
            css.rel = 'stylesheet'; css.href = '/src/ui/zoo.css';
            await new Promise((loaded, failed) => { css.onload = loaded; css.onerror = failed; document.head.append(css); });
            const heading = document.createElement('h1');
            heading.textContent = 'FHES historical pilot rendering regression'; document.body.append(heading);
            const note = document.createElement('p');
            note.textContent = 'Human-approved dog pair, cat baseline and land backdrop; historical review copies are substituted only in this isolated test context.';
            document.body.append(note);
            const { CATALOG } = await import('/src/data/catalog.js');
            const { createZoo } = await import('/src/ui/zoo.js');
            const dog = CATALOG.find(item => item.id === 'land-02');
            const cat = CATALOG.find(item => item.id === 'land-01');
            const zoo = createZoo({ world: 'land', actors: [
                { item: dog, stage: 2, title: 'Approved adult dog' },
                { item: dog, stage: 0, title: 'Approved puppy' },
                { item: cat, stage: 2, title: 'Approved style baseline' },
            ], decorLevel: 0, label: 'Candidate environment', reducedMotion: () => true, onDetail: () => {}, onInteract: () => {} });
            zoo.el.style.cssText = 'width:100%;max-width:1200px';
            document.body.append(zoo.el);
        });
        await page.waitForFunction(() => document.querySelectorAll('.zoo-actor img').length === 3 && [...document.querySelectorAll('.zoo img')].every(img => img.complete && img.naturalWidth > 0));
        await page.evaluate(() => Promise.all([...document.querySelectorAll('.zoo img')].map(img => img.decode())));
        await page.waitForFunction(() => [...document.querySelectorAll('.zoo-actor img')].every(img => img.getBoundingClientRect().height > 20 && img.getBoundingClientRect().width > 20));
        const dimensions = await page.locator('.zoo-back img').evaluate(img => [img.naturalWidth, img.naturalHeight]);
        assert.deepEqual(dimensions, [1920, 864]);
        assert.equal(await page.locator('.zoo-actor img').count(), 3);
        await shot(page, 'art-candidates-laptop');
        await page.setViewportSize({ width: 375, height: 812 });
        await page.waitForTimeout(100);
        assert.equal(await page.locator('.zoo-actor img').first().isVisible(), true);
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
        assert.equal(fits, true, 'review scene fits a phone');
        await shot(page, 'art-candidates-phone');
        assert.deepEqual(errors, []);
        assert.equal(readFileSync(protectedFile, 'utf8'), before);
    } finally { await context.close(); }
});
