// Pure music logic: no audio here, so it can be unit-tested.

export type PartId = 'melody' | 'chords' | 'bass' | 'drums';
export type Style = 'rock' | 'pop' | 'blues' | 'jazz';
export type Mode = 'major' | 'minor';

export interface Chord {
  symbol: string;
  root: number; // pitch class 0..11 (C = 0)
  intervals: number[]; // semitones above the root
}

/** One scheduled event. `step` counts eighth notes from the start of the song. */
export interface NoteEvent {
  part: PartId;
  step: number;
  /** MIDI notes for pitched parts, drum names for drums. */
  notes: (number | DrumHit)[];
  /** Duration in eighth notes. */
  length: number;
  velocity: number;
}

export type DrumHit = 'kick' | 'snare' | 'hat' | 'openHat' | 'crash';

export const STEPS_PER_BAR = 8; // 4/4 in eighth notes

export const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const LETTER_NAMES_SHARP = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '5': [0, 7],
};

export const SCALES: Record<Mode, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

/** Parses symbols like C, F#m, Bb7, Ebmaj7, Am7, Bdim, Dsus4, E5. */
export function parseChord(symbol: string): Chord {
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(symbol.trim());
  if (!match) throw new Error(`Accordo non riconosciuto: "${symbol}". Usa la notazione inglese, es. C, Am, G7`);
  const [, letter, accidental, rest] = match;
  const intervals = QUALITIES[rest];
  if (!intervals) throw new Error(`Tipo di accordo non supportato: "${symbol}"`);
  let root = LETTERS[letter.toUpperCase()];
  if (accidental === '#') root += 1;
  if (accidental === 'b') root -= 1;
  return { symbol: symbol.trim(), root: (root + 12) % 12, intervals };
}

/** "C G | Am F" -> one chord per bar. Bars are separated by spaces, commas or "|". */
export function parseProgression(text: string): Chord[] {
  const symbols = text.split(/[\s|,]+/).filter(Boolean);
  if (symbols.length === 0) throw new Error('Inserisci almeno un accordo');
  return symbols.map(parseChord);
}

export function scalePitchClasses(tonic: number, mode: Mode): number[] {
  return SCALES[mode].map((i) => (tonic + i) % 12);
}

export function chordPitchClasses(chord: Chord): number[] {
  return chord.intervals.map((i) => (chord.root + i) % 12);
}

/** True if every note of the chord belongs to the key. Out-of-key chords stay allowed. */
export function chordInKey(chord: Chord, tonic: number, mode: Mode): boolean {
  const scale = scalePitchClasses(tonic, mode);
  return chordPitchClasses(chord).every((pc) => scale.includes(pc));
}

/** The seven chords built on the degrees of the key, e.g. C Dm Em F G Am Bdim. */
export function diatonicChords(tonic: number, mode: Mode): string[] {
  const scale = scalePitchClasses(tonic, mode);
  return scale.map((root, i) => {
    const third = (scale[(i + 2) % 7] - root + 12) % 12;
    const fifth = (scale[(i + 4) % 7] - root + 12) % 12;
    const suffix = fifth === 6 ? 'dim' : third === 3 ? 'm' : '';
    return LETTER_NAMES_SHARP[root] + suffix;
  });
}

/** MIDI note of a pitch class in a given octave (C4 = 60). */
export function midi(pitchClass: number, octave: number): number {
  return 12 * (octave + 1) + pitchClass;
}

/** Close-position voicing kept around middle C so chord changes stay smooth. */
export function voiceChord(chord: Chord): number[] {
  const base = midi(chord.root, 3);
  return chord.intervals
    .map((i) => base + i)
    .map((n) => (n < 55 ? n + 12 : n)) // keep the voicing between G3 and ~G4
    .sort((a, b) => a - b);
}

/** Small deterministic random generator, so the same seed always gives the same melody. */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- melody

export interface MelodyRules {
  /** 0..100: how many notes per bar. */
  density: number;
  /** 0..100: preference for notes of the current chord over other notes of the scale. */
  chordTones: number;
  /** 0..100: preference for moving by small steps instead of leaps. */
  smoothness: number;
  /** 0..100: chance to anticipate the next chord on the last eighth of a bar. */
  anticipation: number;
  /** Melody range. */
  range: 'stretta' | 'media' | 'ampia';
}

export const RULE_PRESETS: Record<'calma' | 'equilibrata' | 'movimentata', MelodyRules> = {
  calma: { density: 25, chordTones: 85, smoothness: 85, anticipation: 10, range: 'stretta' },
  equilibrata: { density: 50, chordTones: 65, smoothness: 65, anticipation: 30, range: 'media' },
  movimentata: { density: 80, chordTones: 45, smoothness: 40, anticipation: 50, range: 'ampia' },
};

