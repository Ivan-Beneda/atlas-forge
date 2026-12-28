import { rgba8, encodeRgba, paint, crop } from './rgba.ts';
import { $, t, download, toast, ready } from './ui.js';
import { pack, pngSize, validate, readSheet, COUNT, LIMIT } from './pack.ts';
import { godotZip } from './godot.ts';
import sample from './examples.json';
import { motionEditor } from './animation.js';
import { clipsEditor } from './clips.js';
import './style.css';
import './clips.css';

$('#app').innerHTML = `
<header class="row"><svg viewBox="0 0 32 32" width="31" aria-hidden="true"><path fill="currentColor" d="M1 1h18v18H1zm21 0h9v12h-9zm0 15h9v15h-9zm-21 6h8v9H1zm11 0h7v9h-7z"/></svg>
<h1>Atlas Forge</h1><div class="mode" role="group" aria-label="${t('Pracovný režim', 'Workspace')}"><button id="atlas-mode">Atlas</button><button id="motion-mode">${t('Animácia', 'Animation')}</button><button id="clips-mode">${t('Klipy', 'Clips')}</button></div>
<button class="push" id="sample">${t('Ukážková sada', 'Sample set')}</button>
<button id="open">${t('Otvoriť atlas', 'Open atlas')}</button>
<div class="clip-actions push" hidden>
<button id="cut-demo">Rivet</button>
<button id="cut-open">${t('Otvoriť súbory', 'Open files')}</button>
<button id="cut-help" aria-label="${t('Pomoc a postup', 'Help and workflow')}">?</button>
<input type="file" id="cut-files" accept=".png,.json,.tres" multiple hidden>
</div><p class="film-drop">${t('Presuň sem jeden pás alebo mriežku PNG. Obrázok ostáva v zariadení.', 'Drop one PNG strip or grid here. Images stay on this device.')}</p>
<input type="file" id="pair" multiple accept=".png,.json" hidden></header>
<div id="atlas"><div id="workspace">
<aside><h2>${t('Zdroje', 'Sources')} <span id="count"></span></h2>
<label class="filter-box"><input type="search" id="find-sprite" maxlength="96" placeholder="${t('Hľadať výrez', 'Find a sprite')}" aria-label="${t('Hľadať výrez', 'Find a sprite')}"></label>
<div id="list"></div>
<div class="row"><button id="add">+ PNG</button><button id="clear" class="push">${t('Vyprázdniť', 'Clear')}</button></div>
<input type="file" id="png" multiple accept="image/png" hidden></aside>
<div class="editor"><div class="bar row"><b>atlas.png</b><span id="size" class="mono"></span>
<label class="push"><input type="checkbox" id="bounds" checked> ${t('Rámy', 'Frames')}</label></div>
<div id="surface"><div id="board"><canvas id="sheet" width="128" height="64" aria-label="${t('Textúra', 'Texture sheet')}"></canvas><div id="regions"></div></div>
<p id="empty" hidden>${t('Presuň sem PNG alebo otvor ukážkovú sadu.', 'Drop PNG files or open the sample set.')}</p></div>
<div class="bar bottom row"><span id="usage"></span><button id="to-clips">${t('Animovať', 'Animate')} →</button>
<button id="less" class="push" aria-label="${t('Zmenšiť', 'Zoom out')}">−</button>
<button id="fit">${t('Prispôsobiť', 'Fit')}</button><button id="more" aria-label="${t('Zväčšiť', 'Zoom in')}">+</button></div>
</div>
<section class="properties">
<h2>${t('Rozloženie', 'Packing')}</h2>
<label class="pad">${t('Okraj', 'Padding')} <b id="px"></b><input type="range" id="gap" min="0" max="8" value="1"></label>
<label><input type="checkbox" id="power" checked> ${t('Mocniny dvojky', 'Power of two')}</label>
<label><input type="checkbox" id="extend"> ${t('Predĺžiť okraj', 'Extrude edges')}</label>
<hr>
<div class="inspect"><div class="tile"><canvas id="preview"></canvas></div><b id="name"></b><span id="meta" class="mono"></span></div>
<div class="row action"><button id="one">${t('Uložiť výrez', 'Save sprite')}</button><button id="remove" title="${t('Vyradiť obrázok', 'Remove sprite')}" aria-label="${t('Vyradiť obrázok', 'Remove sprite')}">×</button></div>
</section>
</div>
<footer class="row"><p>${t('Obrázky ostávajú v tomto zariadení. Na otvorenie atlasu vyber naraz jeho PNG aj JSON.', 'Images stay on your device. To reopen an atlas, select its PNG and JSON files together.')}</p>
<div class="exports"><button id="json">${t('Súradnice', 'Frames')} .json ↓</button><button id="export" class="primary">${t('Textúra', 'Sheet')} .png ↓</button>
<button id="godot" title="${t('Vytvoriť výrezy pre Godot 4', 'Build AtlasTexture resources for Godot 4')}">Godot 4 · ZIP ↓</button></div></footer></div><div id="animation" hidden></div><div id="clips" hidden></div>
`;
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
function previewBytes(c) {
  return new Uint8Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer);
}
function display(c, data) {
  const values = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  c.getContext('2d').putImageData(new ImageData(values, c.width, c.height), 0, 0);
}
async function encode(c, data) {
  if (typeof CompressionStream !== 'undefined') return encodeRgba(c.width, c.height, data);
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('png');
  return new Uint8Array(await blob.arrayBuffer());
}
async function saveImage(c, data, name) {
  try {
    download(name, await encode(c, data), 'image/png');
  } catch {
    toast(t('Obrázok sa nepodarilo uložiť.', 'Unable to save the image.'));
  }
}
function examples(art = sample) {
  return art.sprites.map(({ name, rows }) => {
    const c = canvas(rows[0].length, rows.length),
      g = c.getContext('2d');
    rows.forEach((row, y) =>
      [...row].forEach((value, x) => {
        if (value !== '.') {
          g.fillStyle = '#' + art.palette[value];
          g.fillRect(x, y, 1, 1);
        }
      }),
    );
    return { name, w: c.width, h: c.height, c, data: previewBytes(c) };
  });
}
let images = [],
  sheet = null,
  atlasPixels = null,
  selected = '',
  zoom = 0,
  reading = false,
  exporting = false;
