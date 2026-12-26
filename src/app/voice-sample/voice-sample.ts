import { Component, computed, ElementRef, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { personalVoiceFileValidationError, type VoiceSample } from '../personal-voice.service';
import { voiceLevels, type VoiceLevel } from './voice-levels';

@Component({
  selector: 'app-voice-sample',
  templateUrl: './voice-sample.html',
  styleUrl: './voice-sample.css',
})
export class VoiceSampleComponent implements OnDestroy {
  readonly busy = input(false);
  readonly started = output<void>();
  readonly changed = output<void>();
  private readonly player = viewChild<ElementRef<HTMLAudioElement>>('player');
  readonly phase = signal<'idle' | 'requesting' | 'recording' | 'stopping' | 'checking'>('idle');
  readonly seconds = signal(0);
  readonly meter = signal<number | null>(null);
  readonly error = signal('');
  readonly reduceNoise = signal(false);
  readonly checkSpeakers = signal(false);
  readonly clip = signal<{ file: File; url: string; duration: number; recorded: boolean } | null>(null);
  readonly level = signal<VoiceLevel | null>(null);
  readonly sample = computed<VoiceSample | null>(() => {
    const clip = this.clip();
    if (!clip || this.phase() !== 'idle' || this.error() || this.level() === 'silent'
      || !(clip.duration >= 20 && clip.duration <= 180)) return null;
    return {
      file: clip.file, durationSeconds: clip.duration,
      removeBackgroundNoise: this.reduceNoise(), checkSpeakers: this.checkSpeakers(),
    };
  });
  private run = 0;
  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setInterval>;
  private context?: AudioContext;
  private metadataTimer?: ReturnType<typeof setTimeout>;

  pause(): void {
    this.player()?.nativeElement.pause();
  }

  reset(): void {
    this.dispose();
    this.changed.emit();
  }

  ngOnDestroy(): void {
    this.dispose();
  }

  private dispose(): void {
    this.run++;
    this.releaseMicrophone();
    clearTimeout(this.metadataTimer);
    this.pause();
    const clip = this.clip();
    if (clip) URL.revokeObjectURL(clip.url);
    this.clip.set(null);
    this.phase.set('idle');
    this.level.set(null);
    this.checkSpeakers.set(false);
    this.error.set('');
    this.seconds.set(0);
  }

  async record(): Promise<void> {
    if (this.busy() || this.phase() !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.error.set($localize`Voice recording is not supported in this browser. Upload an audio file instead.`);
      return;
    }
    this.reset();
    this.started.emit();
    const run = this.run;
    this.phase.set('requesting');
    try {
      const processed = this.reduceNoise();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 },
          echoCancellation: processed, noiseSuppression: processed, autoGainControl: processed,
        },
      });
      if (this.run !== run) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']
        .find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 192000 });
      this.recorder = recorder;
      const chunks: Blob[] = [];
      const start = performance.now();
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => this.failRecording();
      recorder.onstop = () => {
        if (run !== this.run) return;
        const seconds = (performance.now() - start) / 1000;
        this.releaseMicrophone();
        if (!chunks.length) return this.failRecording();
        const type = recorder.mimeType || chunks[0].type || 'audio/webm';
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const file = new File(chunks, `my-voice-${Date.now()}.${extension}`, { type });
        this.review(file, seconds);
      };
      recorder.start(500);
      this.phase.set('recording');
      const measure = this.startMeter(stream);
      this.timer = setInterval(() => {
        const seconds = Math.floor((performance.now() - start) / 1000);
        this.seconds.set(seconds);
        if (seconds >= 120) this.stop();
        else measure?.();
      }, 100);
    } catch {
      if (run !== this.run) return;
      if (this.stream) return this.failRecording();
      this.phase.set('idle');
      this.error.set($localize`Microphone access was not available. Allow access or upload an audio file.`);
    }
  }

  stop(): void {
    if (this.phase() === 'requesting') {
      this.dispose();
      return;
    }
    if (this.phase() !== 'recording' || !this.recorder) return;
    this.phase.set('stopping');
    clearInterval(this.timer);
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    this.stream?.getTracks().forEach(track => track.stop());
  }

  private failRecording(): void {
    this.dispose();
    this.error.set($localize`The recording stopped unexpectedly. Please try again.`);
  }

  private releaseMicrophone(): void {
    clearInterval(this.timer);
    if (this.recorder) {
      this.recorder.ondataavailable = this.recorder.onerror = this.recorder.onstop = null;
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      this.recorder = undefined;
    }
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    void this.context?.close().catch(() => {});
    this.context = undefined;
    this.meter.set(null);
  }

  private startMeter(stream: MediaStream): (() => void) | undefined {
    try {
      const context = this.context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      return () => {
        if (context.state !== 'running') return;
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const value of samples) peak = Math.max(peak, Math.abs(value));
        this.meter.set(Math.min(100, Math.max(0, Math.round(100 + 40 * Math.log10(peak)))));
      };
    } catch {
      // A browser without Web Audio can still record and play the sample.
      return undefined;
    }
  }

  choose(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy() || this.phase() !== 'idle') return;
    this.reset();
    this.review(file);
  }

  private review(file: File, recordedSeconds?: number): void {
    const error = personalVoiceFileValidationError(file);
    if (error) {
      this.phase.set('idle');
      this.error.set(error);
      return;
    }
    this.phase.set('checking');
    this.clip.set({ file, url: URL.createObjectURL(file), duration: recordedSeconds ?? 0, recorded: !!recordedSeconds });
    this.metadataTimer = setTimeout(() => this.playbackError(), 12000);
  }

  playbackError(): void {
    if (!this.clip()) return;
    clearTimeout(this.metadataTimer);
    this.run++;
    this.phase.set('idle');
    this.error.set($localize`The recording duration could not be read. Try an MP3, WAV, M4A, OGG, or WebM file.`);
  }

  async inspect(audio: HTMLAudioElement): Promise<void> {
    const clip = this.clip();
    if (!clip || this.phase() !== 'checking' || audio.currentSrc !== clip.url) return;
    clearTimeout(this.metadataTimer);
    const run = this.run;
    // Chrome MediaRecorder WebM files can report Infinity until playback ends.
    let duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : clip.duration;
    if (duration <= 180) {
      try {
        const context = new OfflineAudioContext(1, 1, 16000);
        const decoded = await context.decodeAudioData(await clip.file.arrayBuffer());
        if (this.run !== run) return;
        duration = decoded.duration;
        this.level.set(voiceLevels(decoded));
      } catch {
        // Some formats support native playback but not Web Audio decoding.
        if (this.run !== run) return;
      }
    }
    if (!(duration > 0)) return this.playbackError();
    this.clip.set({ ...clip, duration });
    this.phase.set('idle');
  }
}