const RANGES = { stretta: [62, 74], media: [60, 79], ampia: [55, 84] } as const;

export interface MelodyInput {
  chords: Chord[]; // one per bar, already expanded to the song length
  tonic: number;
  mode: Mode;
  rules: MelodyRules;
  seed: number;
}

export function generateMelody({ chords, tonic, mode, rules, seed }: MelodyInput): NoteEvent[] {
  const random = rng(seed);
  const [low, high] = RANGES[rules.range];
  const scale = scalePitchClasses(tonic, mode);
  const density = rules.density / 100;
  const chordWeight = 0.15 + (rules.chordTones / 100) * 0.85;
  const leapPenalty = 0.6 + (rules.smoothness / 100) * 3; // bigger = prefers steps

  // Every note of the scale, plus chord tones (so out-of-key chords still sound right).
  const pitchesFor = (chord: Chord) => {
    const allowed = new Set([...scale, ...chordPitchClasses(chord)]);
    const out: number[] = [];
    for (let n = low; n <= high; n++) if (allowed.has(n % 12)) out.push(n);
    return out;
  };

  const onsets: { step: number; pitch: number; velocity: number }[] = [];
  let previous = Math.round((low + high) / 2);
  const totalSteps = chords.length * STEPS_PER_BAR;

  for (let step = 0; step < totalSteps; step++) {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const pos = step % STEPS_PER_BAR;
    const isLastBar = bar === chords.length - 1;
    const strong = pos === 0 || pos === 4;
    const medium = pos === 2 || pos === 6;

    // Ending: one long note on the first beat of the last bar, then silence.
    if (isLastBar && pos > 0) continue;

    let chance = strong ? 0.25 + density * 0.75 : medium ? density * 0.8 : density * 0.45;
    if (step === 0 || (isLastBar && pos === 0)) chance = 1;
    if (random() >= chance) continue;

    const anticipate = pos === 7 && bar + 1 < chords.length && random() < rules.anticipation / 100;
    const chord = anticipate ? chords[bar + 1] : chords[bar];
    const tones = chordPitchClasses(chord);
    let candidates = pitchesFor(chord);

    if (isLastBar && pos === 0) {
      // Close on the tonic if the chord allows it, otherwise on the chord root.
      const target = tones.includes(tonic) ? tonic : chord.root;
      candidates = candidates.filter((n) => n % 12 === target);
    }

    const weights = candidates.map((n) => {
      const isChordTone = tones.includes(n % 12);
      let w = isChordTone ? chordWeight * (strong ? 2 : 1) : 1 - chordWeight;
      if (!scale.includes(n % 12) && !isChordTone) w = 0;
      const leap = Math.abs(n - previous);
      w *= Math.exp(-leap / (12 / leapPenalty));
      if (leap === 0) w *= 0.5; // avoid too many repeated notes
      return w;
    });
    const pitch = pick(candidates, weights, random);
    onsets.push({ step, pitch, velocity: strong ? 0.85 : 0.68 });
    previous = pitch;
  }

  return onsets.map((o, i) => {
    const next = i + 1 < onsets.length ? onsets[i + 1].step : totalSteps;
    const bar = Math.floor(o.step / STEPS_PER_BAR);
    const length = bar === chords.length - 1 ? STEPS_PER_BAR : Math.min(next - o.step, 4);
    return { part: 'melody' as const, step: o.step, notes: [o.pitch], length, velocity: o.velocity };
  });
}

function pick(items: number[], weights: number[], random: () => number): number {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(random() * items.length)];
  let r = random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// ---------------------------------------------------------- accompaniment

export const STYLE_DEFAULTS: Record<Style, { bpm: number; swing: number; label: string }> = {
  rock: { bpm: 110, swing: 0, label: 'Rock' },
  pop: { bpm: 100, swing: 0, label: 'Pop' },
  blues: { bpm: 90, swing: 60, label: 'Blues' },
  jazz: { bpm: 130, swing: 55, label: 'Jazz' },
};

/** Repeats the progression until it fills the requested number of bars. */
export function expandProgression(chords: Chord[], bars: number): Chord[] {
  return Array.from({ length: bars }, (_, i) => chords[i % chords.length]);
}

/** Root, fifth and octave in the low register, like a guitarist's power chord. */
export function powerChord(chord: Chord): number[] {
  let root = midi(chord.root, 2); // E2..D#3
  if (root < 40) root += 12;
  return [root, root + 7, root + 12];
}

