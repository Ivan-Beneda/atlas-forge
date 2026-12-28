import { $, t, toast, download } from './ui.js';
import { readSheet } from './pack.ts';
import { gridSheet } from './motion.ts';
import { godotZip, resourceName } from './godot.ts';
import {
  CUT_LIMIT,
  RESOURCE_LIMIT,
  cutsOK,
  track,
  locate,
  span,
  freshCut,
  demoCuts,
  readLibrary,
} from './cuts.ts';
import { markup, glyph } from './clip-tools.js';
import keeper from './keeper.json';
import editorSource from '../Unity/Editor/AtlasForgeClips.cs';

const issues = {
  files: t(
    'Vyber PNG samostatne alebo spolu s JSON a prípadne motion.tres.',
    'Choose a PNG alone, or with JSON and optionally motion.tres.',
  ),
  metadata: t('Atlas a obrázok sa nezhodujú.', 'The atlas does not match the image.'),
  motion: t(
    'Vyber pôvodný motion.tres z toho istého ZIP.',
    'Use the original motion.tres from this ZIP.',
  ),
  png: t('Vyber platné PNG do 18 MB.', 'Choose a valid PNG up to 18 MB.'),
  dimensions: t('Najväčšia strana je 2048 px.', 'Maximum dimension is 2048 px.'),
  cells: t('Vyber 2 až 128 políčok.', 'Use a grid with 2 to 128 cells.'),
  division: t(
    'Rozmery mriežky musia deliť šírku a výšku obrázka bez zvyšku.',
    'Columns and rows must divide the width and height evenly.',
  ),
  clips: t('Povolený je 1 až 8 klipov.', 'Use one to eight clips.'),
  range: t('Vyber rozsah od prvej po poslednú snímku.', 'Choose a valid first and last frame.'),
  clipname: t(
    'Začni písmenom a–z. Použi najviac 24 znakov a–z, 0–9, _ alebo -.',
    'Start with a–z and use up to 24 characters from a–z, 0–9, _ or -.',
  ),
  duplicate: t('Taký názov už existuje.', 'A clip already uses this name.'),
  hold: t('Trvanie snímky musí byť 1 až 16 taktov.', 'Hold each frame for 1 to 16 ticks.'),
  turn: t('Na pohyb tam a späť vyber aspoň tri snímky.', 'Ping-pong needs at least three frames.'),
  fps: t('Zvoľ 1 až 30 FPS.', 'Choose 1 to 30 FPS.'),
};
const fmt = (n) => String(n).padStart(2, '0');
const fail = (err) =>
  toast(issues[err.message] || t('Súbory sa nepodarilo spracovať.', 'Could not open these files.'));
const el = (id) => $('#cut-' + id);
const pressed = (node, on) => node.setAttribute('aria-pressed', String(on));
const snap = (canvas) => {
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  return g;
};
function iconFrame(c, f) {
  const thumb = document.createElement('canvas');
  const scale = 96 / Math.max(f.w, f.h);
  thumb.width = Math.max(1, Math.round(f.w * scale));
  thumb.height = Math.max(1, Math.round(f.h * scale));
  snap(thumb).drawImage(c, f.x, f.y, f.w, f.h, 0, 0, thumb.width, thumb.height);
  thumb.setAttribute('aria-hidden', 'true');
  return thumb;
}
function regular(sheet) {
  const f = sheet.frames[0],
    columns = sheet.w / f.w,
    rows = sheet.h / f.h;
  if (
    Number.isInteger(columns) &&
    Number.isInteger(rows) &&
    columns * rows === sheet.frames.length &&
    sheet.frames.every(
      (cell, i) =>
        cell.w === f.w &&
        cell.h === f.h &&
        cell.x === (i % columns) * f.w &&
        cell.y === Math.floor(i / columns) * f.h,
    )
  )
    return { columns, rows };
  return null;
}
function initialGrid(w, h) {
  if (w > h && !(w % h) && w / h <= 128) return gridSheet(w, h, w / h, 1);
  if (h > w && !(h % w) && h / w <= 128) return gridSheet(w, h, 1, h / w);
  return {
    format: 'atlas-forge/1',
    w,
    h,
    gap: 0,
    extrude: false,
    frames: [{ name: 'frame-001', x: 0, y: 0, w, h }],
  };
}

