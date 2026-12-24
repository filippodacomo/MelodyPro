import './style.css';
import { Engine } from './engine';
import {
  chordInKey,
  diatonicChords,
  durationSeconds,
  formatDuration,
  NOTE_NAMES,
  parseProgression,
  RULE_PRESETS,
  STYLE_DEFAULTS,
  type MelodyRules,
  type PartId,
  type Style,
} from './music';
import {
  BARS_OPTIONS,
  BPM_MAX,
  BPM_MIN,
  buildSong,
  loadProject,
  newProject,
  newSeed,
  saveProject,
  type Project,
  type RulePreset,
} from './project';
import { SOUNDS, type Sound } from './sounds';

type Screen = 'home' | 'params' | 'rules' | 'mix' | 'player';

const engine = new Engine();
let project: Project = loadProject() ?? newProject();
let hasSaved = loadProject() !== null;
let screen: Screen = 'home';
let songError = '';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  [...root.querySelectorAll(sel)] as T[];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const PART_NAMES: Record<PartId, string> = {
  melody: 'Melodia',
  chords: 'Accordi',
  bass: 'Basso elettrico',
  drums: 'Batteria acustica',
};

const RULE_TEXT: Record<RulePreset, string> = {
  calma: 'Poche note lunghe, quasi sempre note dell’accordo, movimenti piccoli. Lascia molto spazio alla chitarra.',
  equilibrata: 'Un buon equilibrio tra note dell’accordo e note di passaggio, qualche salto.',
  movimentata: 'Molte note, più tensione e salti più ampi. Più protagonista.',
};

// ------------------------------------------------------------ song updates

/** Rebuilds the notes after any change. Keeps playing if it was playing. */
function updateSong(save = true) {
  try {
    engine.setSong(buildSong(project), project.bars, project.bpm, project.swing / 100);
    songError = '';
  } catch (e) {
    songError = (e as Error).message;
  }
  if (save) {
    saveProject(project);
    hasSaved = true;
  }
  if (engine.position >= project.bars) engine.seek(0);
}

function applyMix() {
  for (const part of Object.keys(project.mix) as PartId[]) {
    engine.setVolume(part, project.mix[part].volume);
    engine.setMute(part, !project.mix[part].on);
  }
  engine.setSound('chords', project.sounds.chords);
  engine.setSound('melody', project.sounds.melody);
}

async function togglePlay() {
  if (engine.playing) {
    engine.pause();
    refreshPlayer();
    return;
  }
  updateSong();
  if (songError) {
    alert(`Non posso suonare: ${songError}`);
    return;
  }
  setLoading(true);
  try {
    await engine.load();
    applyMix();
    await engine.start(Math.floor(engine.position));
  } catch {
    alert('Non riesco a caricare i suoni. Controlla la connessione e riprova.');
  } finally {
    setLoading(false);
    refreshPlayer();
  }
}

function setLoading(on: boolean) {
  for (const b of $$<HTMLButtonElement>('[data-play]')) {
    b.disabled = on;
    if (on) b.textContent = '…';
  }
}

// ------------------------------------------------------------------ shell

const TABS: { id: Screen; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: '⌂' },
  { id: 'params', label: 'Parametri', icon: '♯' },
  { id: 'rules', label: 'Regole', icon: '♪' },
  { id: 'mix', label: 'Mix', icon: '≡' },
  { id: 'player', label: 'Player', icon: '▶' },
];

function go(next: Screen) {
  screen = next;
  render();
  window.scrollTo(0, 0);
}

function render() {
  const main = $('#screen');
  main.innerHTML = '';
  main.append(SCREENS[screen]());
  $('#tabs').innerHTML = TABS.map(
    (t) =>
      `<button data-tab="${t.id}" ${t.id === screen ? 'aria-current="page"' : ''}><span aria-hidden="true">${t.icon}</span>${t.label}</button>`,
  ).join('');
  for (const b of $$('[data-tab]')) b.addEventListener('click', () => go(b.dataset.tab as Screen));
  $('#mini').hidden = screen === 'home' || screen === 'player';
  refreshPlayer();
}

function el(html: string): HTMLElement {
  const div = document.createElement('div');
  div.className = 'page';
  div.innerHTML = html;
  return div;
}

