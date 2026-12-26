export type VoiceLevel = 'silent' | 'quiet' | 'clipped' | 'noise' | 'sparse' | 'good';

// Measure short windows so pauses don't make an otherwise clear voice look quiet.
// The low percentile is a noise estimate, not a measurement of speaker count.
export function voiceLevels(buffer: AudioBuffer): VoiceLevel {
  const frames: number[] = [];
  const width = Math.round(buffer.sampleRate * 0.05);
  let clipped = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i += width) {
      const end = Math.min(i + width, samples.length);
      let energy = 0;
      for (let j = i; j < end; j++) {
        energy += samples[j] ** 2;
        if (Math.abs(samples[j]) >= 0.995) clipped++;
      }
      const frame = i / width;
      frames[frame] = Math.max(frames[frame] ?? 0, Math.sqrt(energy / (end - i)));
    }
  }
  frames.sort((a, b) => a - b);
  if ((frames.at(-1) ?? 0) <= 0.0001) return 'silent';
  if (clipped > buffer.length * buffer.numberOfChannels * 0.0005) return 'clipped';
  const loud = frames[Math.floor(frames.length * 0.9)];
  const background = frames[Math.floor(frames.length * 0.1)];
  if (frames.filter(level => level > 0.003).length < frames.length * 0.25) return 'sparse';
  if (loud < 0.016) return 'quiet';
  if (background > 0.005 && loud < background * 8) return 'noise';
  return 'good';
}