export function clipsEditor({ examples, pixels, encode }) {
  const root = $('#clips');
  root.innerHTML = markup();
  const catalog = el('catalog'),
    strip = el('strip'),
    scrub = el('scrub'),
    guide = el('guide');
  const view = $('.cut-view'),
    canvas = el('preview'),
    map = el('map-image');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const undo = [],
    redo = [];
  let state,
    line,
    index = 0,
    tick = 0,
    frameRequest = 0,
    epoch = 0;
  let playing = false,
    skin = false,
    matte = 0,
    loading = false,
    exporting = false;
  const cut = () => state.cuts[state.active];
  const frame = () => line.beats[index].frame;
  const rect = (n) => state.sheet.frames[n - 1];
  function history() {
    el('undo').disabled = !undo.length;
    el('redo').disabled = !redo.length;
    el('open').disabled = loading;
    el('export').disabled = loading || exporting;
  }
  function stop() {
    cancelAnimationFrame(frameRequest);
    if (!playing) return;
    playing = false;
    playIcon();
  }
  function restore(value, focus = 0) {
    stop();
    state = value;
    line = track(cut());
    index = Math.max(0, Math.min(line.beats.length - 1, focus));
    tick = line.beats[index].start;
    history();
    if (!root.hidden) layout();
  }
  function commit(value, focus) {
    cutsOK(value.sheet.frames.length, value.cuts);
    if (state) undo.push({ state, index });
    redo.length = 0;
    // Keep at most two source images. A timing edit retains only small value
    // objects, so the history never clones a sheet for each modified tick.
    const sources = new Set([value.source]);
    for (let i = undo.length - 1; i >= 0; i--) {
      sources.add(undo[i].state.source);
      if (sources.size > 2 || undo.length - i > 40) {
        undo.splice(0, i + 1);
        break;
      }
    }
    restore(value, focus);
  }
  function go(from, to) {
    if (!from.length) return;
    to.push({ state, index });
    const target = from.pop();
    restore(target.state, target.index);
  }
  function take(source, sheet, cuts = [freshCut([], 1, sheet.frames.length)], active = 0, pos = 0) {
    commit({ source, sheet, cuts, active }, pos);
  }
  function demo() {
    const [image] = examples(keeper);
    take(image, gridSheet(image.w, image.h, 6, 4), demoCuts(), 2, 3);
  }
  async function load(files) {
    if (!files.length || loading) return;
    const previous = state;
    loading = true;
    history();
    stop();
    try {
      const png = files.find((f) => /\.png$/i.test(f.name));
      const json = files.find((f) => /\.json$/i.test(f.name));
      const motion = files.find((f) => /^motion\.tres$/i.test(f.name));
      if (
        !png ||
        (motion && !json) ||
        files.length !== 1 + !!json + !!motion ||
        json?.size > 131072 ||
        motion?.size > RESOURCE_LIMIT
      )
        throw Error('files');
      const source = await pixels(png);
      if (!json) {
        if (previous !== state) return;
        take(source, initialGrid(source.w, source.h));
        toast(
          t('Skontroluj počet stĺpcov a riadkov pri zdroji.', 'Check columns and rows in Source.'),
        );
      } else {
        const sheet = readSheet(JSON.parse(await json.text()), source.w, source.h);
        const cuts = motion
          ? readLibrary(
              await Promise.all(sheet.frames.map((f) => resourceName(f.name))),
              await motion.text(),
            )
          : undefined;
        if (previous !== state) return;
        take(source, sheet, cuts);
      }
    } catch (e) {
      fail(e);
    } finally {
      loading = false;
      history();
    }
  }

  function paintMap() {
    const { source, sheet } = state;
    const factor = Math.min(800 / Math.max(sheet.w, sheet.h), 8);
    const w = Math.max(1, Math.round(sheet.w * factor));
    const h = Math.max(1, Math.round(sheet.h * factor));
    if (map.width !== w || map.height !== h) {
      map.width = w;
      map.height = h;
    }
    const g = snap(map);
    g.clearRect(0, 0, w, h);
    g.drawImage(source.c, 0, 0, w, h);
    const dx = w / sheet.w,
      dy = h / sheet.h;
    const selected = cut();
    const box = (cell, kind) => {
      const x = Math.round(cell.x * dx),
        y = Math.round(cell.y * dy);
      const width = Math.round(cell.w * dx),
        height = Math.round(cell.h * dy);
      if (kind === 0) {
        g.fillStyle = '#0a121b66';
        g.fillRect(x, y, width, height);
      }
      g.strokeStyle = ['#64758759', '#70ecea87', '#fff1be'][kind];
      g.lineWidth = kind === 2 ? 6 : kind === 1 ? 3 : 1;
      const p = 0.5 * g.lineWidth;
      g.strokeRect(x + p, y + p, Math.max(1, width - p * 2), Math.max(1, height - p * 2));
    };
    sheet.frames.forEach((f, i) =>
      box(f, i + 1 >= selected.first && i + 1 <= selected.last ? 1 : 0),
    );
    box(rect(frame()), 2);
  }
  function projection() {
    if (!line || root.hidden) return;
    const w = view.clientWidth,
      h = view.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(2, devicePixelRatio || 1);
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const g = snap(canvas);
    const frames = state.sheet.frames;
    const maxW = Math.max(...frames.map((f) => f.w)),
      maxH = Math.max(...frames.map((f) => f.h));
    const fit = Math.min((w - 60) / maxW, (h - 54) / maxH);
    const zoom = Math.max(0.001, fit >= 1 ? Math.floor(fit) : fit);
    const centerX = Math.floor(width / 2),
      centerY = Math.floor(height / 2);
    const current = rect(frame());
    const draw = (f, opacity) => {
      const fw = Math.max(1, Math.round(f.w * zoom * scale)),
        fh = Math.max(1, Math.round(f.h * zoom * scale));
      const x = centerX - Math.floor(fw / 2),
        y = centerY - Math.floor(fh / 2);
      g.globalAlpha = opacity;
      g.drawImage(state.source.c, f.x, f.y, f.w, f.h, x, y, fw, fh);
      g.globalAlpha = 1;
      if (opacity === 1) {
        g.strokeStyle = matte === 2 ? '#455f6b' : '#9db1c7';
        g.lineWidth = scale;
        const pad = 5 * scale;
        for (const [u, a] of [
          [x - pad, 1],
          [x + fw + pad, -1],
        ])
          for (const [v, b] of [
            [y - pad, 1],
            [y + fh + pad, -1],
          ]) {
            g.beginPath();
            g.moveTo(u + pad * 2 * a, v);
            g.lineTo(u, v);
            g.lineTo(u, v + pad * 2 * b);
            g.stroke();
          }
      }
    };
    g.clearRect(0, 0, width, height);
    if (skin && line.beats.length > 1) {
      const neighbors = new Set();
      for (const offset of [-1, 1]) {
        const n = index + offset;
        if (cut().mode === 'once' && (n < 0 || n >= line.beats.length)) continue;
        neighbors.add(line.beats[(n + line.beats.length) % line.beats.length].frame);
      }
      for (const n of neighbors) draw(rect(n), 0.35);
    }
    draw(current, 1);
    el('zoom').textContent = Math.round(100 * zoom) + '%';
    el('mark').textContent = '#' + String(frame()).padStart(3, '0');
    el('pixel').textContent = current.w + ' × ' + current.h + ' px';
    el('origin').textContent = 'X ' + current.x + '   Y ' + current.y;
  }
  function refreshBeat(scroll = true) {
    const beat = line.beats[index];
    el('hold').value = beat.hold;
    el('shorter').disabled = beat.hold <= 1;
    el('longer').disabled = beat.hold >= 16;
    el('ms').textContent = Math.round((1000 * beat.hold) / cut().fps) + ' ms';
    el('cell').textContent = rect(beat.frame).name;
    el('cell').title = el('cell').textContent;
    for (let i = 0; i < strip.children.length; i++) {
      const button = strip.children[i];
      pressed(button, i === index);
      button.tabIndex = i === index ? 0 : -1;
    }
    const focus = strip.children[index];
    if (scroll && focus) {
      const left = focus.offsetLeft,
        right = left + focus.offsetWidth;
      if (left < strip.scrollLeft || right > strip.scrollLeft + strip.clientWidth)
        strip.scrollLeft = Math.max(0, left - (strip.clientWidth - focus.offsetWidth) / 2);
    }
    paintMap();
    projection();
  }
  function clock() {
    scrub.value = tick;
    const progress = tick / Math.max(1, line.ticks - 1);
    scrub.style.setProperty('--done', Math.round(progress * 10000) / 100 + '%');
    const info = fmt(tick + 1) + ' / ' + fmt(line.ticks);
    scrub.setAttribute('aria-valuetext', info);
    el('clock').textContent = info;
  }
  function step(pos, keepFocus = false) {
    stop();
    index = (pos + line.beats.length) % line.beats.length;
    tick = line.beats[index].start;
    clock();
    refreshBeat();
    if (keepFocus) strip.children[index].focus({ preventScroll: true });
  }
  function playIcon() {
    const node = el('play');
    node.innerHTML = glyph(playing ? 'pause' : 'play');
    node.title = playing ? t('Pozastaviť', 'Pause') : t('Prehrať', 'Play');
    node.setAttribute('aria-label', node.title);
    root.classList.toggle('running', playing);
  }
  function run(now) {
    if (!playing || root.hidden || document.hidden) {
      stop();
      return;
    }
    const next = locate(cut(), line, ((now - epoch) * cut().fps) / 1000);
    if (next.index !== index) {
      index = next.index;
      refreshBeat();
    }
    if (next.tick !== tick) {
      tick = next.tick;
      clock();
    }
    if (next.done) stop();
    else frameRequest = requestAnimationFrame(run);
  }
  function toggle() {
    if (playing) return stop();
    if (cut().mode === 'once' && tick === line.ticks - 1) step(0);
    playing = true;
    playIcon();
    epoch = performance.now() - (tick * 1000) / cut().fps;
    frameRequest = requestAnimationFrame(run);
  }

  function fields() {
    const { sheet } = state;
    const grid = regular(sheet);
    el('columns').value = grid?.columns ?? '';
    el('rows').value = grid?.rows ?? '';
    el('hint').textContent = grid
      ? t('Nožnicami rozdelíš zdroj nanovo.', 'Use the scissors to reslice the source.')
      : t('Poradie výrezov podľa JSON.', 'Frames follow the JSON order.');
    el('name').value = cut().name;
    el('fps').value = cut().fps;
    for (const id of ['first', 'last']) {
      el(id).value = cut()[id];
      el(id).max = sheet.frames.length;
    }
    for (const node of root.querySelectorAll('[data-mode]'))
      pressed(node, cut().mode === node.dataset.mode);
    el('hold').value = line.beats[index].hold;
  }
  function layout() {
    const { sheet, source, cuts, active } = state;
    el('filename').textContent = source.name + '.png';
    el('filename').title = source.name + '.png';
    el('size').textContent = sheet.w + ' × ' + sheet.h;
    el('count').textContent = '× ' + sheet.frames.length;
    el('total').textContent = cuts.length + ' / ' + CUT_LIMIT;
    el('add').disabled = cuts.length >= CUT_LIMIT;
    el('remove').disabled = cuts.length <= 1;
    el('current').textContent = cut().name;
    el('current').title = cut().name;
    el('current-range').textContent = fmt(cut().first) + ' – ' + fmt(cut().last);
    el('duration').textContent = (line.ticks / cut().fps).toFixed(2) + ' s';
    el('time').textContent = line.ticks + t(' taktov · ', ' ticks · ') + cut().fps + ' FPS';
    fields();
    const previous = catalog.scrollTop;
    catalog.replaceChildren();
    cuts.forEach((value, i) => {
      const row = document.createElement('button');
      row.title = value.name;
      row.innerHTML = `<b></b><small>${fmt(value.first)} – ${fmt(value.last)} · ${value.fps} FPS</small>${glyph(value.mode)}`;
      row.querySelector('b').textContent = value.name;
      row.prepend(iconFrame(source.c, rect(Math.floor((value.first + value.last) / 2))));
      pressed(row, i === active);
      row.onclick = () => {
        restore({ ...state, active: i });
        catalog.children[i].focus({ preventScroll: true });
      };
      catalog.append(row);
    });
    catalog.scrollTop = previous;
    const focus = catalog.children[active];
    if (
      focus.offsetTop < catalog.scrollTop ||
      focus.offsetTop + focus.offsetHeight > catalog.scrollTop + catalog.clientHeight
    )
      catalog.scrollTop = focus.offsetTop;
    strip.replaceChildren();
    line.beats.forEach(({ frame: n, hold }, i) => {
      const item = document.createElement('button');
      item.setAttribute('aria-description', `${rect(n).name} · ${i + 1} / ${line.beats.length}`);
      item.title = rect(n).name + ' · ' + Math.round((1000 * hold) / cut().fps) + ' ms';
      item.style.setProperty('--weight', hold);
      item.innerHTML = `<span>${fmt(n)}</span><small>${hold}×</small><i aria-hidden="true"></i>`;
      item.append(iconFrame(source.c, rect(n)));
      item.onclick = () => step(i);
      strip.append(item);
    });
    scrub.max = line.ticks - 1;
    scrub.disabled = line.ticks === 1;
    playIcon();
    clock();
    refreshBeat();
  }
  function edit(value, pos = index) {
    const cuts = state.cuts.slice();
    cuts[state.active] = value;
    commit({ ...state, cuts }, pos);
  }
  function attempt(work) {
    stop();
    try {
      work();
    } catch (error) {
      fields();
      fail(error);
    }
  }
  function range(first, last) {
    const value = span(cut(), first, last);
    edit(value, Math.max(0, Math.min(last, frame()) - first));
  }
  function pick(n, extend = false) {
    const current = cut();
    if (extend) {
      const target =
        Math.abs(n - current.first) < Math.abs(n - current.last)
          ? span(current, n, current.last)
          : span(current, current.first, n);
      edit(target, n - target.first);
      return;
    }
    if (n >= current.first && n <= current.last) step(n - current.first);
    else {
      const i = state.cuts.findIndex((c) => n >= c.first && n <= c.last);
      if (i !== -1) restore({ ...state, active: i }, n - state.cuts[i].first);
      else
        toast(
          t(
            'So Shiftom rozšíriš rozsah na vybranú snímku.',
            'Shift + click to include this frame in the range.',
          ),
        );
    }
  }
  el('map').onclick = (e) =>
    attempt(() => {
      if (!e.detail) {
        step(index + 1);
        return;
      }
      const box = map.getBoundingClientRect();
      const { sheet } = state;
      const x = ((e.clientX - box.left) * sheet.w) / box.width;
      const y = ((e.clientY - box.top) * sheet.h) / box.height;
      const i = sheet.frames.findIndex(
        (f) => x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h,
      );
      if (i >= 0) pick(i + 1, e.shiftKey);
    });
  el('name').onchange = (e) => attempt(() => edit({ ...cut(), name: e.target.value.trim() }));
  el('fps').onchange = (e) => attempt(() => edit({ ...cut(), fps: +e.target.value }));
  el('first').onchange = el('last').onchange = () =>
    attempt(() => range(+el('first').value, +el('last').value));
  function hold(value) {
    const holds = cut().holds.slice();
    holds[frame() - cut().first] = value;
    edit({ ...cut(), holds });
  }
  el('shorter').onclick = () => attempt(() => hold(line.beats[index].hold - 1));
  el('longer').onclick = () => attempt(() => hold(line.beats[index].hold + 1));
  el('hold').onchange = (e) => attempt(() => hold(+e.target.value));
  for (const node of root.querySelectorAll('[data-mode]'))
    node.onclick = () =>
      attempt(() => edit({ ...cut(), mode: node.dataset.mode }, frame() - cut().first));
  el('add').onclick = () =>
    attempt(() => {
      const { cuts, sheet } = state;
      const free = (n) => !cuts.some((c) => c.first <= n && n <= c.last);
      let first = sheet.frames.findIndex((_, i) => free(i + 1)) + 1;
      let last = first;
      while (last && last < sheet.frames.length && free(last + 1)) last++;
      const clip = freshCut(cuts, first || cut().first, last || cut().last);
      commit({ ...state, active: cuts.length, cuts: [...cuts, clip] });
      el('name').focus({ preventScroll: true });
      el('name').select();
    });
  el('remove').onclick = () =>
    attempt(() => {
      const cuts = state.cuts.filter((_, i) => i !== state.active);
      commit({ ...state, cuts, active: Math.min(state.active, cuts.length - 1) });
    });
  $('.cut-split').onsubmit = (e) => {
    e.preventDefault();
    attempt(() => {
      const { source } = state;
      take(source, gridSheet(source.w, source.h, +el('columns').value, +el('rows').value));
    });
  };
  for (const input of root.querySelectorAll('input:not([type="range"])')) {
    input.onfocus = stop;
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        fields();
        input.blur();
      }
      if (e.key === 'Enter' && !input.form) input.blur();
    };
  }
  el('ghost').onclick = () => {
    skin = !skin;
    pressed(el('ghost'), skin);
    projection();
  };
  el('matte').onclick = () => {
    matte = (matte + 1) % 3;
    view.dataset.matte = matte;
    projection();
  };
  el('undo').onclick = () => go(undo, redo);
  el('redo').onclick = () => go(redo, undo);
  el('demo').onclick = demo;
  el('open').onclick = () => el('files').click();
  el('files').onchange = (e) => {
    load([...e.target.files]);
    e.target.value = '';
  };
  el('play').onclick = toggle;
  el('prev').onclick = () => step(index - 1);
  el('next').onclick = () => step(index + 1);
  scrub.oninput = () => {
    stop();
    tick = +scrub.value;
    index = locate(cut(), line, tick).index;
    clock();
    refreshBeat();
  };
  el('help').onclick = el('unity').onclick = (e) => {
    stop();
    guide.showModal();
    if (e.currentTarget === el('unity')) el('unity-heading').focus();
    else guide.scrollTop = 0;
  };
  el('close').onclick = () => guide.close();
  el('script').onclick = () => download('AtlasForgeClips.cs', editorSource, 'text/plain');
  el('export').onclick = async () => {
    if (exporting || loading) return;
    exporting = true;
    history();
    const { sheet, source, cuts } = state;
    try {
      const png = await encode(source.c, source.data);
      const zip = await godotZip(sheet, png, cuts);
      download('atlas-clips.zip', zip, 'application/zip');
    } catch {
      toast(
        t('Export zlyhal. Použi HTTPS alebo localhost.', 'Export failed. Use HTTPS or localhost.'),
      );
    } finally {
      exporting = false;
      history();
    }
  };
  new ResizeObserver(projection).observe(view);
  new ResizeObserver(() => {
    if (!root.hidden && line) refreshBeat();
  }).observe(strip);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  reduced.addEventListener('change', () => {
    if (reduced.matches) stop();
  });
  addEventListener('keydown', (e) => {
    if (root.hidden || guide.open || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))
      return;
    if (e.ctrlKey || e.metaKey) {
      if (!['KeyY', 'KeyZ'].includes(e.code)) return;
      e.preventDefault();
      el(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo').click();
      return;
    }
    const commands = { KeyO: 'ghost', KeyB: 'matte' };
    if (e.code in commands && !e.repeat) {
      el(commands[e.code]).click();
      return;
    }
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      if (!e.repeat) toggle();
      return;
    }
    const nav = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: line.beats.length - 1,
    };
    if (e.code in nav) {
      e.preventDefault();
      step(nav[e.code], strip.contains(e.target));
    }
  });

  function show(on) {
    root.hidden = $('.clip-actions').hidden = !on;
    $('#app').classList.toggle('cutting', on);
    pressed($('#clips-mode'), on);
    if (!on) return stop();
    if (!state) demo();
    else layout();
  }
  show(false);
  return {
    show,
    take,
    load,
    get active() {
      return !root.hidden;
    },
  };
}