function summary() {
  return `${STYLE_DEFAULTS[project.style].label} · ${NOTE_NAMES[project.tonic]} ${project.mode === 'major' ? 'maggiore' : 'minore'} · ${project.bpm} BPM · 4/4 · ${project.bars} battute`;
}

// ------------------------------------------------------------------ home

function homeScreen() {
  const page = el(`
    <header class="hero">
      <h1>Melody Pro</h1>
      <p class="sub">Il tuo arrangiatore personale</p>
    </header>
    <button class="cta" id="new">＋ Genera composizione</button>
    ${
      hasSaved
        ? `<section class="card">
            <h2>Riprendi</h2>
            <p class="title">${esc(project.name)}</p>
            <p class="muted">${summary()}</p>
            <p class="muted small">Ultima modifica: ${new Date(project.updated).toLocaleString('it-IT')}</p>
            <div class="actions">
              <button class="secondary" id="open-player">▶ Ascolta</button>
              <button class="secondary" id="open-params">Modifica</button>
            </div>
          </section>`
        : ''
    }
    <p class="muted small">La composizione viene salvata automaticamente su questo dispositivo, senza account. L’archivio di più composizioni arriverà in una prossima fase.</p>
    <p class="muted small"><a href="./samples/CREDITS.md">Crediti dei suoni</a></p>`);
  $('#new', page).addEventListener('click', () => {
    if (hasSaved && !confirm(`Vuoi iniziare una nuova composizione? “${project.name}” verrà sostituita.`)) return;
    engine.stop();
    project = newProject();
    updateSong();
    go('params');
  });
  $('#open-player', page)?.addEventListener('click', () => go('player'));
  $('#open-params', page)?.addEventListener('click', () => go('params'));
  return page;
}

// ------------------------------------------------------------ parameters

