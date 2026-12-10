# 서버와 클라이언트

서버·웹·공유 모듈의 디렉터리 지도와 레이어 규칙.

## 디렉터리

```
server/src/
  index.ts            — Hono 앱 (라우트 마운트, 사진 서빙, SPA 폴백, scheduled)
  types.ts / db.ts    — 바인딩·세션 타입 / D1 Sql 어댑터 (query·batch)
  auth.ts             — Auth.js 설정 (구글 계정, 허용 이메일, JWT 세션)
  background.ts       — 응답 뒤 작업 (ctx.waitUntil)
  embedding.ts        — 검색용 임베딩 생성 + 캐시
  image-size.ts       — 의존성 없는 이미지 헤더 파서 (업로드 검사)
  photo-upload.ts     — 사진 업로드 공통 검증 (형식·용량·픽셀)
  middleware/auth.ts  — requireAuth · requireAdmin
  middleware/security.ts — 보안 헤더·오리진 검사·본문 크기 제한
  routes/             — items, categories, me, reservations, inquiries, admin/*
  services/           — SQL과 도메인 로직 (SQL은 여기에만 존재)

server/dev/
  index.ts            — 로컬 전용 앱 (아래 /api/dev/login을 마운트)
  login.ts            — 계정 없이 로컬 관리자 세션을 만드는 개발 로그인

web/src/
  main.tsx            — 앱 진입점·401 처리
  router.tsx          — 경로 매칭·가드·리다이렉트·스크롤 복원
  context/session.ts  — /api/me 세션 캐시·refresh
  context/cart.ts     — 회원별 장바구니 저장소
  api/client.ts       — fetch 래퍼·ApiError
  styles/             — tokens.css(디자인 값 단일 출처) · tailwind.css
  components/         — layout · ui(재사용) · common · features · admin
  pages/              — 화면 단위
  utils/              — 날짜·재고·사진·카테고리·확인 모달

shared/api-types.ts     — 서버·웹이 함께 쓰는 API 타입 계약
shared/stock.ts         — 재고 3영역·배지·신청 가능 수량 (서버·웹 공용)
shared/cart.ts          — 장바구니 최대 줄 수
shared/rental-period.ts — 반납 예정일 계산·검증 (KST 달력 날짜)
shared/photo-limits.ts  — 사진 장수·크기 한도
shared/affiliation.ts   — 지부·지회·모둠 목록·검증·저장 형식

migrations-d1/          — D1 스키마 마이그레이션
data/sheet-import/      — 시트 물품 원장과 반영 리포트 (생성물 포함)
server/tests/           — 단위·통합 테스트
server/scripts/         — 시드·시트 반영 SQL 생성기, 로컬 개발 런처
```

## 레이어 규칙

- **SQL은 `server/src/services/`에만 둔다.** 라우트는 HTTP 파싱·검증·응답만 한다.
  `server/tests/layer-rules_test.ts`가 라우트의 `db.query`/`db.batch`를 검출해 CI에서 막는다
  (편집기 보조용 ast-grep 규칙은 `rules/ast-grep-rules/`에 남아 있다).
- **계약은 `shared/api-types.ts`가 소유한다.** 서버 응답 타입과 웹 소비 타입을 한 곳에서
  정의해 드리프트를 컴파일 타임에 잡는다. `SessionUser`, 관리자 물품, 목록 envelope
  (`ItemListResponse`·`ItemSearchResponse`)도 같은 파일이 소유한다.
- **웹은 `web/src/api/client.ts`를 통해서만 서버를 호출한다.** 페이지가 `fetch`를 직접
  쓰지 않는다.
- **오류 문구는 `web/src/api/error-text.ts`가 소유한다.** 알려진 기계용 코드는 한국어로,
  알 수 없는 5xx는 일반 안내로 바꾼다. `API 500 — internal` 같은 문자열을 화면에 쓰지 않는다.
- **권한은 매 요청 다시 확인한다.** `requireAuth`는 JWT를 검증한 뒤 `members`를 조회해
  최신 역할·탈퇴·허용 여부를 반영한다. 로그인 때만 검사하면 허용 목록에서 지운 계정이
  남은 세션으로 계속 들어온다. 웹 라우터 가드는 캐시된 세션으로 화면을 먼저 그리고,
  최신 권한은 백그라운드 `/api/me`로 확인해 강등·만료 시 그 화면에서 이탈시킨다.
- **마이그레이션은 추가만 한다.** `migrations-d1/`의 기존 파일을 고치지 않고 새 번호를
  붙인다. 로컬·운영 모두 같은 순서로 적용한다.
- **여러 문장은 batch로 묶는다.** 물품 등록·수정처럼 태그·검색 색인이 함께 바뀌는 작업은
  하나의 트랜잭션이어야 한다. D1 batch에서 0행은 오류가 아니므로, 조건부 INSERT 두 개를
  나누지 말고 한 문장으로 처리한다.
- **재고 계산은 한 규칙으로** — `shared/stock.ts`의 JS 계산과
  `reservations.service.ts`의 SQL 가드가 같은 식(`rented + pending ≤ R`, `reserved ≤ R`,
  `newCap`/`queueCap`)을 쓴다. 한쪽만 바꾸면 화면과 서버 판정이 어긋난다.
- **소속 형식도 한 규칙으로** — `shared/affiliation.ts`가 목록·검증·저장 형식을 소유한다.
  서버는 클라이언트가 보낸 임의 문자열을 저장하지 않고 이 모듈로 조합한다.
- **디자인 값은 `web/src/styles/tokens.css`가 단일 출처다.** 컴포넌트에 hex를 쓰지 않는다.

## 관련 문서

- [시스템 개요](overview.md)
- [데이터 모델](data-model.md)
- [개발 환경](../development/setup.md)
