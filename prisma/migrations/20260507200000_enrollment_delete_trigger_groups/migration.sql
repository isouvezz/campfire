-- 클래스 그룹은 클래스 내부 enrollment 사용자만 멤버 자격 (spec 2026-05-07-groups §2).
-- enrollment 삭제 시 같은 클래스의 그룹 멤버십을 자동 제거 — DB trigger로 단일 정합성.
-- application 레벨 라우트(admin /classes/.../members, web /classes/.../leave 등) 어디서
-- 삭제하든 자동 cleanup. prisma 외 직접 SQL 작업도 정합성 보장.

CREATE OR REPLACE FUNCTION cleanup_group_members_on_enrollment_delete()
RETURNS TRIGGER AS $$
BEGIN
  DELETE FROM group_members
  WHERE user_id = OLD.user_id
    AND group_id IN (
      SELECT id FROM groups WHERE class_id = OLD.class_id
    );
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enrollment_delete_cleanup_groups
  BEFORE DELETE ON enrollments
  FOR EACH ROW
  EXECUTE FUNCTION cleanup_group_members_on_enrollment_delete();
