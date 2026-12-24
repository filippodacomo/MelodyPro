import './style.css';
import { Engine, type ChordInstrument } from './engine';
import { durationSeconds, parseProgression, type PartId } from './music';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const engine = new Engine();
const progression = $<HTMLInputElement>('progression');
const error = $('error');
const bpm = $<HTMLInputElement>('bpm');
const swing = $<HTMLInputElement>('swing');
const swingOut = $<HTMLOutputElement>('swing-out');
const instrument = $<HTMLSelectElement>('instrument');
const play = $<HTMLButtonElement>('play');
const status = $('status');
const position = $('position');
const lengthInfo = $('length');

const PARTS: { id: PartId; name: string; volume: number }[] = [
  { id: 'drums', name: 'Batteria acustica', volume: -4 },
  { id: 'bass', name: 'Basso elettrico', volume: -6 },
  { id: 'chords', name: 'Accordi', volume: -10 },
];

// Mix: one row per part with on/off and volume.
const mix = $('mix');
for (const p of PARTS) {
  const row = document.createElement('div');
  row.className = 'track';
  row.innerHTML = `
    <span class="name">${p.name}</span>
    <button class="toggle" aria-pressed="true" aria-label="Attiva o silenzia ${p.name}">Attivo</button>
    <input type="range" min="-40" max="0" value="${p.volume}" aria-label="Volume ${p.name}" />`;
  const toggle = row.querySelector('button')!;
  const slider = row.querySelector('input')!;
  toggle.addEventListener('click', () => {
    const on = toggle.getAttribute('aria-pressed') !== 'true';
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = on ? 'Attivo' : 'Silenziato';
    row.classList.toggle('muted', !on);
    engine.setMute(p.id, !on);
  });
  slider.addEventListener('input', () => engine.setVolume(p.id, Number(slider.value)));
  mix.append(row);
}

function clampBpm(): number {
  const value = Math.min(220, Math.max(40, Math.round(Number(bpm.value) || 110)));
  bpm.value = String(value);
  return value;
}

/** Reads the form; shows the error and returns false if the chords can't be used. */
function applySettings(): boolean {
  try {
    const chords = parseProgression(progression.value);
    error.textContent = '';
    const tempo = clampBpm();
    engine.setArrangement(chords, tempo, Number(swing.value) / 100);
    const secs = Math.round(durationSeconds(chords.length, tempo));
    lengthInfo.textContent = `${chords.length} battute in 4/4 · ${secs} s, ripetute in loop`;
    return true;
  } catch (e) {
    error.textContent = (e as Error).message;
    return false;
  }
}

function showPlaying(on: boolean) {
  play.textContent = on ? '■' : '▶';
  play.setAttribute('aria-label', on ? 'Ferma' : 'Riproduci');
  status.textContent = on ? 'In riproduzione' : 'In pausa';
}

play.addEventListener('click', async () => {
  if (engine.playing) {
    engine.stop();
    showPlaying(false);
    return;
  }
  if (!applySettings()) return;
  play.disabled = true;
  status.textContent = 'Carico i suoni…';
  try {
    await engine.load();
    await engine.start();
    showPlaying(true);
  } catch {
    status.textContent = 'Non riesco a caricare i suoni. Controlla la connessione e riprova.';
  } finally {
    play.disabled = false;
  }
});

// Changing chords while playing restarts the loop with the new progression.
progression.addEventListener('change', () => {
  const wasPlaying = engine.playing;
  if (wasPlaying) engine.stop();
  const ok = applySettings();
  if (ok && wasPlaying) engine.start();
  if (!ok && wasPlaying) showPlaying(false);
});

const changeBpm = (delta: number) => {
  bpm.value = String(Number(bpm.value) + delta);
  engine.setBpm(clampBpm());
  applySettingsLabel();
};
$('bpm-down').addEventListener('click', () => changeBpm(-5));
$('bpm-up').addEventListener('click', () => changeBpm(5));
bpm.addEventListener('change', () => {
  engine.setBpm(clampBpm());
  applySettingsLabel();
});

swing.addEventListener('input', () => {
  swingOut.textContent = `${swing.value}%`;
  engine.setSwing(Number(swing.value) / 100);
});

instrument.addEventListener('change', () => {
  engine.chordInstrument = instrument.value as ChordInstrument;
});

function applySettingsLabel() {
  try {
    const bars = parseProgression(progression.value).length;
    lengthInfo.textContent = `${bars} battute in 4/4 · ${Math.round(durationSeconds(bars, clampBpm()))} s, ripetute in loop`;
  } catch {
    /* error already shown */
  }
}

function tick() {
  position.textContent = engine.playing ? `Battuta ${engine.bar} / ${engine.bars}` : 'Battuta – / –';
  requestAnimationFrame(tick);
}

applySettingsLabel();
tick();
