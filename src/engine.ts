// Audio engine: plays the song with recorded samples of real instruments.
import * as Tone from 'tone';
import { STEPS_PER_BAR, type DrumHit, type NoteEvent, type PartId } from './music';
import type { Sound } from './sounds';

const BASE = `${import.meta.env.BASE_URL}samples/`;

const SAMPLE_SETS = {
  electric: { dir: 'guitar', notes: ['E2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5'] },
  acoustic: { dir: 'acoustic', notes: ['E2', 'G2', 'As2', 'Cs3', 'E3', 'G3', 'As3', 'Cs4', 'E4', 'G4', 'As4', 'Cs5'] },
  piano: { dir: 'piano', notes: ['2', '3', '4', '5'].flatMap((o) => ['C', 'Ds', 'Fs', 'A'].map((n) => n + o)) },
  bass: { dir: 'bass', notes: ['E1', 'G1', 'As1', 'Cs2', 'E2', 'G2', 'As2', 'Cs3', 'E3', 'G3'] },
} as const;
type SampleSet = keyof typeof SAMPLE_SETS;

const DRUM_FILES: Record<DrumHit, string> = {
  kick: 'drum_heavy_kick.mp3',
  snare: 'drum_snare_hard.mp3',
  hat: 'drum_cymbal_closed.mp3',
  openHat: 'drum_cymbal_open.mp3',
  crash: 'drum_cymbal_hard.mp3',
};

/** Loads each sample file once; samplers share the decoded audio. */
function loadBuffers(set: SampleSet): Promise<Record<string, Tone.ToneAudioBuffer>> {
  const { dir, notes } = SAMPLE_SETS[set];
  return Promise.all(
    notes.map(
      (n) =>
        new Promise<[string, Tone.ToneAudioBuffer]>((resolve, reject) => {
          const buffer = new Tone.ToneAudioBuffer(`${BASE}${dir}/${n}.mp3`, () => resolve([n.replace('s', '#'), buffer]), reject);
        }),
    ),
  ).then(Object.fromEntries);
}

type Buffers = Record<SampleSet, Record<string, Tone.ToneAudioBuffer>>;

/**
 * One instrument slot (chords or melody) that can switch between sounds:
 * acoustic, clean electric, crunch, distorted, metal and piano.
 * The electric guitar goes through a different amp chain for each sound.
 */
class Rig {
  private samplers: Record<'electric' | 'acoustic' | 'piano', Tone.Sampler>;
  private routes = {} as Record<Sound, Tone.Gain>;
  sound: Sound = 'clean';

  constructor(buffers: Buffers, out: Tone.ToneAudioNode) {
    const sampler = (set: 'electric' | 'acoustic' | 'piano', release: number) =>
      new Tone.Sampler({ urls: buffers[set], release });
    this.samplers = { electric: sampler('electric', 0.6), acoustic: sampler('acoustic', 0.9), piano: sampler('piano', 1) };

    const route = (sound: Sound, ...chain: Tone.ToneAudioNode[]) => {
      const gate = new Tone.Gain(0);
      gate.chain(...chain, out);
      this.routes[sound] = gate;
    };
    route('acoustic', new Tone.Gain(1.1));
    route('piano', new Tone.Gain(1));
    route('clean', new Tone.Chorus({ frequency: 1.2, depth: 0.35, wet: 0.25 }).start(), new Tone.Gain(1));
    route(
      'crunch',
      new Tone.Gain(2),
      new Tone.Distortion({ distortion: 0.45, oversample: '4x' }),
      new Tone.Filter(4200, 'lowpass'),
      new Tone.Gain(0.45),
    );
    route(
      'distorted',
      new Tone.Gain(4),
      new Tone.Distortion({ distortion: 0.85, oversample: '4x' }),
      new Tone.EQ3({ low: 2, mid: -2, high: -3 }),
      new Tone.Filter(5000, 'lowpass'),
      new Tone.Gain(0.3),
    );
    route(
      'metal',
      new Tone.Filter(110, 'highpass'),
      new Tone.Gain(8),
      new Tone.Distortion({ distortion: 1, oversample: '4x' }),
      new Tone.EQ3({ low: 5, mid: -7, high: 1 }),
      new Tone.Filter(6500, 'lowpass'),
      new Tone.Gain(0.25),
    );

    this.samplers.acoustic.connect(this.routes.acoustic);
    this.samplers.piano.connect(this.routes.piano);
    for (const s of ['clean', 'crunch', 'distorted', 'metal'] as const) this.samplers.electric.connect(this.routes[s]);
    this.setSound(this.sound);
  }

  setSound(sound: Sound) {
    this.sound = sound;
    for (const [s, gate] of Object.entries(this.routes)) gate.gain.rampTo(s === sound ? 1 : 0, 0.05);
  }

  play(notes: string[], duration: number, time: number, velocity: number, strum: boolean) {
    const sampler =
      this.sound === 'piano' ? this.samplers.piano : this.sound === 'acoustic' ? this.samplers.acoustic : this.samplers.electric;
    if (strum && this.sound !== 'piano') {
      // Pick across the strings, low to high, a few milliseconds apart.
      notes.forEach((n, i) => sampler.triggerAttackRelease(n, duration, time + i * 0.016, velocity));
    } else {
      sampler.triggerAttackRelease(notes, duration, time, velocity);
    }
  }
}

