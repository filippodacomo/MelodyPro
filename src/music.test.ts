import { describe, expect, it } from 'vitest';
import {
  buildAccompaniment,
  chordInKey,
  chordPitchClasses,
  diatonicChords,
  durationSeconds,
  expandProgression,
  formatDuration,
  generateMelody,
  parseChord,
  parseProgression,
  RULE_PRESETS,
  scalePitchClasses,
  STEPS_PER_BAR,
  voiceChord,
  type Style,
} from './music';

describe('parseChord', () => {
  it('reads roots, accidentals and qualities', () => {
    expect(parseChord('C')).toMatchObject({ root: 0, intervals: [0, 4, 7] });
    expect(parseChord('F#m')).toMatchObject({ root: 6, intervals: [0, 3, 7] });
    expect(parseChord('Bb7')).toMatchObject({ root: 10, intervals: [0, 4, 7, 10] });
    expect(parseChord('Cb')).toMatchObject({ root: 11 });
    expect(parseChord('E5')).toMatchObject({ root: 4, intervals: [0, 7] });
  });

  it('rejects unknown chords with a readable message', () => {
    expect(() => parseChord('H')).toThrow(/non riconosciuto/);
    expect(() => parseChord('Cxyz')).toThrow(/non supportato/);
  });
});

describe('parseProgression', () => {
  it('accepts spaces, commas and bar lines', () => {
    expect(parseProgression('C G | Am, F').map((c) => c.symbol)).toEqual(['C', 'G', 'Am', 'F']);
  });
  it('rejects an empty progression', () => {
    expect(() => parseProgression('  ')).toThrow();
  });
});

describe('keys', () => {
  it('lists the diatonic chords of major and minor keys', () => {
    expect(diatonicChords(0, 'major')).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
    expect(diatonicChords(9, 'minor')).toEqual(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']);
  });
  it('flags chords outside the key without rejecting them', () => {
    expect(chordInKey(parseChord('F'), 0, 'major')).toBe(true);
    expect(chordInKey(parseChord('Bb'), 0, 'major')).toBe(false);
  });
});

describe('voiceChord', () => {
  it('keeps every chord tone of the chord', () => {
    for (const s of ['C', 'G', 'Am', 'F#m7', 'Bbmaj7']) {
      const chord = parseChord(s);
      expect(voiceChord(chord).map((n) => n % 12).sort()).toEqual(chordPitchClasses(chord).sort());
    }
  });
});

describe('accompaniment', () => {
  const chords = expandProgression(parseProgression('C G Am F'), 8);
  for (const style of ['rock', 'pop', 'blues', 'jazz'] as Style[]) {
    it(`${style}: fills every bar for every part, bass in range`, () => {
      const events = buildAccompaniment(chords, style);
      for (const part of ['drums', 'bass', 'chords'] as const) {
        const bars = new Set(events.filter((e) => e.part === part).map((e) => Math.floor(e.step / STEPS_PER_BAR)));
        expect(bars.size).toBe(8);
      }
      for (const e of events.filter((e) => e.part === 'bass')) {
        expect(e.notes[0] as number).toBeGreaterThanOrEqual(27);
        expect(e.notes[0] as number).toBeLessThanOrEqual(52);
      }
    });
  }
  it('plays the chord root in the bass on every downbeat', () => {
    const events = buildAccompaniment(chords, 'rock');
    chords.forEach((chord, bar) => {
      const e = events.find((e) => e.part === 'bass' && e.step === bar * STEPS_PER_BAR)!;
      expect((e.notes[0] as number) % 12).toBe(chord.root);
    });
  });
  it('power chords are root, fifth and octave in the guitar range', () => {
    const events = buildAccompaniment(chords, 'rock', 'chug').filter((e) => e.part === 'chords');
    expect(events.length).toBe(8 * 8);
    for (const e of events) {
      const [r, f, o] = e.notes as number[];
      expect([f - r, o - r]).toEqual([7, 12]);
      expect(r).toBeGreaterThanOrEqual(40);
      expect(r).toBeLessThanOrEqual(51);
    }
  });
  it('expands the progression to the song length', () => {
    expect(expandProgression(parseProgression('C G'), 5).map((c) => c.symbol)).toEqual(['C', 'G', 'C', 'G', 'C']);
  });
});

describe('generateMelody', () => {
  const chords = expandProgression(parseProgression('C G Am F'), 16);
  const base = { chords, tonic: 0, mode: 'major' as const, rules: RULE_PRESETS.equilibrata, seed: 42 };

  it('is repeatable with the same seed and changes with another seed', () => {
    expect(generateMelody(base)).toEqual(generateMelody(base));
    expect(generateMelody(base)).not.toEqual(generateMelody({ ...base, seed: 43 }));
  });

  it('uses only notes of the key or of the chord, inside the range', () => {
    const scale = scalePitchClasses(0, 'major');
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const e of generateMelody({ ...base, seed, rules: RULE_PRESETS.movimentata })) {
        const n = e.notes[0] as number;
        expect(scale.includes(n % 12)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(55);
        expect(n).toBeLessThanOrEqual(84);
      }
    }
  });

  it('ends on the tonic', () => {
    const notes = generateMelody({ ...base, chords: expandProgression(parseProgression('F G C'), 6) });
    expect((notes[notes.length - 1].notes[0] as number) % 12).toBe(0);
  });

  it('density changes the number of notes', () => {
    const count = (density: number) =>
      [1, 2, 3].reduce((sum, seed) => sum + generateMelody({ ...base, seed, rules: { ...base.rules, density } }).length, 0);
    expect(count(90)).toBeGreaterThan(count(10) * 2);
  });

  it('chord-tone preference puts more chord notes on strong beats', () => {
    const ratio = (chordTones: number) => {
      let hits = 0;
      let total = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        for (const e of generateMelody({ ...base, seed, rules: { ...base.rules, chordTones, anticipation: 0 } })) {
          const chord = chords[Math.floor(e.step / STEPS_PER_BAR)];
          total++;
          if (chordPitchClasses(chord).includes((e.notes[0] as number) % 12)) hits++;
        }
      }
      return hits / total;
    };
    expect(ratio(95)).toBeGreaterThan(ratio(5) + 0.2);
  });

  it('notes never overlap', () => {
    const notes = generateMelody(base);
    for (let i = 1; i < notes.length; i++) expect(notes[i - 1].step + notes[i - 1].length).toBeLessThanOrEqual(notes[i].step);
  });
});

describe('time', () => {
  it('computes 4/4 length and formats it', () => {
    expect(durationSeconds(4, 120)).toBe(8);
    expect(formatDuration(95)).toBe('1:35');
  });
});
