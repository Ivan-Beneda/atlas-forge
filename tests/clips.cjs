// Optional Edge checks for a locally served production build.
// AF_PROOF points to the output of AtlasForge.exe --verify.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');

const root = new URL(process.env.BASE_URL || 'http://127.0.0.1:4173/');
const out = resolve(process.env.QA_OUT || 'screens');
const proof = process.env.AF_PROOF && resolve(process.env.AF_PROOF);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(root.hostname), 'Use a local build');
const requests = new Set(),
  faults = [],
  issues = [];
const widths = [
  320, 355, 360, 375, 390, 412, 430, 480, 535, 600, 625, 700, 701, 750, 751, 768, 840, 910, 930,
  931, 1024, 1180, 1280, 1440, 1920,
];
const evidence = async (p, file) => {
  const shot = await p.locator('#app').screenshot({ animations: 'disabled' });
  const path = join(out, file + '.png');
  await fs.writeFile(path, shot, { flag: 'wx' });
  assert.ok((await fs.readFile(path)).equals(shot));
};
async function download(p, selector, filename, dest) {
  const result = p.waitForEvent('download');
  await p.click(selector);
  const event = await result;
  assert.equal(event.suggestedFilename(), filename);
  const bytes = await fs.readFile(await event.path());
  const path = join(out, dest);
  await fs.writeFile(path, bytes, { flag: 'wx' });
  assert.ok((await fs.readFile(path)).equals(bytes));
  return bytes;
}
async function configure(p) {
  p.setDefaultTimeout(7500);
  p.on('pageerror', (e) => faults.push(e.message));
  p.on('request', (request) => requests.add(request.url()));
  await p.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === root.origin || ['data:', 'blob:'].includes(target.protocol))
      return route.continue();
    faults.push('Unexpected request outside the local build');
    return route.abort();
  });
}
async function open(p, lang, mode = 'clips') {
  await p.goto(root + '?lang=' + lang + '&mode=' + mode);
  await p.waitForSelector('body[data-ready=true]');
  await p.evaluate(() => document.fonts.ready);
}
async function audit(p, label) {
  if (!process.env.AXE) return;
  await p.evaluate(require('axe-core').source);
  const results = await p.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return report.violations.map((v) => [v.id, v.nodes.slice(0, 6).map((n) => n.target)]);
  });
  if (results.length) issues.push([label, results]);
}
async function sizeCheck(p, width, lang) {
  const problem = await p.evaluate(() => {
    const errors = [];
    for (const element of document.querySelectorAll(
      'header,.cut-split,section,button,label,input:not([hidden]),.row,footer,main',
    )) {
      const r = element.getBoundingClientRect();
      if (!r.width || element.closest('#cut-strip,#cut-guide,#regions,#list')) continue;
      if (
        r.right > innerWidth + 1 ||
        r.left < -1 ||
        (element.scrollWidth > element.clientWidth + 2 && !element.matches('input'))
      )
        errors.push([
          element.id || element.className || element.tagName,
          element.scrollWidth,
          element.clientWidth,
        ]);
    }
    const a = document.querySelector('#cut-demo').getBoundingClientRect();
    const title = document.querySelector('h1');
    const text = document.createRange();
    text.selectNodeContents(title);
    if (a.top < text.getBoundingClientRect().bottom && text.getBoundingClientRect().right > a.left)
      errors.push(['title overlap']);
    if (document.documentElement.scrollWidth > innerWidth) errors.push(['document overflow']);
    return errors;
  });
  if (problem.length) issues.push([lang, width, problem]);
}
async function change(p, field, value) {
  await p.fill('#cut-' + field, String(value));
  await p.locator('#cut-' + field).press('Enter');
}
// Compare every uncompressed member without treating a different export time
// in the ZIP headers as a different project.
function members(zip) {
  const values = new Map();
  let i = 0;
  while (zip.readUInt32LE(i) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(i + 8), 0);
    const length = zip.readUInt32LE(i + 18);
    const nameLength = zip.readUInt16LE(i + 26);
    const headerLength = 30 + nameLength + zip.readUInt16LE(i + 28);
    const name = zip.toString('utf8', i + 30, i + 30 + nameLength);
    assert.ok(!values.has(name));
    i += headerLength;
    values.set(name, zip.subarray(i, i + length));
    i += length;
  }
  assert.equal(zip.readUInt32LE(i), 0x02014b50);
  assert.equal(values.size, 27);
  return values;
}
async function workflow(p) {
  await open(p, 'en');
  const current = () => p.innerText('#cut-current');
  const selected = () => p.innerText('#cut-mark');
  const count = () => p.locator('#cut-catalog button').count();
  const hold = () => p.inputValue('#cut-hold');
  assert.equal(await current(), 'weld');
  assert.equal(await selected(), '#016');
  assert.equal(await count(), 4);
  assert.equal(await hold(), '2');
  const original = await download(p, '#cut-export', 'atlas-clips.zip', 'rivet-web.zip');
  await p.click('#cut-unity');
  assert.equal(await p.locator('#cut-guide').isVisible(), true);
  const editor = await download(p, '#cut-script', 'AtlasForgeClips.cs', 'AtlasForgeClips.cs');
  const file = await fs.readFile(join(__dirname, '../Unity/Editor/AtlasForgeClips.cs'));
  assert.ok(file.equals(editor), 'Editor script did not round-trip');
  await p.keyboard.press('Escape');
  assert.equal(await p.isVisible('#cut-guide'), false);
  await p.click('#cut-longer');
  assert.equal(await hold(), '3');
  assert.equal(await p.innerText('#cut-ms'), '300 ms');
  assert.match(await p.innerText('#cut-time'), /^17 ticks/);
  await p.keyboard.press('Control+z');
  assert.equal(await hold(), '2');
  await p.keyboard.press('Control+y');
  assert.equal(await hold(), '3');
  await p.locator('#cut-strip button').nth(7).click();
  assert.equal(await hold(), '3');
  await p.keyboard.press('ArrowRight');
  assert.equal(await selected(), '#015');
  await p.keyboard.press('Home');
  assert.equal(await selected(), '#013');
  await p.keyboard.press('End');
  assert.equal(await selected(), '#014');
  await p.keyboard.press('o');
  await p.keyboard.press('b');
  assert.equal(await p.getAttribute('#cut-ghost', 'aria-pressed'), 'true');
  await p.click('#cut-add');
  assert.equal(await count(), 5);
  await change(p, 'name', 'repair');
  assert.equal(await current(), 'repair');
  await change(p, 'name', 'idle');
  assert.equal(await current(), 'repair');
  await change(p, 'name', '../path');
  assert.equal(await current(), 'repair');
  await change(p, 'fps', 15);
  await change(p, 'first', 15);
  await change(p, 'last', 16);
  await p.click('[data-mode=pingpong]');
  assert.equal(await p.getAttribute('[data-mode=loop]', 'aria-pressed'), 'true');
  await change(p, 'last', 17);
  await p.click('[data-mode=pingpong]');
  assert.equal(await p.locator('#cut-strip button').count(), 4);
  await change(p, 'hold', 5);
  await change(p, 'fps', 31);
  assert.equal(await p.inputValue('#cut-fps'), '15');
  assert.equal(await hold(), '5');
  await download(p, '#cut-export', 'atlas-clips.zip', 'repair-web.zip');
  await p.click('#cut-remove');
  assert.equal(await count(), 4);
  await p.click('#cut-undo');
  assert.equal(await current(), 'repair');
  await p.click('#cut-demo');
  await p.locator('#cut-catalog button').last().click();
  await p.click('#cut-play');
  await p.waitForFunction(
    () => document.querySelector('#cut-play').getAttribute('aria-label') === 'Play',
  );
  assert.equal(await selected(), '#024');
  assert.equal(await p.innerText('#cut-clock'), '11 / 11');
  await p.click('#cut-play');
  await p.waitForFunction(() => document.querySelector('#cut-mark').textContent !== '#024');
  await p.click('#cut-prev');
  assert.equal(await p.getAttribute('#cut-play', 'aria-label'), 'Play');
  await p.fill('#cut-columns', '7');
  await p.click('#cut-slice');
  assert.equal(await count(), 4);
  await p.fill('#cut-columns', '8');
  await p.fill('#cut-rows', '8');
  await p.click('#cut-slice');
  assert.equal(await p.locator('#cut-strip button').count(), 64);
  assert.equal(await count(), 1);
  assert.equal(await p.isDisabled('#cut-remove'), true);
  await p.click('#cut-undo');
  await p.click('#atlas-mode');
  await p.fill('#find-sprite', 'HEART');
  assert.equal(await p.locator('#list button:visible').count(), 1);
  await p.keyboard.press('Enter');
  assert.equal(await p.innerText('#name'), 'sun-heart');
  await p.click('#to-clips');
  assert.equal(await p.innerText('#cut-count'), '× 24');
  assert.equal(await p.inputValue('#cut-columns'), '');
  await download(p, '#cut-export', 'atlas-clips.zip', 'packed-web.zip');
  await p.click('#cut-undo');
  assert.equal(await count(), 4);
  await p.click('#motion-mode');
  await p.click('#next');
  await p.click('#clips-mode');
  assert.equal(await count(), 4);
  await p.click('#motion-mode');
  assert.equal(await p.inputValue('#scrub'), '1');
  await p.check('#ping');
  await p.locator('#film-strip button').nth(8).click();
  await p.click('#motion-to-clips');
  assert.equal(await current(), 'default');
  assert.equal(await selected(), '#007');
  assert.equal(await p.locator('#cut-strip button').count(), 14);
  assert.equal(await p.getAttribute('[data-mode=pingpong]', 'aria-pressed'), 'true');
  await p.click('#cut-undo');
  await p.setInputFiles('#cut-files', {
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('bad'),
  });
  await p.waitForFunction(() => !document.querySelector('#cut-export').disabled);
  assert.equal(await count(), 4);
  if (proof) {
    const from = (dir) =>
      ['atlas.png', 'atlas.json', 'motion.tres'].map((name) => join(proof, dir, name));
    await p.setInputFiles('#cut-files', from('legacy'));
    await p.waitForFunction(() => document.querySelector('#cut-current').textContent === 'default');
    assert.equal(await p.locator('#cut-strip button').count(), 8);
    await p.setInputFiles('#cut-files', from('rivet'));
    await p.waitForFunction(() => document.querySelector('#cut-current').textContent === 'idle');
    assert.equal(await count(), 4);
    await p.setInputFiles('#cut-files', [...from('rivet').slice(0, 2), from('legacy')[2]]);
    await p.waitForFunction(() => !document.querySelector('#cut-export').disabled);
    assert.equal(await count(), 4);
    const reopened = await download(p, '#cut-export', 'atlas-clips.zip', 'rivet-from-desktop.zip');
    assert.deepEqual(
      members(original),
      members(reopened),
      'Windows → web archive changed the sample',
    );
  }
  await p.click('#cut-demo');
  const box = await p.locator('#cut-map-image').boundingBox();
  await p.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.34);
  assert.equal(await current(), 'stride');
  await p.keyboard.down('Shift');
  await p.mouse.click(box.x + box.width * 0.88, box.y + box.height * 0.1);
  await p.keyboard.up('Shift');
  assert.equal(await p.inputValue('#cut-first'), '6');
  await p.click('#cut-demo');
  for (let i = 0; i < 4; i++) await p.click('#cut-add');
  assert.equal(await count(), 8);
  assert.equal(await p.isDisabled('#cut-add'), true);
  await change(p, 'name', 'abcdefghijklmnopqrstuvwx');
  await change(p, 'hold', 16);
  await sizeCheck(p, 1440, 'stress');
  assert.equal(await p.evaluate(() => localStorage.length + sessionStorage.length), 0);
}
(async () => {
  await fs.mkdir(out);
  const browser = await chromium.launch({ channel: process.env.CHANNEL || 'msedge' });
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 920 },
      reducedMotion: 'reduce',
    });
    await configure(p);
    await workflow(p);
    for (const lang of ['en', 'sk']) {
      await open(p, lang);
      for (const width of widths) {
        await p.setViewportSize({ width, height: width < 700 ? 844 : 920 });
        await p.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        await sizeCheck(p, width, lang);
        if ([320, 390, 768, 1024, 1440].includes(width))
          await evidence(p, 'clips-' + lang + '-' + width);
        if ([390, 1440].includes(width)) await audit(p, lang + '-' + width);
      }
    }
    await p.close();
    const mobile = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    await configure(mobile);
    for (const lang of ['en', 'sk']) {
      await open(mobile, lang);
      await mobile.tap('#cut-longer');
      assert.equal(await mobile.inputValue('#cut-hold'), '3');
      await mobile.tap('#cut-undo');
      await mobile.locator('#cut-catalog button').nth(3).tap();
      await mobile.locator('#cut-strip button').last().tap();
      assert.equal(await mobile.innerText('#cut-mark'), '#024');
      await mobile.tap('#cut-ghost');
      await mobile.tap('#cut-matte');
      await evidence(mobile, 'lift-' + lang);
      await mobile.tap('#cut-demo');
      await mobile.tap('#cut-help');
      await mobile.tap('#cut-close');
      await mobile.tap('#cut-next');
      assert.equal(await mobile.innerText('#cut-mark'), '#017');
      await mobile.tap('#cut-prev');
      await mobile.tap('#cut-ghost');
      await mobile.tap('#cut-matte');
      await mobile.tap('#cut-matte');
      await evidence(mobile, 'touch-' + lang);
    }
    await mobile.close();
    assert.deepEqual(faults, []);
    if (issues.length) throw Error(JSON.stringify(issues.slice(0, 12)));
    console.log(
      'Clip editing, playback, keyboard, touch and download checks passed.' +
        ' ' +
        widths.length * 2 +
        ' layout checks. ' +
        (proof ? 'Desktop exchange passed.' : 'No desktop fixtures.') +
        (process.env.AXE ? ' Four axe WCAG A/AA automation passes.' : ''),
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