function paramsScreen() {
  const chords = diatonicChords(project.tonic, project.mode);
  const page = el(`
    <h1>Parametri generali</h1>
    <section class="card">
      <label for="name">Nome</label>
      <input id="name" class="text" value="${esc(project.name)}" maxlength="60" />
    </section>

    <section class="card">
      <h2>Stile</h2>
      <div class="chips" role="radiogroup" aria-label="Stile">
        ${(Object.keys(STYLE_DEFAULTS) as Style[])
          .map((s) => `<button role="radio" aria-checked="${s === project.style}" data-style="${s}">${STYLE_DEFAULTS[s].label}</button>`)
          .join('')}
      </div>
      <p class="muted small">Cambiare stile imposta anche tempo e swing tipici, che puoi modificare.</p>
    </section>

    <section class="card">
      <h2>Tonalità</h2>
      <div class="chips keys" role="radiogroup" aria-label="Tonica">
        ${NOTE_NAMES.map((n, i) => `<button role="radio" aria-checked="${i === project.tonic}" data-tonic="${i}">${n}</button>`).join('')}
      </div>
      <div class="segmented" role="radiogroup" aria-label="Modo">
        <button role="radio" aria-checked="${project.mode === 'major'}" data-mode="major">Maggiore</button>
        <button role="radio" aria-checked="${project.mode === 'minor'}" data-mode="minor">Minore</button>
      </div>
    </section>

    <section class="card">
      <h2>Accordi <span class="muted small">(uno per battuta, si ripetono)</span></h2>
      <input id="progression" class="text big" value="${esc(project.progression)}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="prog-msg" />
      <p id="prog-msg" class="small" role="status"></p>
      <p class="muted small">Tocca per aggiungere un accordo della tonalità:</p>
      <div class="chips">
        ${chords.map((c) => `<button data-add="${c}">${c}</button>`).join('')}
        <button data-remove class="ghost" aria-label="Togli l’ultimo accordo">⌫</button>
      </div>
    </section>

    <section class="card">
      <h2>Tempo e misura</h2>
      <div class="row">
        <span class="label">Tempo</span>
        <div class="stepper">
          <button data-bpm="-5" aria-label="Diminuisci tempo di 5">−</button>
          <input id="bpm" type="number" inputmode="numeric" min="${BPM_MIN}" max="${BPM_MAX}" value="${project.bpm}" aria-label="Battiti al minuto" />
          <button data-bpm="5" aria-label="Aumenta tempo di 5">+</button>
        </div>
        <span class="muted">BPM</span>
      </div>
      <p class="muted small">Da ${BPM_MIN} a ${BPM_MAX} BPM.</p>
      <div class="row"><span class="label">Misura</span><span>4/4</span><span class="muted small">(altre misure in arrivo)</span></div>
      <div class="row">
        <label class="label" for="swing">Swing</label>
        <input id="swing" type="range" min="0" max="100" value="${project.swing}" />
        <output id="swing-out">${project.swing}%</output>
      </div>
      <div class="row">
        <label class="label" for="bars">Durata</label>
        <select id="bars">${BARS_OPTIONS.map((b) => `<option value="${b}" ${b === project.bars ? 'selected' : ''}>${b} battute</option>`).join('')}</select>
      </div>
      <p id="length" class="muted small"></p>
    </section>

    <button class="cta" id="next">Avanti: regole melodiche →</button>`);

  const showProgression = () => {
    const msg = $('#prog-msg', page);
    try {
      const parsed = parseProgression(project.progression);
      const outside = parsed.filter((c) => !chordInKey(c, project.tonic, project.mode)).map((c) => c.symbol);
      msg.className = 'small muted';
      msg.textContent = outside.length
        ? `Fuori tonalità: ${[...new Set(outside)].join(', ')}. Va bene lo stesso, la melodia si adatta.`
        : 'Tutti gli accordi sono nella tonalità.';
    } catch (e) {
      msg.className = 'small error';
      msg.textContent = (e as Error).message;
    }
    $('#length', page).textContent = `Durata: ${formatDuration(durationSeconds(project.bars, project.bpm))} (${project.bars} battute a ${project.bpm} BPM)`;
  };
  const changed = () => {
    updateSong();
    showProgression();
  };

  $<HTMLInputElement>('#name', page).addEventListener('change', (e) => {
    project.name = (e.target as HTMLInputElement).value.trim() || 'Senza nome';
    saveProject(project);
  });
  for (const b of $$('[data-style]', page))
    b.addEventListener('click', () => {
      project.style = b.dataset.style as Style;
      project.bpm = STYLE_DEFAULTS[project.style].bpm;
      project.swing = STYLE_DEFAULTS[project.style].swing;
      engine.setBpm(project.bpm);
      engine.setSwing(project.swing / 100);
      updateSong();
      render();
    });
  for (const b of $$('[data-tonic]', page))
    b.addEventListener('click', () => {
      project.tonic = Number(b.dataset.tonic);
      updateSong();
      render();
    });
  for (const b of $$('[data-mode]', page))
    b.addEventListener('click', () => {
      project.mode = b.dataset.mode as Project['mode'];
      updateSong();
      render();
    });
  const prog = $<HTMLInputElement>('#progression', page);
  prog.addEventListener('input', () => {
    project.progression = prog.value;
    showProgression();
  });
  prog.addEventListener('change', changed);
  for (const b of $$('[data-add]', page))
    b.addEventListener('click', () => {
      project.progression = `${project.progression.trim()} ${b.dataset.add}`.trim();
      prog.value = project.progression;
      changed();
    });
  $('[data-remove]', page).addEventListener('click', () => {
    project.progression = project.progression.trim().split(/\s+/).slice(0, -1).join(' ');
    prog.value = project.progression;
    changed();
  });
  const bpm = $<HTMLInputElement>('#bpm', page);
  const setBpm = (value: number) => {
    project.bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(value) || 110));
    bpm.value = String(project.bpm);
    engine.setBpm(project.bpm);
    saveProject(project);
    showProgression();
  };
  for (const b of $$('[data-bpm]', page)) b.addEventListener('click', () => setBpm(project.bpm + Number(b.dataset.bpm)));
  bpm.addEventListener('change', () => setBpm(Number(bpm.value)));
  const swing = $<HTMLInputElement>('#swing', page);
  swing.addEventListener('input', () => {
    project.swing = Number(swing.value);
    $('#swing-out', page).textContent = `${project.swing}%`;
    engine.setSwing(project.swing / 100);
  });
  swing.addEventListener('change', () => saveProject(project));
  $<HTMLSelectElement>('#bars', page).addEventListener('change', (e) => {
    project.bars = Number((e.target as HTMLSelectElement).value);
    changed();
  });
  $('#next', page).addEventListener('click', () => go('rules'));
  showProgression();
  return page;
}

