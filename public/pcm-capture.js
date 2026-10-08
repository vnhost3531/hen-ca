// Stream mono PCM at 16 kHz, independent of the device's capture rate.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.buffer = new Int16Array(1024);
    this.offset = 0;
    this.port.onmessage = () => {
      this.port.postMessage({pcm: this.buffer.slice(0, this.offset).buffer, flushed: true});
      this.offset = 0;
    };
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const value of samples) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        const sample = Math.max(-1, Math.min(1, this.sum / this.count));
        this.buffer[this.offset++] = sample * (sample < 0 ? 32768 : 32767);
        this.sum = 0;
        this.count = 0;
        if (this.offset === this.buffer.length) {
          this.port.postMessage({pcm: this.buffer.buffer, flushed: false});
          this.buffer = new Int16Array(1024);
          this.offset = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