export class Engine {
  private channels: Record<PartId, Tone.Channel>;
  private chords!: Rig;
  private melody!: Rig;
  private bass!: Tone.Sampler;
  private drums!: Tone.Players;
  private part: Tone.Part<NoteEvent> | null = null;
  private loaded: Promise<void> | null = null;
  private pending: { chords: Sound; melody: Sound } = { chords: 'clean', melody: 'piano' };
  bars = 0;

  constructor() {
    // A short room reverb and a limiter, so the parts sound like one band.
    const limiter = new Tone.Limiter(-1).toDestination();
    const reverb = new Tone.Reverb({ decay: 1.6, wet: 0.18 }).connect(limiter);
    const bus = new Tone.Compressor({ threshold: -18, ratio: 3 }).connect(reverb);
    this.channels = {
      melody: new Tone.Channel({ volume: -8 }).connect(bus),
      chords: new Tone.Channel({ volume: -10 }).connect(bus),
      bass: new Tone.Channel({ volume: -6 }).connect(bus),
      drums: new Tone.Channel({ volume: -4 }).connect(bus),
    };
  }

  /** Downloads every sample once. Resolves when all instruments can play. */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      const [electric, acoustic, piano, bass] = await Promise.all(
        (['electric', 'acoustic', 'piano', 'bass'] as const).map(loadBuffers),
      );
      const buffers: Buffers = { electric, acoustic, piano, bass };
      this.chords = new Rig(buffers, this.channels.chords);
      this.melody = new Rig(buffers, this.channels.melody);
      this.chords.setSound(this.pending.chords);
      this.melody.setSound(this.pending.melody);
      this.bass = new Tone.Sampler({ urls: bass, release: 0.3 }).connect(this.channels.bass);
      this.drums = new Tone.Players(
        Object.fromEntries(Object.entries(DRUM_FILES).map(([k, f]) => [k, `${BASE}drums/${f}`])),
      ).connect(this.channels.drums);
      await Tone.loaded();
    })();
    return this.loaded;
  }

  setSound(part: 'chords' | 'melody', sound: Sound) {
    this.pending[part] = sound;
    this[part]?.setSound(sound);
  }

  setSong(events: NoteEvent[], bars: number, bpm: number, swing: number) {
    const transport = Tone.getTransport();
    this.part?.dispose();
    this.bars = bars;
    transport.bpm.value = bpm;
    transport.swing = swing;
    transport.swingSubdivision = '8n';
    transport.loop = true;
    transport.loopStart = 0;
    transport.loopEnd = `${bars}m`;
    const timed = events.map((e) => ({ ...e, time: stepToTime(e.step) }));
    this.part = new Tone.Part<NoteEvent>((time, e) => this.play(time, e), timed).start(0);
  }

  private play(time: number, e: NoteEvent) {
    const eighth = Tone.Time('8n').toSeconds();
    if (e.part === 'drums') {
      for (const hit of e.notes as DrumHit[]) {
        const player = this.drums.player(hit);
        player.volume.value = hit === 'hat' ? Tone.gainToDb(e.velocity * 0.5) : 0;
        if (hit === 'hat' || hit === 'openHat') this.drums.player(hit === 'hat' ? 'openHat' : 'hat').stop(time); // choke
        player.start(time);
      }
      return;
    }
    const names = (e.notes as number[]).map((n) => Tone.Frequency(n, 'midi').toNote());
    const duration = e.length * eighth * 0.95;
    if (e.part === 'bass') this.bass.triggerAttackRelease(names[0], duration, time, e.velocity);
    else if (e.part === 'chords') this.chords.play(names, duration, time, e.velocity, names.length > 1);
    else this.melody.play(names, duration, time, e.velocity, false);
  }

  async start(fromBar = 0) {
    await Tone.start(); // must run inside a tap/click (iOS rule)
    const transport = Tone.getTransport();
    transport.position = `${fromBar}:0:0`;
    transport.start('+0.05');
  }

  pause() {
    Tone.getTransport().pause();
  }

  stop() {
    Tone.getTransport().stop();
  }

  get playing() {
    return Tone.getTransport().state === 'started';
  }

  /** Current position in bars, with fraction (0-based). */
  get position() {
    const [bars, beats, sixteenths] = String(Tone.getTransport().position).split(':').map(Number);
    return bars + beats / 4 + sixteenths / 16;
  }

  seek(bar: number) {
    Tone.getTransport().position = `${Math.max(0, Math.min(this.bars - 1, Math.floor(bar)))}:0:0`;
  }

  setVolume(part: PartId, db: number) {
    this.channels[part].volume.rampTo(db, 0.05);
  }

  setMute(part: PartId, muted: boolean) {
    this.channels[part].mute = muted;
  }

  setBpm(bpm: number) {
    Tone.getTransport().bpm.rampTo(bpm, 0.1);
  }

  setSwing(amount: number) {
    Tone.getTransport().swing = amount;
  }
}

function stepToTime(step: number): string {
  const bar = Math.floor(step / STEPS_PER_BAR);
  const inBar = step % STEPS_PER_BAR;
  const whole = Math.floor(inBar);
  // Eighths may be fractional (e.g. palm-muted chugs); sixteenths carry the rest.
  return `${bar}:${Math.floor(whole / 2)}:${(whole % 2) * 2 + (inBar - whole) * 2}`;
}