// ------------------------------------------------------------------ rules

const RULE_CONTROLS: { key: keyof Omit<MelodyRules, 'range'>; label: string; low: string; high: string }[] = [
  { key: 'density', label: 'Quantità di note', low: 'Poche, lunghe', high: 'Tante, veloci' },
  { key: 'chordTones', label: 'Note dell’accordo', low: 'Più note di passaggio', high: 'Solo note dell’accordo' },
  { key: 'smoothness', label: 'Movimento', low: 'Salti ampi', high: 'Per gradi vicini' },
  { key: 'anticipation', label: 'Anticipo del prossimo accordo', low: 'Mai', high: 'Spesso' },
];

function rulesScreen() {
  const advanced = project.rulesMode === 'avanzata';
  const page = el(`
    <h1>Regole melodiche</h1>
    <div class="segmented" role="radiogroup" aria-label="Modalità">
      <button role="radio" aria-checked="${!advanced}" data-rmode="semplice">Semplice</button>
      <button role="radio" aria-checked="${advanced}" data-rmode="avanzata">Avanzata</button>
    </div>
    ${
      advanced
        ? `<section class="card">
            <p class="muted small">Ogni regola cambia subito la melodia: ascoltala mentre regoli.</p>
            ${RULE_CONTROLS.map(
              (c) => `
              <div class="rule">
                <div class="rule-head"><label for="r-${c.key}">${c.label}</label><output id="o-${c.key}">${project.rules[c.key]}%</output></div>
                <input id="r-${c.key}" data-rule="${c.key}" type="range" min="0" max="100" value="${project.rules[c.key]}" />
                <div class="rule-ends muted small"><span>${c.low}</span><span>${c.high}</span></div>
              </div>`,
            ).join('')}
            <div class="row">
              <label class="label" for="range">Estensione</label>
              <select id="range">
                ${(['stretta', 'media', 'ampia'] as const)
                  .map((r) => `<option value="${r}" ${r === project.rules.range ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`)
                  .join('')}
              </select>
            </div>
            <p class="muted small">Regole diverse per singola battuta e griglia ritmica arriveranno in una prossima fase.</p>
          </section>`
        : `<div class="presets">
            ${(Object.keys(RULE_PRESETS) as RulePreset[])
              .map(
                (p) => `
              <button class="preset" role="radio" aria-checked="${p === project.rulePreset}" data-preset="${p}">
                <span class="title">${p[0].toUpperCase() + p.slice(1)}</span>
                <span class="muted small">${RULE_TEXT[p]}</span>
              </button>`,
              )
              .join('')}
          </div>`
    }
    <button class="secondary wide" id="regen">↻ Rigenera melodia</button>
    <button class="cta" id="next">Avanti: strumenti e mix →</button>`);

  for (const b of $$('[data-rmode]', page))
    b.addEventListener('click', () => {
      project.rulesMode = b.dataset.rmode as Project['rulesMode'];
      saveProject(project);
      render();
    });
  for (const b of $$('[data-preset]', page))
    b.addEventListener('click', () => {
      project.rulePreset = b.dataset.preset as RulePreset;
      project.rules = { ...RULE_PRESETS[project.rulePreset] };
      updateSong();
      render();
    });
  for (const input of $$<HTMLInputElement>('[data-rule]', page)) {
    const key = input.dataset.rule as keyof Omit<MelodyRules, 'range'>;
    input.addEventListener('input', () => ($(`#o-${key}`, page).textContent = `${input.value}%`));
    input.addEventListener('change', () => {
      project.rules[key] = Number(input.value);
      updateSong();
    });
  }
  $<HTMLSelectElement>('#range', page)?.addEventListener('change', (e) => {
    project.rules.range = (e.target as HTMLSelectElement).value as MelodyRules['range'];
    updateSong();
  });
  $('#regen', page).addEventListener('click', regenerate);
  $('#next', page).addEventListener('click', () => go('mix'));
  return page;
}

