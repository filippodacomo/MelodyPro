// The composition the user is working on, how it is saved, and how it becomes notes.
import {
  buildAccompaniment,
  expandProgression,
  generateMelody,
  parseProgression,
  RULE_PRESETS,
  STYLE_DEFAULTS,
  type MelodyRules,
  type Mode,
  type NoteEvent,
  type PartId,
  type Style,
} from './music';
import { playsPowerChords, type Sound } from './sounds';

export type RulePreset = keyof typeof RULE_PRESETS;

export interface Project {
  version: 1;
  name: string;
  updated: string;
  style: Style;
  tonic: number;
  mode: Mode;
  progression: string;
  bpm: number;
  swing: number; // 0..100
  bars: number;
  rulesMode: 'semplice' | 'avanzata';
  rulePreset: RulePreset;
  rules: MelodyRules;
  melodySeed: number;
  previousSeeds: number[];
  sounds: { chords: Sound; melody: Sound };
  mix: Record<PartId, { on: boolean; volume: number }>;
}

export const BPM_MIN = 40;
export const BPM_MAX = 220;
export const BARS_OPTIONS = [4, 8, 12, 16, 24, 32];

export function newProject(): Project {
  return {
    version: 1,
    name: 'Nuova composizione',
    updated: new Date().toISOString(),
    style: 'rock',
    tonic: 4, // E
    mode: 'major',
    progression: 'E A B A',
    bpm: STYLE_DEFAULTS.rock.bpm,
    swing: STYLE_DEFAULTS.rock.swing,
    bars: 8,
    rulesMode: 'semplice',
    rulePreset: 'equilibrata',
    rules: { ...RULE_PRESETS.equilibrata },
    melodySeed: newSeed(),
    previousSeeds: [],
    sounds: { chords: 'crunch', melody: 'clean' },
    mix: {
      melody: { on: true, volume: -8 },
      chords: { on: true, volume: -10 },
      bass: { on: true, volume: -6 },
      drums: { on: true, volume: -4 },
    },
  };
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

const KEY = 'melodypro.current';

export function saveProject(p: Project) {
  p.updated = new Date().toISOString();
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or blocked: the app keeps working, just without saving */
  }
}

export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Project;
    // Fill in fields added in later versions.
    const base = newProject();
    return { ...base, ...p, rules: { ...base.rules, ...p.rules }, sounds: { ...base.sounds, ...p.sounds }, mix: { ...base.mix, ...p.mix } };
  } catch {
    return null;
  }
}

/** All the notes of the song. Throws a readable error if the chords can't be read. */
export function buildSong(p: Project): NoteEvent[] {
  const chords = expandProgression(parseProgression(p.progression), p.bars);
  const comping = p.sounds.chords === 'metal' ? 'chug' : playsPowerChords(p.sounds.chords) ? 'power' : 'strum';
  return [
    ...buildAccompaniment(chords, p.style, comping),
    ...generateMelody({ chords, tonic: p.tonic, mode: p.mode, rules: p.rules, seed: p.melodySeed }),
  ];
}
