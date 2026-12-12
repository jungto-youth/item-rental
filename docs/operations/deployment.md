# 배포와 설정

배포 순서, 배포 전 확인, 환경 변수와 시크릿. DB 마이그레이션은
[데이터베이스 운영](database.md)을 본다.

## 배포

```bash
npm run deploy        # vite build → wrangler deploy
```

- 산출물은 `web/dist`이고, Worker가 Static Assets로 서빙한다.
- Worker 진입점은 `server/src/index.ts`다. `wrangler.jsonc`가 D1·R2·AI 바인딩과
  `/api/*` 우선 라우팅, Cron 트리거를 정의한다.

배포 전에 CI와 같은 조건을 확인한다.

```bash
npm run check
npm test
npm run build
npm run check:production
```

`check:production`은 개발용 로그인 경로(`/api/dev/login`)가 운영 번들에 남아 있지 않은지
확인한다.

DB 마이그레이션이 필요한 코드는 **마이그레이션을 먼저** 적용한다. 새 코드가 새 컬럼을
참조하면 코드만 먼저 배포한 동안 해당 API가 500이 난다. 마이그레이션은 구코드와
호환되게(additive) 작성한다 — 예: `0013`의 nullable `thumb_r2_key`.

## 환경 변수

로컬은 `.dev.vars`, 운영은 `wrangler secret put`으로 넣는다. 값은 저장소에 커밋하지 않는다.

| 변수 | 필수 | 용도 |
| --- | --- | --- |
| `AUTH_SECRET` | 운영 | 세션 서명 시크릿. 32자 이상이어야 하며 짧으면 API가 500을 낸다 |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | 운영 | 구글 로그인 클라이언트 |
| `AUTH_ALLOWED_EMAILS` | 선택 | 로그인 허용 예외 이메일(콤마 구분) — DB 조회 실패 시 폴백 |
| `TELEGRAM_BOT_TOKEN` | 선택 | 텔레그램 봇 토큰 — 없으면 알림을 끈다 |
| `TELEGRAM_CHAT_ID` | 선택 | 알림 받을 관리자 단체방 chat_id (그룹은 `-100...`) |
| `DEV_LOGIN_CODE` | 로컬만 | 로컬 테스트 로그인 코드(32~128자). 운영에 넣지 않는다 |

```bash
npx wrangler secret put AUTH_SECRET
npx wrangler secret put AUTH_GOOGLE_ID
npx wrangler secret put AUTH_GOOGLE_SECRET
npx wrangler secret put AUTH_ALLOWED_EMAILS
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

정식 예외 목록은 DB `allowed_emails` 테이블이며 관리자 화면에서 관리한다.
`AUTH_ALLOWED_EMAILS`는 비상용 폴백이다. 허용 목록에서 이메일을 지우면 그 계정의 기존
세션도 다음 요청부터 막힌다. 로그인 때와 같은 기준을 매 요청에 확인하기 때문이다.
관리자 본인이 예외 계정이면 자기 이메일을 지우는 순간 관리 화면에 들어올 수 없으니 주의한다.

정토회 계정(`@jungto.org`)은 막을 수 없다. 탈퇴 처리해도 다시 로그인하면 복구되고, 등록
정보를 삭제해도 새 회원으로 가입된다([회원 관리](../requirements/member-management.md)).
문제가 있는 회원의 대여는 신청 거절로 대응한다.

## 텔레그램 알림

`TELEGRAM_BOT_TOKEN`과 `TELEGRAM_CHAT_ID`가 모두 있어야 켜진다. 하나라도 비어 있으면
알림 함수가 조용히 `false`를 돌려주므로 로컬·테스트는 설정 없이 그대로 동작한다.

- 봇 만들기: `@BotFather` → `/newbot` → 토큰 복사
- chat_id: 봇을 관리자 단체방에 초대하고 방에 메시지를 하나 올린 뒤
  `https://api.telegram.org/bot<TOKEN>/getUpdates`에서 `chat.id`를 확인한다(그룹은 음수).