function regenerate() {
  project.previousSeeds = [...project.previousSeeds.slice(-19), project.melodySeed];
  project.melodySeed = newSeed();
  updateSong();
  refreshPlayer();
}

function undoRegenerate() {
  const seed = project.previousSeeds.pop();
  if (seed === undefined) return;
  project.melodySeed = seed;
  updateSong();
  refreshPlayer();
}

// -------------------------------------------------------------------- mix

function mixScreen() {
  const parts: PartId[] = ['melody', 'chords', 'bass', 'drums'];
  const soundSelect = (part: 'chords' | 'melody') => `
    <label class="small muted" for="sound-${part}">Suono</label>
    <select id="sound-${part}" data-sound="${part}">
      ${SOUNDS.map((s) => `<option value="${s.id}" ${s.id === project.sounds[part] ? 'selected' : ''}>${s.label}</option>`).join('')}
    </select>
    <p class="muted small" id="hint-${part}">${SOUNDS.find((s) => s.id === project.sounds[part])!.hint}</p>`;
  const page = el(`
    <h1>Strumenti e mix</h1>
    <section class="card">
      ${parts
        .map((p) => {
          const m = project.mix[p];
          return `
          <div class="track ${m.on ? '' : 'muted-track'}" data-track="${p}">
            <span class="name">${PART_NAMES[p]}</span>
            <button class="toggle" aria-pressed="${m.on}" data-toggle="${p}">${m.on ? 'Attivo' : 'Silenziato'}</button>
            <input type="range" min="-40" max="0" value="${m.volume}" data-volume="${p}" aria-label="Volume ${PART_NAMES[p]}" />
            ${p === 'chords' || p === 'melody' ? `<div class="sound">${soundSelect(p)}</div>` : ''}
          </div>`;
        })
        .join('')}
    </section>
    <p class="muted small">Per suonare la chitarra dal vivo sopra la base, silenzia o abbassa la melodia.</p>
    <button class="cta" id="go">▶ Genera e ascolta</button>`);

  for (const b of $$('[data-toggle]', page))
    b.addEventListener('click', () => {
      const p = b.dataset.toggle as PartId;
      project.mix[p].on = !project.mix[p].on;
      engine.setMute(p, !project.mix[p].on);
      saveProject(project);
      render();
    });
  for (const input of $$<HTMLInputElement>('[data-volume]', page)) {
    const p = input.dataset.volume as PartId;
    input.addEventListener('input', () => engine.setVolume(p, Number(input.value)));
    input.addEventListener('change', () => {
      project.mix[p].volume = Number(input.value);
      saveProject(project);
    });
  }
  for (const s of $$<HTMLSelectElement>('[data-sound]', page))
    s.addEventListener('change', () => {
      const part = s.dataset.sound as 'chords' | 'melody';
      project.sounds[part] = s.value as Sound;
      engine.setSound(part, project.sounds[part]);
      $(`#hint-${part}`, page).textContent = SOUNDS.find((x) => x.id === s.value)!.hint;
      updateSong(); // distorted sounds switch to power chords
    });
  $('#go', page).addEventListener('click', async () => {
    go('player');
    if (!engine.playing) await togglePlay();
  });
  return page;
}

// ----------------------------------------------------------------- player

