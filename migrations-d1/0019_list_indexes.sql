-- 목록 페이지네이션 인덱스 — 범위 조회가 전체 스캔이 되지 않게 한다.
--
--   예약: 회원별 최신순(내 대여 내역), 상태별 최신순(관리자 목록), 그룹 취소
--   회원: 활성 관리자 수(마지막 관리자 판정)
-- 문의는 0017 이 (member_id, created_at DESC) · (status, created_at DESC) 를 이미 만든다.
CREATE INDEX IF NOT EXISTS idx_reservations_member_created
  ON reservations (member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reservations_status_created
  ON reservations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reservations_group
  ON reservations (group_id);

CREATE INDEX IF NOT EXISTS idx_members_role_active
  ON members (role, deactivated_at);
