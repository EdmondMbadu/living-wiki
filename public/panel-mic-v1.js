// Downsample to mono PCM16 in 64 ms batches. Silence at the output avoids
// feeding the user's microphone back through the room speaker.
class RoomInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = this.sum = this.count = this.pos = 0;
    this.buffer = new Int16Array(1024);
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input)
      for (const x of input) {
        this.sum += x;
        this.count++;
        this.phase += 16000;
        if (this.phase < sampleRate) continue;
        this.phase -= sampleRate;
        this.buffer[this.pos++] = Math.min(
          32767,
          Math.max(-32768, (this.sum / this.count) * 32768),
        );
        this.sum = this.count = 0;
        if (this.pos === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Int16Array(1024);
          this.pos = 0;
        }
      }
    return true;
  }
}
registerProcessor('livingwiki-room-input', RoomInput);