const preview = $('#preview'),
  out = $('#sheet'),
  board = $('#board'),
  area = $('#surface');
function fit() {
  if (!sheet) return;
  const factor =
    zoom || Math.min((area.clientWidth - 34) / sheet.w, (area.clientHeight - 34) / sheet.h);
  const n = Math.max(Math.min(factor, 48), 0.01);
  board.style.width = Math.max(1, Math.floor(sheet.w * n)) + 'px';
  board.style.height = Math.max(1, Math.floor(sheet.h * n)) + 'px';
}
function filterSprites() {
  const clean = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const search = clean($('#find-sprite').value.trim());
  let matches = 0;
  for (const item of $('#list').children) {
    item.hidden = !clean(item.dataset.frame).includes(search);
    if (!item.hidden) matches++;
  }
  $('#count').textContent = search ? matches + ' / ' + images.length : images.length;
}
$('#find-sprite').oninput = filterSprites;
$('#find-sprite').onkeydown = (e) => {
  if (e.key === 'Enter') $('#list button:not([hidden])')?.click();
};
function select(name, into = false) {
  const pic = images.find((i) => i.name === name);
  selected = pic ? name : '';
  for (const el of document.querySelectorAll('[data-frame]'))
    el.setAttribute('aria-pressed', String(el.dataset.frame === selected));
  if (
    into &&
    $('#find-sprite').value &&
    Array.from($('#list').children).some((el) => el.hidden && el.dataset.frame === selected)
  ) {
    $('#find-sprite').value = '';
    filterSprites();
  }
  if (into)
    Array.from($('#list').children)
      .find((el) => el.dataset.frame === selected)
      ?.scrollIntoView({ block: 'nearest' });
  $('#one').disabled = $('#remove').disabled = !pic;
  $('#name').textContent = selected || '—';
  const f = sheet?.frames.find((frame) => frame.name === selected);
  $('#meta').textContent = f ? f.w + ' × ' + f.h + ' px   @ ' + f.x + ', ' + f.y : '';
  preview.width = pic?.w || 1;
  preview.height = pic?.h || 1;
  if (pic) preview.getContext('2d').drawImage(pic.c, 0, 0);
}
function bounds() {
  $('#regions').classList.toggle('show', $('#bounds').checked);
}
function render(next, exact) {
  const gap = +$('#gap').value,
    bleed = $('#extend').checked;
  const target = next.length ? exact || pack(next, gap, bleed, $('#power').checked) : null;
  images = next;
  sheet = target;
  $('#count').textContent = images.length;
  $('#px').textContent = gap + ' px';
  $('#extend').disabled = !gap;
  $('#json').disabled = $('#export').disabled = !sheet;
  $('#to-clips').disabled = $('#clear').disabled = !sheet;
  $('#find-sprite').disabled = !sheet;
  if (!sheet || exact) $('#find-sprite').value = '';
  $('#godot').disabled = exporting || !sheet;
  $('#empty').hidden = !!sheet;
  board.hidden = !sheet;
  $('#size').textContent = sheet ? sheet.w + ' × ' + sheet.h : '—';
  $('#usage').textContent = sheet
    ? ((100 * next.reduce((n, i) => n + i.w * i.h, 0)) / (sheet.w * sheet.h)).toFixed(1) +
      '% ' +
      t('využitie', 'coverage')
    : '';
  $('#list').replaceChildren();
  $('#regions').replaceChildren();
  if (!sheet) {
    atlasPixels = null;
    select('');
    return;
  }
  out.width = sheet.w;
  out.height = sheet.h;
  atlasPixels = new Uint8Array(sheet.w * sheet.h * 4);
  for (const s of next) {
    const btn = document.createElement('button'),
      small = canvas(s.w, s.h);
    small.getContext('2d').drawImage(s.c, 0, 0);
    const label = document.createElement('span');
    label.textContent = s.name;
    btn.title = s.name;
    btn.append(small, label);
    btn.dataset.frame = s.name;
    btn.onclick = () => select(s.name);
    $('#list').append(btn);
  }
  for (const f of sheet.frames) {
    const s = images.find((v) => v.name === f.name);
    paint(atlasPixels, sheet.w, f, s.data, sheet.extrude ? sheet.gap : 0);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.frame = f.name;
    btn.title = f.name;
    btn.setAttribute('aria-label', f.name);
    Object.assign(btn.style, {
      left: (f.x / sheet.w) * 100 + '%',
      top: (f.y / sheet.h) * 100 + '%',
      width: (f.w / sheet.w) * 100 + '%',
      height: (f.h / sheet.h) * 100 + '%',
    });
    btn.onclick = () => select(f.name, true);
    $('#regions').append(btn);
  }
  filterSprites();
  display(out, atlasPixels);
  bounds();
  fit();
  select(images.some((x) => x.name === selected) ? selected : images[0].name);
}
const errors = {
  count: t('Vyber 1 až 128 obrázkov.', 'Choose 1 to 128 sprites.'),
  fit: t('Pri tomto okraji sa obrázky nezmestia.', 'Sprites will not fit at this padding.'),
  name: t('Skontroluj dĺžku a jedinečnosť názvov.', 'Check for duplicate or invalid names.'),
  pair: t('Vyber spolu atlas.png a atlas.json.', 'Select the atlas PNG and JSON together.'),
  png: t('Použi platné PNG, najviac 18 MB každé.', 'Choose valid PNGs up to 18 MB each.'),
  area: t('Obrázky prekročili plochu 2048 × 2048.', 'Input exceeds 2048 × 2048 pixels.'),
  dimensions: t('Najväčšia strana je 2048 pixelov.', 'Maximum dimension is 2048 pixels.'),
};
function fail(err) {
  toast(errors[err.message] || t('Súbory sa nepodarilo spracovať.', 'Unable to open these files.'));
}
function settings() {
  try {
    zoom = 0;
    render(images);
  } catch (e) {
    if (sheet) {
      $('#gap').value = sheet.gap;
      $('#px').textContent = sheet.gap + ' px';
      $('#extend').checked = sheet.extrude;
      $('#power').checked = power;
    }
    fail(e);
  }
  power = $('#power').checked;
}
let power = true;
for (const id of ['#gap', '#extend', '#power']) $(id).onchange = settings;
$('#gap').oninput = (e) => ($('#px').textContent = e.target.value + ' px');
$('#bounds').onchange = bounds;
$('#fit').onclick = () => {
  zoom = 0;
  fit();
};
for (const [id, k] of [
  ['#more', 1.45],
  ['#less', 0.69],
])
  $(id).onclick = () => {
    if (sheet) {
      zoom = Math.max(0.015, Math.min(48, (zoom || board.offsetWidth / sheet.w) * k));
      fit();
    }
  };