function playerScreen() {
  const page = el(`
    <div class="cover" aria-hidden="true"><div class="wave">${'<i></i>'.repeat(24)}</div></div>
    <h1 class="center">${esc(project.name)}</h1>
    <p class="muted center">${summary()}</p>
    <p id="player-error" class="error center" role="alert">${esc(songError)}</p>
    <section class="card">
      <div class="timeline" id="timeline" role="slider" aria-label="Posizione" tabindex="0" aria-valuemin="1" aria-valuemax="${project.bars}">
        <div class="bar big"><div id="progress" class="bar-fill"></div></div>
      </div>
      <div class="times muted small"><span id="pos">Battuta 1</span><span id="chord"></span><span>${formatDuration(durationSeconds(project.bars, project.bpm))}</span></div>
      <div class="transport">
        <button id="restart" aria-label="Dall’inizio">⏮</button>
        <button id="back" aria-label="Battuta precedente">⏪</button>
        <button id="play" class="play" data-play aria-label="Riproduci">▶</button>
        <button id="fwd" aria-label="Battuta successiva">⏩</button>
      </div>
    </section>
    <section class="card">
      <h2>Parti</h2>
      <div class="chips">
        ${(['melody', 'chords', 'bass', 'drums'] as PartId[])
          .map((p) => `<button aria-pressed="${project.mix[p].on}" data-quick="${p}" class="toggle-chip">${PART_NAMES[p]}</button>`)
          .join('')}
      </div>
    </section>
    <div class="actions">
      <button class="secondary" id="regen">↻ Rigenera melodia</button>
      <button class="secondary" id="undo" ${project.previousSeeds.length ? '' : 'disabled'}>↶ Melodia precedente</button>
    </div>
    <div class="actions">
      <button class="secondary" data-goto="params">Modifica parametri</button>
      <button class="secondary" data-goto="mix">Strumenti e mix</button>
    </div>
    <p class="muted small center">Editor delle note ed esportazione arriveranno nelle prossime fasi.</p>`);

  $('#play', page).addEventListener('click', togglePlay);
  $('#restart', page).addEventListener('click', () => engine.seek(0));
  $('#back', page).addEventListener('click', () => engine.seek(engine.position - 1));
  $('#fwd', page).addEventListener('click', () => engine.seek(engine.position + 1));
  const timeline = $('#timeline', page);
  timeline.addEventListener('click', (e) => {
    const r = timeline.getBoundingClientRect();
    engine.seek(((e.clientX - r.left) / r.width) * project.bars);
  });
  timeline.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') engine.seek(engine.position + 1);
    if (e.key === 'ArrowLeft') engine.seek(engine.position - 1);
  });
  for (const b of $$('[data-quick]', page))
    b.addEventListener('click', () => {
      const p = b.dataset.quick as PartId;
      project.mix[p].on = !project.mix[p].on;
      engine.setMute(p, !project.mix[p].on);
      b.setAttribute('aria-pressed', String(project.mix[p].on));
      saveProject(project);
    });
  $('#regen', page).addEventListener('click', () => {
    regenerate();
    render();
  });
  $('#undo', page).addEventListener('click', () => {
    undoRegenerate();
    render();
  });
  for (const b of $$('[data-goto]', page)) b.addEventListener('click', () => go(b.dataset.goto as Screen));
  return page;
}

const SCREENS: Record<Screen, () => HTMLElement> = {
  home: homeScreen,
  params: paramsScreen,
  rules: rulesScreen,
  mix: mixScreen,
  player: playerScreen,
};

// --------------------------------------------------- live position display

function currentChord(bar: number): string {
  try {
    const chords = parseProgression(project.progression);
    return chords[bar % chords.length].symbol;
  } catch {
    return '';
  }
}

function refreshPlayer() {
  const playing = engine.playing;
  for (const b of $$<HTMLButtonElement>('[data-play]')) {
    const text = playing ? '❚❚' : '▶';
    if (b.disabled || b.textContent === text) continue;
    b.textContent = text;
    b.setAttribute('aria-label', playing ? 'Pausa' : 'Riproduci');
  }
}

function tick() {
  const pos = Math.min(engine.position, project.bars);
  const pct = `${(pos / project.bars) * 100}%`;
  const bar = Math.floor(pos);
  const progress = $('#progress');
  if (progress) {
    progress.style.width = pct;
    $('#pos').textContent = `Battuta ${bar + 1} / ${project.bars}`;
    $('#chord').textContent = currentChord(bar);
    $('#timeline').setAttribute('aria-valuenow', String(bar + 1));
  }
  $('#mini-progress').style.width = pct;
  $('#mini-title').textContent = `${project.name} · battuta ${bar + 1}/${project.bars} · ${currentChord(bar)}`;
  refreshPlayer(); // the transport starts a few ms after the tap
  requestAnimationFrame(tick);
}

$('#mini-play').dataset.play = '';
$('#mini-play').addEventListener('click', togglePlay);
updateSong(false);
render();
tick();
