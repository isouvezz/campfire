// 신고함(reports) 페이지의 라벨 맵·헬퍼 — 표시 로직을 view에서 분리해 단위 테스트 가능하게.

export const REPORT_REASON_LABELS: Record<string, string> = {
  SPAM: '스팸/광고',
  HARASSMENT: '괴롭힘',
  INAPPROPRIATE: '부적절한 콘텐츠',
  OTHER: '기타',
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  PENDING: '대기',
  RESOLVED: '완료',
  DISMISSED: '기각',
};

export const REPORT_TARGET_TYPE_LABELS: Record<string, string> = {
  USER: '사용자',
  MESSAGE: '메시지',
};

/** 신고함 상태 탭 순서 — 대기 → 완료 → 기각. */
export const REPORT_STATUS_TABS = ['PENDING', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatusTab = (typeof REPORT_STATUS_TABS)[number];

export function reportReasonLabel(reason: string): string {
  return REPORT_REASON_LABELS[reason] ?? reason;
}

export function reportStatusLabel(status: string): string {
  return REPORT_STATUS_LABELS[status] ?? status;
}

export function reportTargetTypeLabel(targetType: string): string {
  return REPORT_TARGET_TYPE_LABELS[targetType] ?? targetType;
}

/** 메시지 신고 내용 표시 — 내용 없으면(삭제/없음) 안내 문구. 사용자 신고는 메시지 없음. */
export function reportContentDisplay(targetType: string, content: string | null): string {
  if (targetType !== 'MESSAGE') return '—';
  if (content === null) return '(삭제됨 또는 없음)';
  return content;
}
