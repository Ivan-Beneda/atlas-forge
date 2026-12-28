import { $, t, toast, download } from './ui.js';
import { gridSheet, cycle } from './motion.ts';
import { godotZip } from './godot.ts';
import moth from './moth.json';
import './animation.css';

const icon = (path) =>
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="' +
  path +
  '"/></svg>';
const back = icon('M2 2h2v12H2zm12 0v12L5 8z'),
  next = icon('M12 2h2v12h-2zM2 2v12l9-6z'),
  pause = icon('M3 2h4v12H3zm6 0h4v12H9z'),
  play = icon('M3 1v14l11-7z');
const messages = {
  cells: t('Vyber 2 až 128 políčok.', 'Choose 2 to 128 cells.'),
  division: t(
    'Počet stĺpcov a riadkov musí deliť šírku a výšku obrázka bez zvyšku.',
    'Columns and rows must divide the image width and height evenly.',
  ),
  fps: t(
    'Zadaj rýchlosť od 1 do 30 snímok za sekundu.',
    'Choose between 1 and 30 frames per second.',
  ),
};

export function motionEditor({ examples, pixels, encode, fit, fail, toClips }) {
  const root = $('#animation'),
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const app = $('#app');
  root.innerHTML = `
 <div class="motion-deck">
 <div class="projection">
 <div class="row motion-bar"><span class="status-led"></span><b id="film-title"></b><span class="mono" id="film-format"></span><button class="push" id="matte" aria-label="${t('Pozadie ukážky', 'Preview background')}">${t('Pozadie', 'Matte')}</button></div>
 <div id="light-table" class="night"><canvas id="projector" width="36" height="32" aria-label="${t('Prehrávaná snímka', 'Playback frame')}"></canvas><div class="mot-error" role="status" hidden></div></div>
 <div class="row transport"><button id="prev" aria-label="${t('Predošlá snímka', 'Previous frame')}">${back}</button><button id="run"></button><button id="next" aria-label="${t('Ďalšia snímka', 'Next frame')}">${next}</button><input id="scrub" type="range" min="0" max="7" value="0" aria-label="${t('Poloha v slučke', 'Loop position')}"><output class="mono" id="motion-counter" aria-live="off"></output></div>
 </div>
 <div class="motion-tools">
 <h2>${t('Mriežka zdroja', 'Source grid')}</h2>
 <div class="row"><button id="strip">${t('Otvoriť PNG', 'Open PNG')}</button><button id="moth">${t('Lišaj', 'Moth')}</button></div>
 <input id="strip-png" type="file" accept="image/png" hidden>
 <div class="motion-pair">
 <label>${t('Stĺpce', 'Columns')}<input id="cols" type="number" inputmode="numeric" min="1" max="128" value="8"></label>
 <label>${t('Riadky', 'Rows')}<input id="rows" type="number" inputmode="numeric" min="1" max="128" value="1"></label>
 </div>
 <p class="motion-hint" id="frame-size"></p>
 <hr>
 <h2>${t('Slučka', 'Loop')}</h2>
 <label class="pad">${t('Rýchlosť', 'Playback speed')}<b id="rate"></b><input type="range" id="fps" min="1" max="30" value="10"></label>
 <label><input id="ping" type="checkbox">${t('Tam a späť', 'Ping-pong')}</label>
 <span class="mono" id="timing"></span>
 </div>
 </div>
 <div class="film-base">
 <div class="row"><h2>${t('Snímky', 'Frames')}</h2><span id="take" class="mono"></span>
 <span id="keys" class="push">${t('Medzerník prehrá slučku, šípky listujú snímkami.', 'Space plays the loop. Arrow keys step through frames.')}</span></div>
 <div id="film-strip" role="group" aria-label="${t('Poradie snímok', 'Frame sequence')}"></div>
 </div>
 <footer class="row"><p>${t('Rozbaľ balík v novom priečinku projektu Godot 4. Na uzle AnimatedSprite2D nastav ako Sprite Frames súbor', 'Extract the ZIP into a new folder in your Godot 4 project. On an AnimatedSprite2D, set Sprite Frames to')} <strong>motion.tres</strong>.</p>
 <button id="motion-to-clips">${t('Do klipov', 'Edit clips')} →</button><button id="source-png">${t('Zdrojový PNG', 'Source PNG')} ↓</button><button id="motion-export" class="primary">Godot 4 · SpriteFrames ↓</button></footer>`;
  let source = examples(moth)[0],
    sheet = null,
    clip = null,
    seq = [],
    pos = 0,
    playing = !reduced.matches,
    raf = 0,
    start = 0,
    last = -1,
    exporting = false,
    loading = false;
  const strip = $('#film-strip'),
    playButton = $('#run'),
    preview = $('#projector'),
    scrub = $('#scrub'),
    output = $('#motion-export');
  const draw = (canvas, frame, thumb = false) => {
    const scale = thumb ? Math.min(1, 96 / Math.max(frame.w, frame.h)) : 1;
    const w = Math.max(1, Math.round(frame.w * scale)),
      h = Math.max(1, Math.round(frame.h * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, w, h);
    g.imageSmoothingEnabled = false;
    g.drawImage(source.c, frame.x, frame.y, frame.w, frame.h, 0, 0, w, h);
  };
  const d = (n) => String(n).padStart(2, '0');
  function show() {
    if (!sheet || last === pos) return;
    if (last >= 0) strip.children[last].removeAttribute('aria-current');
    const index = seq[pos],
      frame = sheet.frames[index];
    draw(preview, frame);
    strip.children[pos].setAttribute('aria-current', 'true');
    if (
      playing ||
      document.activeElement?.parentElement !== strip ||
      document.activeElement !== strip.children[pos]
    ) {
      const active = strip.children[pos],
        offset = active.offsetLeft;
      if (
        offset < strip.scrollLeft ||
        offset + active.offsetWidth > strip.scrollLeft + strip.clientWidth
      )
        strip.scrollLeft = offset - strip.clientWidth / 2 + active.offsetWidth / 2;
    }
    scrub.value = String(pos);
    $('#motion-counter').textContent = d(pos + 1) + ' / ' + d(seq.length);
    $('#take').textContent = frame.name + '  ·  ' + frame.x + ', ' + frame.y;
    last = pos;
  }
  function tick(now) {
    if (!playing || root.hidden || !sheet || document.hidden) return;
    pos = Math.floor((Math.max(0, now - start) * clip.fps) / 1000) % seq.length;
    show();
    raf = requestAnimationFrame(tick);
  }
  function timeline() {
    cancelAnimationFrame(raf);
    const on = !!(playing && sheet && !root.hidden && !document.hidden);
    playButton.innerHTML = on ? pause : play;
    playButton.setAttribute('aria-label', on ? t('Pozastaviť', 'Pause') : t('Prehrať', 'Play'));
    root.classList.toggle('running', on);
    if (on) {
      start = performance.now() - (1000 * pos) / clip.fps;
      raf = requestAnimationFrame(tick);
    }
  }
  function move(step) {
    if (!sheet) return;
    playing = false;
    pos = (step + seq.length) % seq.length;
    show();
    timeline();
  }
  function refresh(reset = false) {
    const fps = +$('#fps').value;
    $('#rate').textContent = fps + ' fps';
    $('#film-title').textContent = source.name + '.png';
    $('#film-format').textContent = source.w + ' × ' + source.h;
    strip.replaceChildren();
    last = -1;
    const alert = $('.mot-error');
    try {
      sheet = gridSheet(source.w, source.h, +$('#cols').value, +$('#rows').value);
      clip = { fps, pingPong: $('#ping').checked };
      seq = cycle(sheet.frames.length, clip);
      pos = reset ? 0 : Math.min(pos, seq.length - 1);
      scrub.max = String(seq.length - 1);
      const first = sheet.frames[0];
      $('#frame-size').textContent =
        sheet.frames.length +
        ' × ' +
        first.w +
        ' × ' +
        first.h +
        ' px  ·  ' +
        t('po riadkoch', 'row order');
      $('#timing').textContent =
        seq.length + ' ' + t('krokov', 'steps') + '   /   ' + (seq.length / fps).toFixed(2) + ' s';
      for (const [i, index] of seq.entries()) {
        const thumb = document.createElement('canvas'),
          btn = document.createElement('button');
        draw(thumb, sheet.frames[index], true);
        btn.setAttribute(
          'aria-label',
          t('Krok ', 'Step ') + (i + 1) + ', ' + sheet.frames[index].name,
        );
        btn.append(thumb, d(index + 1));
        btn.onclick = () => move(i);
        strip.append(btn);
      }
      show();
      alert.hidden = true;
    } catch (err) {
      sheet = null;
      seq = [];
      pos = 0;
      alert.textContent = messages[err.message] || messages.cells;
      alert.hidden = false;
      for (const id of ['#timing', '#frame-size', '#take', '#motion-counter'])
        $(id).textContent = '—';
    }
    preview.hidden = !sheet;
    $('#motion-to-clips').disabled = !sheet || loading;
    output.disabled = !sheet || exporting || loading;
    for (const ctl of [playButton, scrub, $('#prev'), $('#next')]) ctl.disabled = !sheet;
    timeline();
  }
  function replace(img, sample = false) {
    source = img;
    const ratio = Math.max(img.w, img.h) / Math.min(img.w, img.h);
    if (sample) {
      $('#cols').value = 8;
      $('#rows').value = 1;
    } else if (Number.isInteger(ratio) && ratio >= 2 && ratio <= 128) {
      $('#cols').value = img.w > img.h ? ratio : 1;
      $('#rows').value = img.h > img.w ? ratio : 1;
    }
    playing = sample && !reduced.matches;
    refresh(true);
  }
  async function load(files) {
    if (!files.length || loading) return;
    if (files.length !== 1)
      return toast(t('Vyber jeden pás alebo mriežku PNG.', 'Choose one PNG strip or grid.'));
    $('#motion-to-clips').disabled =
      output.disabled =
      loading =
      $('#strip').disabled =
      $('#moth').disabled =
        true;
    try {
      replace(await pixels(files[0]));
    } catch (e) {
      fail(e);
    } finally {
      loading = $('#strip').disabled = $('#moth').disabled = false;
      $('#motion-to-clips').disabled = !sheet;
      output.disabled = exporting || !sheet;
    }
  }
  $('#strip').onclick = () => $('#strip-png').click();
  $('#strip-png').onchange = (e) => {
    load([...e.target.files]);
    e.target.value = '';
  };
  $('#moth').onclick = () => replace(examples(moth)[0], true);
  for (const id of ['#cols', '#rows', '#ping']) $(id).oninput = () => refresh(true);
  $('#fps').oninput = () => {
    if (!sheet) return refresh();
    clip.fps = +$('#fps').value;
    $('#rate').textContent = clip.fps + ' fps';
    $('#timing').textContent =
      seq.length +
      ' ' +
      t('krokov', 'steps') +
      '   /   ' +
      (seq.length / clip.fps).toFixed(2) +
      ' s';
    timeline();
  };
  $('#motion-to-clips').onclick = () => {
    if (!sheet || loading) return;
    playing = false;
    timeline();
    const length = sheet.frames.length;
    toClips(
      source,
      sheet,
      [
        {
          name: 'default',
          first: 1,
          last: length,
          fps: clip.fps,
          mode: clip.pingPong && length > 2 ? 'pingpong' : 'loop',
          holds: Array(length).fill(1),
        },
      ],
      0,
      pos,
    );
  };
  $('#source-png').onclick = async () => {
    try {
      download('strip.png', await encode(source.c, source.data), 'image/png');
    } catch {
      toast(t('Chyba pri ukladaní.', 'Could not save this image.'));
    }
  };
  output.onclick = async () => {
    if (!sheet || exporting || loading) return;
    exporting = output.disabled = true;
    const data = sheet,
      settings = { ...clip };
    try {
      const zip = await godotZip(data, await encode(source.c, source.data), settings);
      download('motion-godot.zip', zip, 'application/zip');
      toast(t('Balík obsahuje animáciu motion.tres.', 'The ZIP includes a motion.tres animation.'));
    } catch {
      toast(t('Skontroluj zabezpečené pripojenie.', 'Check for HTTPS or localhost.'));
    } finally {
      exporting = false;
      output.disabled = loading || !sheet;
    }
  };
  playButton.onclick = () => {
    playing = !playing;
    timeline();
  };
  $('#prev').onclick = () => move(pos - 1);
  $('#next').onclick = () => move(pos + 1);
  scrub.oninput = () => move(+scrub.value);
  const mattes = ['night', 'grid', 'light'];
  let bg = 0;
  $('#matte').onclick = () => {
    $('#light-table').className = mattes[++bg % 3];
  };
  function select(on) {
    root.hidden = !on;
    $('#atlas').hidden = $('#sample').hidden = $('#open').hidden = on;
    $('#atlas-mode').setAttribute('aria-pressed', String(!on));
    $('#motion-mode').setAttribute('aria-pressed', String(on));
    app.classList.toggle('motion', on);
    if (on && !sheet && !strip.children.length) refresh();
    if (!on) fit();
    timeline();
  }
  $('#motion-mode').onclick = () => select(true);
  $('#atlas-mode').onclick = () => select(false);
  document.addEventListener('visibilitychange', timeline);
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      playing = false;
      timeline();
    }
  });
  addEventListener('keydown', (e) => {
    if (root.hidden || !sheet || e.ctrlKey || e.altKey || e.metaKey || e.target.tagName === 'INPUT')
      return;
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      playButton.click();
    }
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.code)) {
      e.preventDefault();
      move(
        e.code === 'Home'
          ? 0
          : e.code === 'End'
            ? seq.length - 1
            : pos + (e.code === 'ArrowRight' ? 1 : -1),
      );
      if (e.target.parentElement === strip) strip.children[pos].focus();
    }
  });
  select(new URLSearchParams(location.search).get('mode') === 'animation');
  return {
    get active() {
      return !root.hidden;
    },
    load,
    select,
  };
}
