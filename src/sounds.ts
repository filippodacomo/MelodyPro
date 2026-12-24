export type Sound = 'acoustic' | 'clean' | 'crunch' | 'distorted' | 'metal' | 'piano';

export const SOUNDS: { id: Sound; label: string; hint: string }[] = [
  { id: 'acoustic', label: 'Chitarra acustica', hint: 'Corde in acciaio, accordi pieni' },
  { id: 'clean', label: 'Elettrica pulita', hint: 'Suono clean con un leggero chorus' },
  { id: 'crunch', label: 'Elettrica saturata', hint: 'Crunch: amplificatore spinto' },
  { id: 'distorted', label: 'Elettrica distorta', hint: 'Power chord, rock duro' },
  { id: 'metal', label: 'Metal', hint: 'Alta distorsione, power chord stoppati' },
  { id: 'piano', label: 'Pianoforte', hint: 'Pianoforte acustico' },
];

/** Distorted sounds play power chords (root, fifth, octave), as a guitarist would. */
export function playsPowerChords(sound: Sound): boolean {
  return sound === 'distorted' || sound === 'metal';
}