/** How the chord part is played: strummed chords, power chords, or palm-muted metal chugs. */
export type Comping = 'strum' | 'power' | 'chug';

export function buildAccompaniment(chords: Chord[], style: Style, comping: Comping = 'strum'): NoteEvent[] {
  const events: NoteEvent[] = [];
  chords.forEach((chord, bar) => {
    const start = bar * STEPS_PER_BAR;
    const next = chords[bar + 1] ?? chords[0];
    const root = bassRoot(chord.root);
    const third = root + (chord.intervals.includes(3) ? 3 : chord.intervals.includes(4) ? 4 : 7);
    const fifth = root + (chord.intervals.includes(7) ? 7 : chord.intervals[chord.intervals.length - 1]);
    const bass = (step: number, note: number, length: number, velocity = 0.85) =>
      events.push({ part: 'bass', step: start + step, notes: [note], length, velocity });
    const drums = (step: number, hits: DrumHit[], velocity = 0.9) =>
      events.push({ part: 'drums', step: start + step, notes: hits, length: 1, velocity });
    const crash = bar % 4 === 0;

    // Chords
    const voicing = comping === 'strum' ? voiceChord(chord) : powerChord(chord);
    const comp =
      comping === 'chug'
        ? [[0, 1], [1, 0.5], [2, 0.5], [3, 1], [4, 0.5], [5, 0.5], [6, 0.5], [7, 0.5]]
        : comping === 'power'
          ? [[0, 3], [3, 3], [6, 2]]
          : style === 'jazz'
            ? [[1, 1], [5, 1]]
            : style === 'pop'
              ? [[0, 3], [3, 3], [6, 2]]
              : [[0, 4], [4, 4]];
    for (const [step, length] of comp)
      events.push({ part: 'chords', step: start + step, notes: voicing, length, velocity: step === 0 || step === 3 ? 0.75 : 0.55 });

    // Bass and drums
    if (style === 'rock') {
      for (let s = 0; s < 8; s++) bass(s, s === 7 ? fifth : root, 1, s % 2 ? 0.65 : 0.9);
      for (let s = 0; s < 8; s++) {
        const hits: DrumHit[] = [bar % 4 === 3 && s === 7 ? 'openHat' : 'hat'];
        if (s === 0 && crash) hits.push('crash');
        if (s === 0 || s === 4 || s === 5) hits.push('kick');
        if (s === 2 || s === 6) hits.push('snare');
        drums(s, hits, s % 2 ? 0.6 : 0.9);
      }
    } else if (style === 'pop') {
      [[0, root, 2], [3, root, 1], [4, fifth, 2], [6, root + 12 <= 50 ? root + 12 : root, 2]].forEach(([s, n, l]) =>
        bass(s, n, l),
      );
      for (let s = 0; s < 8; s++) {
        const hits: DrumHit[] = ['hat'];
        if (s === 0 && crash) hits.push('crash');
        if (s === 0 || s === 3 || s === 4) hits.push('kick');
        if (s === 2 || s === 6) hits.push('snare');
        drums(s, hits, s % 2 ? 0.55 : 0.85);
      }
    } else if (style === 'blues') {
      // Boogie bass line: root, third, fifth, sixth.
      [root, third, fifth, root + 9].forEach((n, i) => bass(i * 2, n, 2));
      for (let s = 0; s < 8; s++) {
        const hits: DrumHit[] = ['hat'];
        if (s === 0 && crash) hits.push('crash');
        if (s === 0 || s === 4) hits.push('kick');
        if (s === 2 || s === 6) hits.push('snare');
        drums(s, hits, s % 2 ? 0.5 : 0.85);
      }
    } else {
      // Jazz walking bass: root, third, fifth, then a half step into the next chord.
      const approach = bassRoot(next.root) - 1;
      [root, third, fifth, approach].forEach((n, i) => bass(i * 2, n, 2, 0.8));
      // Ride-like hats with the "and" of 2 and 4, soft kick, hats closing on 2 and 4.
      for (const s of [0, 2, 3, 4, 6, 7]) {
        const hits: DrumHit[] = ['hat'];
        if (s === 0) hits.push('kick');
        if (s === 0 && crash) hits.push('crash');
        drums(s, hits, s === 2 || s === 6 ? 0.85 : 0.55);
      }
    }
  });
  return events;
}

function bassRoot(pc: number): number {
  // Between E1 (28) and D#2 (39), where an electric bass sounds full.
  const n = midi(pc, 1);
  return n < 28 ? n + 12 : n;
}

/** Song length in seconds for a number of bars in 4/4. */
export function durationSeconds(bars: number, bpm: number): number {
  return (bars * 4 * 60) / bpm;
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
