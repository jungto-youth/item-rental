-- 로그인 이메일 대소문자 정규화 — members.email UNIQUE 는 SQLite 기본이 대소문자 구분이라
-- 'Guest@Example.net' 과 'guest@example.net' 이 별도 계정으로 생길 수 있었다.
-- 기존 값은 표시용 대소문자를 보존하고, 조회·로그인은 lower(email) 로 비교한다.
--
-- 이 인덱스는 같은 주소의 대소문자 변형을 DB 수준에서 막는다.
-- 적용 전에 이미 대소문자만 다른 중복 행이 있으면 인덱스 생성이 실패한다 — 그때는
-- 이력이 많은 행을 남기고 나머지를 정리한 뒤 다시 적용한다.
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email_lower
  ON members (lower(email));
