-- 클래스 홈페이지 URL 컬럼 추가 (비파괴, nullable).
-- 사이드바 클래스 셀렉트 우측 집 아이콘 버튼이 새 창으로 여는 URL.
ALTER TABLE "classes" ADD COLUMN "home_url" VARCHAR(500);