- 알림은 응답 뒤 `ctx.waitUntil`로 전송한다. 실패는 대여 신청·반납을 막지 않고 Workers
  로그(`observability`)에만 남는다.
- 메시지는 `parse_mode=HTML`이며 물품명·이름·연락처·특이사항 같은 사용자 입력은 이스케이프한다.
- 단체방을 여러 줄 차지하지 않도록 알림은 한 줄로 보낸다.
- 회원 이름 옆에 연락처(전화번호)를 함께 보낸다 — 수령·반납 연락을 바로 하기 위해서다.
  관리자 단체방 전용임을 전제로 하며, 메모·소속은 넣지 않는다.

보내는 알림:

- 대여 신청(예약 포함) — 장바구니 묶음 신청은 물품별 메시지 대신 1건으로 묶는다
- 회원·관리자 반납
- 관리자 승인·거절
- 새 문의
- 반납 지연 — 매일 09:00 KST에 한 번 집계

반납 지연은 `wrangler.jsonc`의 `triggers.crons`(`0 0 * * *`)와 `server/src/index.ts`의
`scheduled` 핸들러가 맡는다. 같은 날 중복 전송을 막기 위해 `notification_log` 테이블
(`0016_notification_log.sql`)을 쓰므로, 배포 전에 마이그레이션을 적용한다.

## 데이터 마이그레이션이 있는 릴리스

마이그레이션이 기존 코드와 호환되지 않을 수 있으면 **코드를 먼저 배포하고 마이그레이션을 나중에**
적용한다. 2026-12 기준 `0018_members_email_lower_unique.sql`이 그런 경우다 — 구 코드는
대소문자 구분 조회 + `ON CONFLICT (email)`이라 `lower(email)` 유니크 인덱스와 충돌한다.

1. **사전 검사** (0건이어야 적용 가능)
   ```sql
   -- 0018: 대소문자만 다른 중복 회원
   SELECT lower(email) AS normalized, COUNT(*) AS n, group_concat(id) AS ids
   FROM members GROUP BY lower(email) HAVING COUNT(*) > 1;

   -- 0020: 보유 수량 1 미만
   SELECT id, name, total_qty FROM items WHERE total_qty < 1;
   ```
   중복이 있으면 이력이 많은 행을 기준으로 수동 정리한다. 자동 삭제·병합은 하지 않는다.
2. **백업** — D1 export 또는 스냅샷.
3. **코드 배포** — `npm run build && npm run check:production && wrangler deploy`
4. **마이그레이션 적용** — `npx wrangler d1 migrations apply item-rental-db --remote`
5. **배포 후 확인** — 혼합 대소문자 계정 로그인, 목록 검색·페이지네이션, 관리자 취소,
   사진 업로드, CSP/HSTS 헤더.

## 보안 헤더

- 정적 SPA 헤더는 `web/public/_headers`가 소유한다. 빌드하면 `web/dist/_headers`로 복사되어
  Cloudflare Workers Assets가 그대로 적용한다.
- 스크립트는 `script-src 'self'`만 허용한다 — 인라인 스크립트·eval은 쓰지 않는다.
  `style-src`는 모달 최대 폭·디자인 화면 미리보기처럼 JSX `style` 속성을 쓰는 곳이 있어
  `'unsafe-inline'`을 예외로 둔다. 스크립트에는 예외가 없다.
- 이미지·미디어는 `blob:`·`data:`를 허용한다 — 업로드 전 브라우저 미리보기와 캔버스 변환 때문이다.
- `Strict-Transport-Security: max-age=31536000`. 현재 호스트가 단일 `workers.dev` 도메인이라
  `includeSubDomains`는 넣지 않는다. 커스텀 도메인과 HTTPS 하위 도메인을 함께 운영할 때만 검토한다.
- API 응답은 `server/src/middleware/security.ts`가 `default-src 'none'` CSP와 HTTPS일 때
  HSTS를 붙인다.
- `npm run check:production`이 `web/dist/_headers`의 HSTS와 `script-src 'self'`를 확인한다.

## 관련 문서

- [데이터베이스 운영](database.md)
- [시스템 개요](../architecture/overview.md)
- [테스트](../development/testing.md)
