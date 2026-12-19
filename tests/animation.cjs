// Optional browser test. Set BASE_URL, QA_OUT and optionally PIXEL_STRIP to a Pixel Forge 8 × 16 px strip.
const { chromium } = require('playwright');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const dir = resolve(process.env.QA_OUT || 'motion-output');
(async () => {
  await fs.mkdir(dir);
  const browser = await chromium.launch({ channel: process.env.CHANNEL || 'msedge' });
  const errors = [];
  try {
    const p = await browser.newPage({
      viewport: { width: 1180, height: 840 },
      reducedMotion: 'reduce',
    });
    p.on('pageerror', (err) => errors.push(err.message));
    p.setDefaultTimeout(7500);
    const check = async (name) => {
      const download = p.waitForEvent('download');
      await p.locator('#motion-export').click();
      const dl = await download;
      assert.equal(dl.suggestedFilename(), 'motion-godot.zip');
      await dl.saveAs(join(dir, name + '.zip'));
    };
    await p.goto(base + '?lang=sk&mode=animation');
    await p.waitForSelector('#film-strip button');
    assert.equal(await p.getAttribute('#run', 'aria-label'), 'Prehrať');
    assert.equal(await p.locator('#film-strip button').count(), 8);
    await p.locator('#app').screenshot({ path: join(dir, 'desk.png') });
    await check('moth-web');
    await p.click('#prev');
    assert.equal(await p.inputValue('#scrub'), '7');
    await p.click('#next');
    assert.equal(await p.inputValue('#scrub'), '0');
    await p.click('#run');
    await p.waitForFunction(() => +document.getElementById('scrub').value > 0);
    await p.click('#run');
    await p.keyboard.press('End');
    assert.equal(await p.inputValue('#scrub'), '7');
    await p.fill('#cols', '7');
    assert.ok(await p.isDisabled('#motion-export'));
    assert.ok(await p.isVisible('.mot-error'));
    await p.fill('#cols', '4');
    await p.fill('#rows', '2');
    await p.check('#ping');
    await p.locator('#fps').evaluate((e) => {
      e.value = 6;
      e.dispatchEvent(new Event('input'));
    });
    assert.equal(await p.locator('#film-strip button').count(), 14);
    await check('grid-web');
    await p.locator('#film-strip button').nth(8).click();
    assert.match(await p.innerText('#take'), /^frame-007/);
    await p.click('#atlas-mode');
    assert.equal(await p.textContent('#count'), '24');
    await p.click('#motion-mode');
    assert.equal(await p.inputValue('#scrub'), '8');
    if (process.env.PIXEL_STRIP) {
      await p.setInputFiles('#strip-png', process.env.PIXEL_STRIP);
      await p.waitForFunction(
        () => document.getElementById('film-format').textContent === '128 × 16',
      );
      assert.equal(await p.inputValue('#cols'), '8');
      assert.equal(await p.inputValue('#rows'), '1');
      await check('pixel-web');
    }
    await p.setInputFiles('#strip-png', {
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from('bad'),
    });
    await p.waitForSelector('.notice-toast');
    assert.equal(await p.locator('#film-strip button').count(), 14);
    await p.click('#moth');
    await p.uncheck('#ping');
    await p.click('#matte');
    for (const lang of ['sk', 'en'])
      for (const width of [320, 375, 430, 700, 701, 768, 910, 1024, 1440]) {
        await p.setViewportSize({ width, height: 830 });
        await p.goto(base + '?lang=' + lang + '&mode=animation');
        await p.waitForSelector('#film-strip button');
        for (const mode of ['motion', 'atlas']) {
          if (mode === 'atlas') await p.click('#atlas-mode');
          const clipped = await p.evaluate(() =>
            Array.from(
              document.querySelectorAll('button:enabled,input:not([hidden]),.row,footer,main'),
            )
              .filter(
                (e) =>
                  e.getBoundingClientRect().width > 0 &&
                  !e.closest('#regions,#film-strip,#list') &&
                  (e.scrollWidth > e.clientWidth + 2 ||
                    e.getBoundingClientRect().right > innerWidth + 1),
              )
              .map((e) => [e.id || e.className, e.scrollWidth, e.clientWidth]),
          );
          assert.deepEqual(
            clipped,
            [],
            lang + ' / ' + width + ' / ' + mode + ' ' + JSON.stringify(clipped),
          );
          if (width === 375 || width === 1180 || width === 1024 || width === 320)
            await p.locator('#app').screenshot({ path: join(dir, lang + width + mode + '.png') });
        }
      }
    assert.deepEqual(errors, []);
    console.log(
      'Passed animation, step/loop, rejection, mode state, downloads, 36 size/language/mode checks.',
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
