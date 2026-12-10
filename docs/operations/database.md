# 데이터베이스 운영

D1 마이그레이션, 시드·시트 반영, 백업, 첫 관리자, 확인·모니터링.

## D1 마이그레이션

스키마의 단일 출처는 `migrations-d1/`이다. **기존 파일을 고치지 않고 새 번호를 추가한다.**
로컬과 운영은 자동으로 다른 DB를 쓴다(로컬은 로컬 SQLite 파일, 운영은 원격 D1).

```bash
# 로컬
npx wrangler d1 migrations apply item-rental-db --local

# 운영
npx wrangler d1 migrations apply item-rental-db --remote

# 적용 상태 확인
npx wrangler d1 migrations list item-rental-db --remote
```

파일 목록은 저장소의 `migrations-d1/`을 그대로 본다. 이 문서에 전체 목록을 복제하지 않는다.

운영에서 주의할 마이그레이션:

- `0013_item_photo_thumbnails.sql` — nullable `thumb_r2_key` 추가. 기존 사진의 썸네일은
  배포 후 1회 채웠고, 이후 업로드는 항상 썸네일을 함께 만든다.
- `0014_reservation_return_note.sql` — 반납 특이사항. 코드 배포 전에 적용한다.
- `0016_notification_log.sql` — Cron 반납 지연 알림의 중복 방지. Cron보다 먼저 적용한다.
- `0017_inquiries.sql` — 1:1 문의. 코드 배포 전에 적용한다.
- `0018_members_email_lower_unique.sql` — 이메일 대소문자 중복 방지. 적용 전에 대소문자만
  다른 중복 회원이 있으면 인덱스 생성이 실패하므로 먼저 정리한다.
- `0019_list_indexes.sql` — 예약·회원 목록 페이지네이션 인덱스. 데이터 변경 없음.
- `0020_items_total_qty_positive.sql` — total_qty 1 미만을 DB 트리거로 거절한다.
  적용 전에 `SELECT id, name, total_qty FROM items WHERE total_qty < 1;` 결과가 0건인지 확인한다.

## 시드 · 시트 반영

```bash
npm run db:seed                                  # 시드 SQL 생성
npx wrangler d1 execute item-rental-db --local --file=server/scripts/out/seed.sql

npm run db:import-items                          # 시트 물품 일괄 반영 SQL 생성
```

- 생성물은 `server/scripts/out/`에 남고 커밋하지 않는다.
- `--update`는 기존 행의 보유 수량을 줄일 때 대여 중·승인 대기·예약 대기 수량을 넘지
  않는지 SQL 가드로 확인한다. 가드에 걸리면 그 문장이 NOT NULL 오류로 실패하므로,
  시트 수량을 조정한 뒤 다시 실행한다. 폐기 전환도 미시작 대여가 남아 있으면 실패한다.
- 시트 원장과 반영 리포트는 `data/sheet-import/`에 있다. `report.md`는 스크립트 생성물이라
  직접 고치지 않는다.
- `data/sheet-import/build.py --fetch`는 **서비스 계정** 키로 시트를 읽는다.
  키 경로는 `GOOGLE_SA_KEY` 환경변수, 없으면 `~/.config/item-rental/google-sa.json`.
  키의 `client_email`을 시트에 뷰어로 공유해야 한다. 키 파일은 커밋하지 않는다.

DB에 직접 넣은 물품은 검색용 임베딩이 없다. 관리자 세션으로
`POST /api/admin/reembed-all`을 끝날 때까지 반복 호출해 채운다
([검색](../architecture/search.md)).

## 백업

D1 Time Travel로 최근 30일 내 시점 복구가 가능하다. 별도 백업 스크립트는 두지 않는다.

## 첫 관리자

첫 관리자는 DB에서 직접 지정한다. 가입은 `user`로 되고, 가입만으로 관리자가 되지 않는다.

```sql
UPDATE members SET role = 'admin' WHERE email = '...';
```

이후 관리자 지정은 `/admin/members`에서 한다. 마지막 활성 관리자는 해임·탈퇴할 수 없다.

## 확인 · 모니터링

- 헬스체크: `GET /api/health` → `{ "ok": true }`
- Workers 로그 영속화가 켜져 있다(`observability`). 500·임베딩 실패는 Cloudflare
  대시보드에서 확인한다.
- 장애 시 확인 순서: `/api/health` → Workers 로그 → D1 마이그레이션 적용 여부 →
  구글 OAuth 설정(`AUTH_GOOGLE_*`, 콜백 URL).

## 관련 문서

- [배포와 설정](deployment.md)
- [데이터 모델](../architecture/data-model.md)
- [검색](../architecture/search.md)
