'use client';

let audioContext: AudioContext | null = null;

/**
 * 디스코드 스타일 2음 알림 사운드
 * 짧고 부드러운 "두둥" 소리
 */
export function playNotificationSound() {
  try {
    if (!audioContext) {
      audioContext = new AudioContext();
    }

    const now = audioContext.currentTime;

    // 첫 번째 음 (낮은음)
    const osc1 = audioContext.createOscillator();
    const gain1 = audioContext.createGain();
    osc1.connect(gain1);
    gain1.connect(audioContext.destination);
    osc1.frequency.value = 587; // D5
    osc1.type = 'sine';
    gain1.gain.setValueAtTime(0.08, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc1.start(now);
    osc1.stop(now + 0.12);

    // 두 번째 음 (높은음) — 약간 딜레이
    const osc2 = audioContext.createOscillator();
    const gain2 = audioContext.createGain();
    osc2.connect(gain2);
    gain2.connect(audioContext.destination);
    osc2.frequency.value = 880; // A5
    osc2.type = 'sine';
    gain2.gain.setValueAtTime(0.06, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.2);
  } catch {
    // AudioContext not available
  }
}
