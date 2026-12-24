import { describe, expect, it } from 'vitest';
import { buildArrangement, durationSeconds, parseChord, parseProgression, voiceChord, STEPS_PER_BAR } from './music';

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

describe('voiceChord', () => {
  it('keeps every chord tone of the chord', () => {
    for (const s of ['C', 'G', 'Am', 'F#m7', 'Bbmaj7']) {
      const chord = parseChord(s);
      const pcs = voiceChord(chord).map((n) => n % 12).sort();
      const expected = chord.intervals.map((i) => (chord.root + i) % 12).sort();
      expect(pcs).toEqual(expected);
    }
  });
});

describe('buildArrangement', () => {
  const chords = parseProgression('C G Am F');
  const events = buildArrangement(chords);

  it('fills every bar for every part', () => {
    for (const part of ['drums', 'bass', 'chords'] as const) {
      const bars = new Set(events.filter((e) => e.part === part).map((e) => Math.floor(e.step / STEPS_PER_BAR)));
      expect([...bars].sort()).toEqual([0, 1, 2, 3]);
    }
  });

  it('plays the chord root in the bass on the downbeat of each bar', () => {
    chords.forEach((chord, bar) => {
      const downbeat = events.find((e) => e.part === 'bass' && e.step === bar * STEPS_PER_BAR)!;
      expect((downbeat.notes[0] as number) % 12).toBe(chord.root);
    });
  });

  it('keeps the bass in a playable bass range', () => {
    for (const e of events.filter((e) => e.part === 'bass')) {
      const n = e.notes[0] as number;
      expect(n).toBeGreaterThanOrEqual(28); // E1
      expect(n).toBeLessThanOrEqual(50);
    }
  });
});

describe('durationSeconds', () => {
  it('computes 4/4 length', () => {
    expect(durationSeconds(4, 120)).toBe(8);
  });
});
