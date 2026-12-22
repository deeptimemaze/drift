// Collects raw sound on the audio thread, so nothing is lost while the screen is busy.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super(); this.n = 0; this.on = true; this.a = [new Float32Array(4096), new Float32Array(4096)];
    this.port.onmessage = () => { this.send(); this.on = false; this.port.postMessage('end'); };
  }
  send() { if (this.n) this.port.postMessage(this.a.map(x => x.slice(0, this.n))); this.n = 0; }
  process([input]) {
    if (!this.on) return false;
    const l = input[0]; if (!l) return true;
    if (this.n + l.length > 4096) this.send();
    this.a[0].set(l, this.n); this.a[1].set(input[1] || l, this.n); this.n += l.length;
    return true;
  }
}
registerProcessor('drift-capture', Capture);