$('#godot').onclick = async () => {
  if (!sheet || exporting) return;
  const snapshot = sheet;
  const button = $('#godot');
  exporting = button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    // Capture pixels alongside the current layout before the next editor action.
    const zip = await godotZip(snapshot, await encode(out, atlasPixels));
    download('atlas-godot.zip', zip, 'application/zip');
    toast(
      t(
        'Rozbaľ ZIP do nového priečinka v projekte Godot 4.',
        'Extract the ZIP into a new folder in your Godot 4 project.',
      ),
    );
  } catch {
    toast(
      t(
        'ZIP sa nepodarilo vytvoriť. Skontroluj názvy obrázkov a bezpečné pripojenie.',
        'Cannot create ZIP. Check sprite names and use HTTPS or localhost.',
      ),
    );
  } finally {
    exporting = false;
    button.disabled = !sheet;
    button.removeAttribute('aria-busy');
  }
};
$('#export').onclick = () => saveImage(out, atlasPixels, 'atlas.png');
$('#json').onclick = () =>
  download('atlas.json', JSON.stringify(sheet, null, 2), 'application/json');
$('#one').onclick = () => {
  const sprite = images.find((item) => item.name === selected);
  if (sprite)
    saveImage(sprite.c, sprite.data, selected.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + '.png');
};
$('#remove').onclick = () => {
  try {
    render(images.filter((i) => i.name !== selected));
  } catch (e) {
    fail(e);
  }
};
$('#clear').onclick = () => render([]);
$('#sample').onclick = () => {
  $('#find-sprite').value = '';
  selected = '';
  zoom = 0;
  render(examples());
};
async function pixels(file) {
  if (file.size > 18 * 1024 * 1024) throw Error('png');
  const { w, h } = pngSize(new Uint8Array(await file.slice(0, 24).arrayBuffer()));
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width !== w || bitmap.height !== h) throw Error('png');
    const c = canvas(w, h);
    const data = await rgba8(new Uint8Array(await file.arrayBuffer()));
    if (data) display(c, data);
    else c.getContext('2d').drawImage(bitmap, 0, 0);
    return { name: file.name.replace(/\.png$/i, ''), w, h, c, data: data || previewBytes(c) };
  } finally {
    bitmap.close();
  }
}
async function open(files, pair = false) {
  if (!files.length || reading) return;
  reading = true;
  try {
    const json = files.find((f) => /\.json$/i.test(f.name));
    if (json || pair) {
      if (!json || files.length !== 2 || json.size > 131072) throw Error('pair');
      const source = await pixels(files.find((f) => f !== json)),
        meta = readSheet(JSON.parse(await json.text()), source.w, source.h);
      const restored = meta.frames.map((f) => {
        const c = canvas(f.w, f.h);
        const data = crop(source.data, source.w, f);
        display(c, data);
        return { name: f.name, w: f.w, h: f.h, c, data };
      });
      $('#gap').value = meta.gap;
      $('#extend').checked = meta.extrude;
      power = $('#power').checked = [meta.w, meta.h].every((n) => !(n & (n - 1)));
      zoom = 0;
      selected = '';
      render(restored, meta);
    } else {
      if (files.length + images.length > COUNT) throw Error('count');
      const list = [...images];
      for (const file of files) {
        list.push(await pixels(file));
        validate(list);
      }
      zoom = 0;
      render(list);
      select(list.at(-1).name, true);
    }
  } catch (err) {
    fail(err);
  } finally {
    reading = false;
  }
}
for (const [id, input] of [
  ['#add', '#png'],
  ['#open', '#pair'],
]) {
  $(id).onclick = () => $(input).click();
  $(input).onchange = (e) => {
    open([...e.target.files], input === '#pair');
    e.target.value = '';
  };
}
const motion = motionEditor({
  examples,
  pixels,
  encode,
  fit,
  fail,
  toClips(...args) {
    cuts.take(...args);
    workspace('clips');
  },
});
const cuts = clipsEditor({ examples, pixels, encode });
function workspace(mode) {
  const bank = mode === 'clips';
  motion.select(mode === 'animation');
  if (bank) {
    $('#atlas').hidden = $('#sample').hidden = $('#open').hidden = true;
    $('#atlas-mode').setAttribute('aria-pressed', 'false');
  }
  cuts.show(bank);
}
for (const mode of ['atlas', 'motion', 'clips'])
  $('#' + mode + '-mode').onclick = () => workspace(mode === 'motion' ? 'animation' : mode);
$('#to-clips').onclick = () => {
  if (!sheet) return;
  const c = canvas(sheet.w, sheet.h),
    data = atlasPixels.slice();
  display(c, data);
  cuts.take({ name: 'atlas', w: sheet.w, h: sheet.h, c, data }, sheet);
  workspace('clips');
};
if (new URLSearchParams(location.search).get('mode') === 'clips') workspace('clips');
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (cuts.active || motion.active) $('#app').classList.add('drag-motion');
  else area.classList.add('over');
});
window.addEventListener('dragleave', () => {
  area.classList.remove('over');
  $('#app').classList.remove('drag-motion');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  area.classList.remove('over');
  $('#app').classList.remove('drag-motion');
  if (cuts.active) cuts.load([...e.dataTransfer.files]);
  else if (motion.active) motion.load([...e.dataTransfer.files]);
  else open([...e.dataTransfer.files]);
});
new ResizeObserver(fit).observe(area);
render(examples());
ready();
