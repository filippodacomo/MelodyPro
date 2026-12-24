// Pure music logic: no audio here, so it can be unit-tested.

export type PartId = 'drums' | 'bass' | 'chords';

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

/** Parses symbols like C, F#m, Bb7, Ebmaj7, Am7, Bdim, Dsus4, E5. */
export function parseChord(symbol: string): Chord {
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(symbol.trim());
  if (!match) throw new Error(`Accordo non riconosciuto: "${symbol}"`);
  const [, letter, accidental, rest] = match;
  const intervals = QUALITIES[rest];
  if (!intervals) throw new Error(`Tipo di accordo non supportato: "${symbol}"`);
  let root = LETTERS[letter.toUpperCase()];
  if (accidental === '#') root += 1;
  if (accidental === 'b') root -= 1;
  return { symbol: symbol.trim(), root: (root + 12) % 12, intervals };
}

/** "C G | Am F" -> one chord per bar. Bars are separated by spaces or "|". */
export function parseProgression(text: string): Chord[] {
  const symbols = text.split(/[\s|,]+/).filter(Boolean);
  if (symbols.length === 0) throw new Error('Inserisci almeno un accordo');
  return symbols.map(parseChord);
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

export function buildArrangement(chords: Chord[]): NoteEvent[] {
  const events: NoteEvent[] = [];
  chords.forEach((chord, bar) => {
    const start = bar * STEPS_PER_BAR;

    // Chords: two half-note strums per bar.
    const voicing = voiceChord(chord);
    events.push({ part: 'chords', step: start, notes: voicing, length: 4, velocity: 0.7 });
    events.push({ part: 'chords', step: start + 4, notes: voicing, length: 4, velocity: 0.55 });

    // Bass: driving eighth notes on the root, fifth on the "and" of 4.
    const root = midi(chord.root, 1) + (chord.root > 4 ? 0 : 12);
    const fifth = root + (chord.intervals.includes(7) ? 7 : chord.intervals[chord.intervals.length - 1]);
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const note = s === 7 ? fifth : root;
      events.push({ part: 'bass', step: start + s, notes: [note], length: 1, velocity: s % 2 === 0 ? 0.9 : 0.65 });
    }

    // Drums: rock beat. Kick on 1 and 3 (+ the "and" of 3), snare on 2 and 4, hats on every eighth.
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      // Open the hi-hat on the last eighth of every 4th bar; crash on the first beat of every 4 bars.
      const hits: DrumHit[] = [bar % 4 === 3 && s === 7 ? 'openHat' : 'hat'];
      if (s === 0 && bar % 4 === 0) hits.push('crash');
      if (s === 0 || s === 4 || s === 5) hits.push('kick');
      if (s === 2 || s === 6) hits.push('snare');
      events.push({ part: 'drums', step: start + s, notes: hits, length: 1, velocity: s % 2 === 0 ? 0.9 : 0.6 });
    }
  });
  return events;
}

/** Song length in seconds for a number of bars in 4/4. */
export function durationSeconds(bars: number, bpm: number): number {
  return (bars * 4 * 60) / bpm;
}
