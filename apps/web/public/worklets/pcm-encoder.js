/**
 * PCM Encoder AudioWorklet
 *
 * LiveKit/getUserMedia 마이크 트랙을 native sample rate(보통 48kHz) 그대로
 * 16-bit PCM little-endian으로 인코딩해 ArrayBuffer로 송신.
 *
 * ★ 다운샘플하지 않는다 (중요).
 *   Daglo(vosk) 서버는 48kHz raw를 받아 자체적으로 16kHz로 변환하는 검증된 경로를
 *   기대한다(운영 30+ 서버 동일). 클라이언트가 미리 16kHz로 다운샘플해서 보내면
 *   vosk가 resample을 스킵하고, 그 PCM을 Daglo가 거부(gRPC RST_STREAM / INTERNAL)해
 *   전사 결과가 0건이 된다. docs/stt-multi-speaker.md 참조.
 *   → 따라서 native rate PCM을 그대로 보내고, sample_rate를 config로 알려준다.
 *
 * 송신 메시지:
 *   port.postMessage(ArrayBuffer<Int16>) — 청크 단위 (~100ms)
 */
class PcmEncoderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sourceRate = sampleRate; // global from AudioWorkletGlobalScope (native rate)
    this.buffer = new Float32Array(0);
    // ~500ms 청크 (native rate 기준).
    // ★ 운영 30+ 서버(Jigasi)가 0.5초(48kHz=48000 bytes) 청크로 보내 Daglo 전사가 동작한다.
    //   0.1초처럼 잘게 보내면 RST_STREAM은 없어도 Daglo가 전사 결과를 내지 않는다(Total responses 0).
    //   docs/stt-multi-speaker.md 참조.
    this.chunkSize = Math.floor(this.sourceRate * 0.5);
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

    // 다운샘플 없이 native rate 그대로 누적 (vosk가 16kHz 변환 담당)
    this.append(mono);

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
