-- 채널 비활성화(아카이빙) 플래그 추가 — 가역적, 메시지·멤버·설정 보존.
-- Class.isArchived 패턴 답습. 기본 false → 기존 채널 전부 활성 유지.
ALTER TABLE "channels" ADD COLUMN "is_archived" BOOLEAN NOT NULL DEFAULT false;
