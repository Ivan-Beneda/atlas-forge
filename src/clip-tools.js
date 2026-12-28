import { t } from './ui.js';

const strokes = {
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-2',
  redo: 'M16 4l5 5-5 5m5-5H10a6 6 0 0 0 0 12h2',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  loop: 'M16 3l4 4-4 4m4-4H8a5 5 0 0 0-5 5m5 9-4-4 4-4m-4 4h12a5 5 0 0 0 5-5',
  pingpong: 'M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5',
  once: 'M4 12h13M12 7l5 5-5 5M20 5v14',
  prev: 'M6 4v16M18 5 8 12l10 7z',
  next: 'M18 4v16M6 5l10 7-10 7z',
  play: 'M6 4v16l13-8z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  layers: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  bg: 'M3 3h18v18H3zM3 12h18M12 3v18M3 3l9 9m-9-4 4 4m1-9 4 4m0 5 9 9m-9-4 4 4m1-9 4 4',
  download: 'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  remove: 'M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 10v7m4-7v7',
  close: 'M5 5l14 14m0-14L5 19',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  scissors:
    'M10 10l10 10M10 14 20 4M9 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  grid: 'M3 4h18v16H3zM9 4v16m6-16v16M3 12h18',
};
export function glyph(name) {
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="${['play', 'pause'].includes(name) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${strokes[name]}"/></svg>`;
}
const command = (id, icon, label) =>
  `<button id="cut-${id}" class="cut-icon" title="${label}" aria-label="${label}">${glyph(icon)}</button>`;
const field = (name, label, min, max) =>
  `<label>${label}<input type="number" step="1" inputmode="numeric" id="cut-${name}" min="${min}" max="${max}"></label>`;
const modes = {
  loop: t('Slučka', 'Loop'),
  once: t('Raz', 'Once'),
  pingpong: t('Tam a späť', 'Ping-pong'),
};
export function markup() {
  const title = t('Knižnica klipov', 'Clip library');
  return `
    <section class="cut-source" aria-labelledby="cut-source-title">
      <div class="cut-cap"><h2 id="cut-source-title">${t('Zdroj', 'Source')}</h2>
      <span class="cut-data" id="cut-size"></span></div>
      <div class="cut-filename">${glyph('grid')}<b id="cut-filename"></b></div>
      <div class="cut-map-area"><button id="cut-map" aria-label="${t('Vybrať výrez v atlase', 'Pick a source frame')}"><canvas id="cut-map-image"></canvas></button></div>
      <div class="cut-map-note"><span id="cut-cell"></span><span id="cut-count"></span></div>
      <form class="cut-split" novalidate>
        ${field('columns', t('Stĺpce', 'Columns'), 1, 128)}
        ${field('rows', t('Riadky', 'Rows'), 1, 128)}
        <button id="cut-slice" title="${t('Nové delenie', 'Slice sheet')}" aria-label="${t('Nové delenie', 'Slice sheet')}">${glyph('scissors')}</button>
      </form>
      <p class="cut-hint" id="cut-hint"></p>
      <div class="cut-gap"></div>
      <div class="cut-cap"><h2>${t('Náhľad', 'Preview')}</h2></div>
      <button id="cut-ghost" aria-pressed="false">${glyph('layers')}${t('Susedné polohy', 'Onion skin')}<kbd>O</kbd></button>
      <button id="cut-matte">${glyph('bg')}${t('Zmeniť pozadie', 'Cycle backdrop')}<kbd>B</kbd></button>
    </section>
    <section class="cut-stage" aria-label="${t('Prehrávač', 'Player')}">
      <div class="cut-slate"><b id="cut-current"></b><span id="cut-current-range"></span>
        <span class="cut-data" id="cut-duration"></span>
        ${command('undo', 'undo', t('Späť (Ctrl + Z)', 'Undo (Ctrl + Z)'))}
        ${command('redo', 'redo', t('Znova (Ctrl + Y)', 'Redo (Ctrl + Y)'))}
      </div>
      <div class="cut-view">
        <canvas id="cut-preview" aria-label="${t('Snímka animácie', 'Animation frame')}"></canvas>
        <span id="cut-zoom"></span><span id="cut-mark"></span>
        <span id="cut-pixel"></span><span id="cut-origin"></span>
      </div>
      <div class="cut-player">
        ${command('prev', 'prev', t('Predchádzajúca snímka', 'Previous frame'))}
        ${command('play', 'play', t('Prehrať', 'Play'))}
        ${command('next', 'next', t('Nasledujúca snímka', 'Next frame'))}
        <input id="cut-scrub" type="range" min="0" value="0" step="1" aria-label="${t('Pozícia prehrávania', 'Playhead')}">
        <span class="cut-data" id="cut-clock"></span>
      </div>
    </section>
    <section class="cut-library" aria-labelledby="cut-library-title">
      <div class="cut-cap"><h2 id="cut-library-title">${title}</h2><span id="cut-total"></span>
        ${command('add', 'plus', t('Pridať klip', 'Add clip'))}</div>
      <div id="cut-catalog" role="group" aria-label="${title}"></div>
      <div class="cut-cap cut-spacer"><h2>${t('Vlastnosti', 'Inspector')}</h2>
        ${command('remove', 'remove', t('Vyradiť klip', 'Remove clip'))}
      </div>
      <label class="cut-name">${t('Názov', 'Name')}<input type="text" id="cut-name" maxlength="24" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
      <div class="cut-props">
        ${field('first', t('Od', 'In'), 1, 128)}
        ${field('last', t('Do', 'Out'), 1, 128)}
        ${field('fps', 'FPS', 1, 30)}
      </div>
      <div class="cut-modes" role="group" aria-label="${t('Spôsob prehrávania', 'Playback mode')}">
        ${Object.entries(modes)
          .map(([id, label]) => `<button data-mode="${id}">${glyph(id)}${label}</button>`)
          .join('')}
      </div>
    </section>
    <section class="cut-line" aria-label="${t('Časová os', 'Timeline')}">
      <div class="cut-line-cap">
        <h2>${t('Časová os', 'Timeline')}</h2><span id="cut-time"></span>
        <div class="cut-exposure">
          <label for="cut-hold">${t('Trvanie', 'Hold')}</label>
          ${command('shorter', 'minus', t('Skrátiť', 'Shorten hold'))}
          <input type="number" id="cut-hold" min="1" max="16" inputmode="numeric" aria-label="${t('Počet taktov na snímku', 'Ticks per frame')}">
          ${command('longer', 'plus', t('Predĺžiť', 'Lengthen hold'))}
          <span id="cut-ms"></span>
        </div>
      </div>
      <div id="cut-strip" role="group" aria-label="${t('Snímky klipu', 'Clip frames')}"></div>
    </section>
    <footer class="cut-foot">
      <p>${t('Zmeny ostávajú v pamäti. Pred zatvorením ulož ZIP.', 'Edits stay in memory. Export a ZIP before closing.')}</p>
      <button id="cut-unity">Unity 6 · Editor</button>
      <button id="cut-export" class="primary">${glyph('download')}${t('Uložiť klipy', 'Export clips')} · ZIP</button>
    </footer>
    <dialog id="cut-guide" aria-labelledby="cut-title">
      <div class="cut-cap"><h2 id="cut-title">${t('Práca s klipmi', 'Clip workflow')}</h2>
        ${command('close', 'close', t('Zatvoriť', 'Close'))}</div>
      <div class="cut-guide-body">
        <h3>${t('Zdroj a časovanie', 'Source and timing')}</h3>
        <p>${t('Otvor PNG alebo spolu PNG a JSON z Atlas Forge. Presný počet stĺpcov a riadkov potvrď nožnicami. Zmenou delenia vznikne nový klip z celej mriežky. Stlačením Ctrl + Z obnovíš predchádzajúci stav.', 'Open a PNG or an Atlas Forge PNG and JSON together. Enter the column and row counts and use the scissors to slice. Slicing starts a new clip from the whole grid. Undo with Ctrl + Z.')}</p>
        <p>${t('Ťukni na výrez v atlase. So Shiftom zmeníš rozsah. Trvanie 2 pri 10 FPS znamená 200 ms. Obe polohy na ceste tam aj späť používajú rovnaký čas.', 'Pick a frame in the atlas. Shift + click adjusts the range. Holding a frame for 2 ticks at 10 FPS shows it for 200 ms. The return pass uses the same holds.')}</p>
        <p><kbd>Space</kbd> ${t('prehrať', 'play')} · <kbd>←</kbd> <kbd>→</kbd> ${t('krok', 'step')} · <kbd>Home</kbd> <kbd>End</kbd> ${t('kraje', 'ends')} · <kbd>O</kbd> ${t('susedia', 'onion skin')} · <kbd>B</kbd> ${t('pozadie', 'backdrop')}</p>
        <h3>${t('Opätovné otvorenie', 'Reopen')}</h3>
        <p>${t('Z rozbaleného ZIP vyber naraz atlas.png, atlas.json a pôvodný motion.tres. Urob to ešte pred úpravami súborov v engine.', 'Select atlas.png, atlas.json and the original motion.tres together from the expanded ZIP. Keep these files unchanged for editing here.')}</p>
        <h3>Godot 4</h3>
        <p>${t('Rozbaľ celý ZIP do nového priečinka projektu. Priraď motion.tres k vlastnosti Sprite Frames uzla AnimatedSprite2D.', 'Extract the whole ZIP into a fresh project folder. Assign motion.tres to Sprite Frames on AnimatedSprite2D.')}</p>
        <h3 id="cut-unity-heading" tabindex="-1">Unity 6</h3>
        <p>${t('Rozbaľ ZIP mimo projektu. V projekte s balíkom 2D Sprite skontroluj a vlož nižšie uvedený nástroj do Assets/Editor. Otvor Tools → Atlas Forge → Import clips a vyber atlas.json. Nový Clips.controller priraď k Animatoru pri SpriteRenderer.', 'Expand the ZIP outside the project. With 2D Sprite installed, review and place the editor tool below in Assets/Editor. Use Tools → Atlas Forge → Import clips and select atlas.json. Assign the new Clips.controller to an Animator beside the SpriteRenderer.')}</p>
        <button id="cut-script">${glyph('download')}AtlasForgeClips.cs</button>
      </div>
    </dialog>
  `;
}
