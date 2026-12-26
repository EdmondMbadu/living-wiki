import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VoiceSampleComponent } from './voice-sample';
import { voiceLevels } from './voice-levels';

function makeWav(seconds: number, silent = false): File {
  const rate = 8000;
  const samples = seconds * rate;
  const bytes = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(bytes);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples * 2, true);
  if (!silent) {
    for (let i = 0; i < samples; i++) {
      if (i % rate > rate / 4) view.setInt16(44 + i * 2, 6000 * Math.sin(i / 5), true);
    }
  }
  return new File([bytes], 'test.wav', { type: 'audio/wav' });
}

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 150 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 20));
  if (!ready()) throw new Error('Audio test timed out');
}

describe('Voice sample review', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [VoiceSampleComponent], providers: [provideZonelessChangeDetection()],
  }));

  function setup() {
    const fixture = TestBed.createComponent(VoiceSampleComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    const choose = async (file: File) => {
      const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
      const data = new DataTransfer();
      data.items.add(file);
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      await until(() => page.phase() === 'idle');
      fixture.detectChanges();
    };
    return { fixture, page, root, choose };
  }

  it('plays the selected file, keeps it local and revokes URLs on discard, replacement and close', async () => {
    const revoke = spyOn(URL, 'revokeObjectURL').and.callThrough();
    const { fixture, page, root, choose } = setup();
    const file = makeWav(21);
    await choose(file);
    const audio = root.querySelector('audio')!;
    expect(audio.controls).toBeTrue();
    expect(audio.currentSrc).toBe(page.clip()!.url);
    expect(page.sample()?.file).toBe(file);
    expect(page.sample()?.removeBackgroundNoise).toBeFalse();
    expect(page.sample()?.checkSpeakers).toBeFalse();
    expect(page.level()).toBe('good');
    root.querySelector<HTMLInputElement>('.review input[type=checkbox]')!.click();
    expect(page.sample()?.checkSpeakers).toBeTrue();
    audio.muted = true;
    audio.currentTime = 8;
    await until(() => audio.currentTime >= 8);
    const url = audio.currentSrc;
    await choose(makeWav(2));
    expect(page.checkSpeakers()).toBeFalse();
    expect(audio.paused).toBeTrue();
    expect(revoke).toHaveBeenCalledWith(url);
    expect(page.sample()).toBeNull();
    expect(root.querySelector('audio')?.controls).toBeTrue();
    const shortUrl = page.clip()!.url;
    root.querySelector<HTMLButtonElement>('.discard')!.click();
    fixture.detectChanges();
    expect(root.querySelector('audio')).toBeNull();
    expect(revoke).toHaveBeenCalledWith(shortUrl);
    await choose(file);
    const lastUrl = page.clip()!.url;
    fixture.destroy();
    expect(revoke).toHaveBeenCalledWith(lastUrl);
  });

  it('rejects silence, long files, and invalid replacements without leaving a stale usable sample', async () => {
    const { page, choose } = setup();
    await choose(makeWav(20, true));
    expect(page.level()).toBe('silent');
    expect(page.sample()).toBeNull();
    await choose(makeWav(181));
    expect(page.sample()).toBeNull();
    await choose(makeWav(20));
    expect(page.sample()).not.toBeNull();
    await choose(new File(['bad'], 'test.txt'));
    expect(page.sample()).toBeNull();
    expect(page.error()).toContain('audio');
  });

  it('records and plays a short mic test using real MediaRecorder and a synthetic audio stream', async () => {
    const { fixture, page, root } = setup();
    const context = new AudioContext();
    if (context.state === 'suspended') {
      await context.close();
      pending('Run npm run test:avatar-voice to enable playback in headless Chrome.');
      return;
    }
    const destination = context.createMediaStreamDestination();
    const source = context.createOscillator();
    source.connect(destination);
    source.start();
    const mic = spyOn(navigator.mediaDevices, 'getUserMedia').and.resolveTo(destination.stream);
    try {
      await page.record();
      expect(mic).toHaveBeenCalledWith({ audio: jasmine.objectContaining({
        autoGainControl: false, echoCancellation: false, noiseSuppression: false,
      }) });
      await new Promise(resolve => setTimeout(resolve, 650));
      expect(page.meter()).toBeGreaterThan(0);
      page.stop();
      await until(() => page.phase() === 'idle');
      fixture.detectChanges();
      expect(page.error()).toBe('');
      expect(destination.stream.active).toBeFalse();
      expect(page.clip()!.duration).toBeGreaterThan(0);
      expect(page.sample()).toBeNull();
      const audio = root.querySelector('audio')!;
      audio.muted = true;
      await audio.play();
      await until(() => audio.currentTime > 0);
    } finally {
      source.stop();
      await context.close();
    }
  });

  it('releases late microphone access when the recorder closes', async () => {
    const { fixture, page } = setup();
    const stop = jasmine.createSpy('stop');
    const mic = spyOn(navigator.mediaDevices, 'getUserMedia').and.resolveTo({
      getTracks: () => [{ stop }],
    } as unknown as MediaStream);
    page.reduceNoise.set(true);
    const waiting = page.record();
    fixture.destroy();
    await waiting;
    expect(stop).toHaveBeenCalledTimes(1);
    expect(mic).toHaveBeenCalledWith({ audio: jasmine.objectContaining({
      autoGainControl: true, echoCancellation: true, noiseSuppression: true,
    }) });
  });

  it('distinguishes low levels, persistent noise, long pauses and clipping', () => {
    const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: 16000, length: 16000 });
    const data = buffer.getChannelData(0);
    data.fill(0.01);
    expect(voiceLevels(buffer)).toBe('quiet');
    data.fill(0.04);
    expect(voiceLevels(buffer)).toBe('noise');
    data.fill(0, 800);
    expect(voiceLevels(buffer)).toBe('sparse');
    data.fill(1, 400, 500);
    expect(voiceLevels(buffer)).toBe('clipped');
  });
});
