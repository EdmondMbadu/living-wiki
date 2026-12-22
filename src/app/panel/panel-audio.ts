import type { Packet } from '../../../functions/src/panel-model';

type AudioHooks = {
  change: (playing: boolean, words: string, chars: number, turn: number) => void;
  heard: (turn: number) => void;
  failure: (turn: number) => void;
};

// One clock, one gain and one cancellable schedule. Empty buffers aren't
// completion. Both the final packet count and natural playback end are required.
export class PanelPlayer {
  private output?: GainNode;
  private clock?: AudioContext;
  private sources = new Set<AudioBufferSourceNode>();
  private marks: { time: number; chars: number }[] = [];
  private next = 0;
  private starts = 0;
  private begins = false;
  private index = 0;
  private turn = 0;
  private final = false;
  private text = '';
  private chars = 0;
  private timer?: ReturnType<typeof setInterval>;

  get context() {
    return this.clock;
  }
  get active() {
    return this.turn;
  }
  get speaking() {
    return this.begins;
  }
  get script() {
    return this.text;
  }
  constructor(private hooks: AudioHooks) {}
  async unlock() {
    if (!this.clock || this.clock.state === 'closed') {
      const ctx = (this.clock = new AudioContext({ latencyHint: 'interactive' }));
      this.output = ctx.createGain();
      this.output.connect(ctx.destination);
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(this.output);
      silent.start();
    }
    if (this.clock.state !== 'running') await this.clock.resume();
    return this.clock;
  }
  duck(value: boolean) {
    if (!this.output || !this.clock) return;
    this.output.gain.setTargetAtTime(value ? 0.14 : 1, this.clock.currentTime, 0.012);
  }
  packet(p: Packet) {
    const ctx = this.clock;
    if (!ctx || ctx.state !== 'running' || !this.output) return this.failed(p.turn);
    if (this.turn && p.turn !== this.turn) return;
    if (p.index < this.index) return;
    if (this.final || p.index !== this.index) return this.failed(p.turn);
    try {
      this.turn = p.turn;
      const raw = atob(p.pcm);
      if (!raw.length || raw.length % 2 || raw.length > 1600000) return this.failed(p.turn);
      const buf = ctx.createBuffer(1, raw.length / 2, 16000);
      const samples = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const v = raw.charCodeAt(i * 2) + (raw.charCodeAt(i * 2 + 1) << 8);
        samples[i] = (v >= 32768 ? v - 65536 : v) / 32768;
      }
      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.connect(this.output);
      const time = Math.max(ctx.currentTime + (this.index ? 0.006 : 0.075), this.next);
      if (time - ctx.currentTime + buf.duration > 44) return this.failed(p.turn);
      if (!this.index++) {
        this.starts = time;
        this.timer = setInterval(() => this.update(), 40);
      }
      for (const [end, chars] of p.marks)
        this.marks.push({ time: time + end, chars: this.text.length + chars });
      this.text += p.part;
      this.next = time + buf.duration;
      this.sources.add(source);
      source.onended = () => {
        if (!this.sources.delete(source)) return;
        source.disconnect();
        this.finish();
      };
      source.start(time);
    } catch {
      this.failed(p.turn);
    }
  }
  drain(turn: number, count: number) {
    if (turn !== this.turn || count !== this.index) return this.failed(turn);
    this.final = true;
    this.finish();
  }
  private update() {
    if (!this.turn || !this.clock) return;
    const now = this.clock.currentTime;
    let changed = !this.begins && now >= this.starts;
    while (this.marks.length && this.marks[0].time <= now) {
      this.chars = this.marks.shift()!.chars;
      changed = true;
    }
    if (changed) {
      this.begins = true;
      this.hooks.change(true, this.text.slice(0, this.chars), this.chars, this.turn);
    }
  }
  private finish() {
    if (!this.turn || !this.final || this.sources.size) return;
    const turn = this.turn;
    this.stop();
    this.hooks.heard(turn);
  }
  private failed(turn: number) {
    this.stop();
    this.hooks.failure(turn);
  }
  stop() {
    this.update();
    clearInterval(this.timer);
    const old = this.turn;
    this.turn = 0;
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {}
      source.disconnect();
    }
    this.sources.clear();
    this.duck(false);
    this.next = this.starts = this.index = this.chars = 0;
    this.text = '';
    this.marks = [];
    this.final = this.begins = false;
    if (old) this.hooks.change(false, '', 0, old);
  }
  close() {
    this.stop();
    this.output?.disconnect();
    if (this.clock) void this.clock.close().catch(() => {});
    this.clock = undefined;
    this.output = undefined;
  }
}

export class RoomMicrophone {
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private source?: MediaStreamAudioSourceNode;
  private loaded?: AudioContext;
  private generation = 0;
  private floor = 0.006;
  private voiced = 0;
  private tail = 0;
  constructor(
    private audio: (data: Int16Array, voice: boolean, strong: boolean) => void,
    private lost: () => void,
  ) {}
  async connect(context: AudioContext) {
    this.stop();
    const current = this.generation;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (current !== this.generation) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    stream.getAudioTracks().forEach(
      (t) =>
        (t.onended = () => {
          if (this.generation === current) this.lost();
        }),
    );
    if (this.loaded !== context) {
      await context.audioWorklet.addModule('/panel-mic-v1.js');
      this.loaded = context;
    }
    if (current !== this.generation) return false;
    this.source = context.createMediaStreamSource(stream);
    const node = (this.node = new AudioWorkletNode(context, 'livingwiki-room-input'));
    node.port.onmessage = ({ data }: { data: Int16Array }) => {
      if (current !== this.generation) return;
      let sum = 0;
      for (const n of data) sum += (n / 32768) ** 2;
      const level = Math.sqrt(sum / data.length);
      const loud = level > Math.max(0.022, this.floor * 3.6);
      if (!loud) this.floor = 0.96 * this.floor + 0.04 * level;
      this.voiced = loud ? this.voiced + 1 : 0;
      this.tail = loud ? 3 : Math.max(0, this.tail - 1);
      this.audio(data, !!this.tail, this.voiced === 3);
    };
    this.source.connect(node);
    node.connect(context.destination);
    return true;
  }
  stop() {
    this.generation++;
    this.voiced = this.tail = 0;
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.port.close();
      this.node.disconnect();
    }
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source = undefined;
    this.node = undefined;
    this.stream = undefined;
  }
}
