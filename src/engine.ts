// Audio engine: plays the arrangement with recorded samples of real instruments.
import * as Tone from 'tone';
import { buildArrangement, STEPS_PER_BAR, type Chord, type DrumHit, type NoteEvent, type PartId } from './music';

const BASE = `${import.meta.env.BASE_URL}samples/`;

export type ChordInstrument = 'guitar' | 'piano';

const noteUrls = (names: string[]) =>
  Object.fromEntries(names.map((n) => [n.replace('s', '#'), `${n}.mp3`]));

const DRUM_FILES: Record<DrumHit, string> = {
  kick: 'drum_heavy_kick.mp3',
  snare: 'drum_snare_hard.mp3',
  hat: 'drum_cymbal_closed.mp3',
  openHat: 'drum_cymbal_open.mp3',
  crash: 'drum_cymbal_hard.mp3',
};

export class Engine {
  private channels: Record<PartId, Tone.Channel>;
  private bass!: Tone.Sampler;
  private guitar!: Tone.Sampler;
  private piano!: Tone.Sampler;
  private drums!: Tone.Players;
  private part: Tone.Part<NoteEvent> | null = null;
  private loaded: Promise<void> | null = null;
  chordInstrument: ChordInstrument = 'guitar';
  bars = 0;

  constructor() {
    // Gentle bus processing: a short room reverb and a limiter so the mix sounds like one band.
    const limiter = new Tone.Limiter(-1).toDestination();
    const reverb = new Tone.Reverb({ decay: 1.6, wet: 0.18 }).connect(limiter);
    const bus = new Tone.Compressor({ threshold: -18, ratio: 3 }).connect(reverb);
    this.channels = {
      drums: new Tone.Channel({ volume: -4 }).connect(bus),
      bass: new Tone.Channel({ volume: -6 }).connect(bus),
      chords: new Tone.Channel({ volume: -10 }).connect(bus),
    };
  }

  /** Downloads every sample once. Resolves when all instruments can play. */
  load(): Promise<void> {
    this.loaded ??= new Promise<void>((resolve, reject) => {
      this.bass = new Tone.Sampler({
        urls: noteUrls(['E1', 'G1', 'As1', 'Cs2', 'E2', 'G2', 'As2', 'Cs3', 'E3', 'G3']),
        baseUrl: `${BASE}bass/`,
        release: 0.3,
      }).connect(this.channels.bass);
      this.guitar = new Tone.Sampler({
        urls: noteUrls(['E2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5']),
        baseUrl: `${BASE}guitar/`,
        release: 0.8,
      }).connect(this.channels.chords);
      this.piano = new Tone.Sampler({
        urls: noteUrls(['2', '3', '4', '5'].flatMap((o) => ['C', 'Ds', 'Fs', 'A'].map((n) => n + o))),
        baseUrl: `${BASE}piano/`,
        release: 1,
      }).connect(this.channels.chords);
      this.drums = new Tone.Players(
        Object.fromEntries(Object.entries(DRUM_FILES).map(([k, f]) => [k, `${BASE}drums/${f}`])),
      ).connect(this.channels.drums);
      Tone.loaded().then(resolve, reject);
    });
    return this.loaded;
  }

  setArrangement(chords: Chord[], bpm: number, swing: number) {
    const transport = Tone.getTransport();
    this.part?.dispose();
    this.bars = chords.length;
    transport.bpm.value = bpm;
    transport.swing = swing;
    transport.swingSubdivision = '8n';
    transport.loop = true;
    transport.loopStart = 0;
    transport.loopEnd = `${chords.length}m`;

    const events = buildArrangement(chords).map((e) => ({ ...e, time: stepToTime(e.step) }));
    this.part = new Tone.Part<NoteEvent>((time, e) => this.play(time, e), events).start(0);
  }

  private play(time: number, e: NoteEvent) {
    const eighth = Tone.Time('8n').toSeconds();
    if (e.part === 'drums') {
      for (const hit of e.notes as DrumHit[]) {
        const player = this.drums.player(hit);
        // Hats follow the eighth-note accent; other drums play at full level.
        player.volume.value = hit === 'hat' ? Tone.gainToDb(e.velocity * 0.5) : 0;
        if (hit === 'hat' || hit === 'openHat') this.drums.player(hit === 'hat' ? 'openHat' : 'hat').stop(time); // choke
        player.start(time);
      }
      return;
    }
    const names = (e.notes as number[]).map((n) => Tone.Frequency(n, 'midi').toNote());
    if (e.part === 'bass') {
      this.bass.triggerAttackRelease(names[0], e.length * eighth * 0.9, time, e.velocity);
      return;
    }
    if (this.chordInstrument === 'guitar') {
      // Strum: low to high, a few milliseconds apart, like a pick across the strings.
      names.forEach((n, i) => this.guitar.triggerAttackRelease(n, e.length * eighth, time + i * 0.018, e.velocity));
    } else {
      this.piano.triggerAttackRelease(names, e.length * eighth, time, e.velocity * 0.9);
    }
  }

  async start() {
    await Tone.start(); // must run inside a tap/click (iOS rule)
    Tone.getTransport().start('+0.05');
  }

  stop() {
    Tone.getTransport().stop();
  }

  get playing() {
    return Tone.getTransport().state === 'started';
  }

  /** Current position as 1-based bar number. */
  get bar() {
    const [bars] = String(Tone.getTransport().position).split(':');
    return Number(bars) + 1;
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
  return `${bar}:${Math.floor(inBar / 2)}:${(inBar % 2) * 2}`;
}
