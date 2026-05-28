function errName(err: unknown): string | null {
  if (err && typeof err === 'object' && 'name' in err && typeof (err as { name: unknown }).name === 'string') {
    return (err as { name: string }).name;
  }
  return null;
}

/** 권한 거부 계열 — 다시 시도해도 무의미. */
export function isPermissionError(err: unknown): boolean {
  const name = errName(err);
  return name === 'NotAllowedError' || name === 'SecurityError';
}

/** 장치 일시 점유 계열 — 핸드오프 경합이므로 잠시 후 1회 재시도 가치 있음. */
export function shouldRetryCameraError(err: unknown): boolean {
  const name = errName(err);
  return name === 'NotReadableError' || name === 'AbortError';
}
