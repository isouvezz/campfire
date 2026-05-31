/**
 * AnalyserNode getByteTimeDomainData 버퍼(0~255, 무음=128) → 0~1 마이크 레벨.
 * RMS를 3배해 가시화 후 clamp. 빈 버퍼는 0.
 */
export function micLevelFromTimeDomain(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = ((buf[i] ?? 128) - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / buf.length);
  return Math.min(1, rms * 3);
}
