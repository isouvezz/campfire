/**
 * PCM Encoder AudioWorklet
 *
 * LiveKit/getUserMedia 마이크 트랙(48kHz 또는 시스템 기본 sample rate)을
 * 16kHz/16-bit PCM little-endian으로 다운샘플 + 인코딩해 ArrayBuffer로 송신.
 *
 * Daglo의 Vosk 호환 WS 프로토콜은 binary PCM16/16kHz를 기대.
 * docs/stt-pipeline.md § 5.4 참조.
 *
 * processorOptions:
 *   { targetSampleRate: 16000 } — Daglo 기본
 *
 * 송신 메시지:
 *   port.postMessage(ArrayBuffer<Int16>) — 청크 단위 (~100ms = 1600 샘플)
 */
class PcmEncoderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetSampleRate || 16000;
    this.sourceRate = sampleRate; // global from AudioWorkletGlobalScope
    this.ratio = this.sourceRate / this.targetRate;
    this.buffer = new Float32Array(0);
    // ~100ms @ 16kHz = 1600 samples
    this.chunkSize = Math.floor(this.targetRate * 0.1);
  }

  /**
   * 단순 lowpass-free decimation. 16kHz 타겟이라 aliasing 영향 미미.
   * 정확한 antialias 필요해지면 polyphase filter로 교체.
   */
  downsample(input) {
    const outLen = Math.floor(input.length / this.ratio);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      out[i] = input[Math.floor(i * this.ratio)];
    }
    return out;
  }

  /** Float32 [-1, 1] → Int16 little-endian. */
  toPcm16(float) {
    const buf = new ArrayBuffer(float.length * 2);
    const view = new DataView(buf);
    for (let i = 0; i < float.length; i++) {
      let s = Math.max(-1, Math.min(1, float[i]));
      s = s < 0 ? s * 0x8000 : s * 0x7fff;
      view.setInt16(i * 2, s, true);
    }
    return buf;
  }

  /** 새 Float32 청크를 누적 buffer에 append. */
  append(chunk) {
    const merged = new Float32Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const mono = input[0]; // 첫 채널만 사용 (LiveKit 마이크는 단일 채널)
    if (!mono || mono.length === 0) return true;

    const downsampled = this.downsample(mono);
    this.append(downsampled);

    // chunkSize 이상 모이면 송신
    while (this.buffer.length >= this.chunkSize) {
      const slice = this.buffer.slice(0, this.chunkSize);
      this.buffer = this.buffer.slice(this.chunkSize);
      const pcm = this.toPcm16(slice);
      this.port.postMessage(pcm, [pcm]); // transferable
    }
    return true;
  }
}

registerProcessor('pcm-encoder', PcmEncoderProcessor);
