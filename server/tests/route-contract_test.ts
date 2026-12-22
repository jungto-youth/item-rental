// 라우트 계약 — HTTP 레벨 테스트가 없던 경로들의 응답 모양을 고정한다.
//
// 왜 이 파일이 필요한가: 서비스 테스트는 서비스 함수만 본다. 라우트는 그 위에 붙는
// 다른 층이라 — 경로 매핑, 상태 코드, 에러 본문, 인증 요구 — 서비스가 정상이어도
// 라우트가 조용히 잘못 매핑되어도 아무도 몰랐다. 여기서는 실제 HTTP 호출로 확인한다.
import { test, expect } from "vitest";
import { httpFixture, TEST_ORIGIN } from "./_http.fixture.ts";
import { defaultDueDateKst, addDaysIso, kstToday, dueAtFromKstDate } from "../../shared/rental-period.ts";
import type { CartReservationResult } from "../../shared/api-types.ts";

// 상태를 바꾸는 라우트는 정확한 Origin 이 있어야 한다 — POST/PATCH/DELETE 는
// exact-origin 검사(보안)가 걸리므로 헤더를 빼면 403 이 된다. GET 도 같이 준다.
const json = { origin: TEST_ORIGIN, "content-type": "application/json" };
const get = { origin: TEST_ORIGIN };

// ===== GET /api/categories =====

test("categories: 활성 회원은 목록을 받고 item_count 가 채워진다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    db.exec("INSERT INTO categories (id, name) VALUES (1, '회의장비'), (2, '등산');");
    db.exec("INSERT INTO items (id, name) VALUES (1, '빔 프로젝터'), (2, '등산 배낭'), (3, '삼각대');");
    db.exec(`INSERT INTO item_categories (item_id, category_id) VALUES (1,1),(2,2);`);

    const res = await request("/api/categories", { headers: { cookie: user, ...get } });
    expect(res.status).toBe(200);
    const body = await res.json() as { categories: { id: number; name: string; item_count: number }[] };
    // 이름순 정렬이 계약이다 — 화면이 이 순서에 의존한다
    expect(body.categories.map((c) => c.name)).toEqual(["등산", "회의장비"]);
    expect(body.categories.find((c) => c.name === "회의장비")!.item_count).toBe(1);
    expect(body.categories.find((c) => c.name === "등산")!.item_count).toBe(1);
  } finally { db.close(); }
});

test("categories: 익명은 401, 비활성 회원은 401", async () => {
  const { db, request, member } = httpFixture();
  try {
    const inactive = await member("inactive", "user", true);
    expect((await request("/api/categories")).status).toBe(401);
    expect((await request("/api/categories", { headers: { cookie: inactive, ...get } })).status).toBe(401);
  } finally { db.close(); }
});

// ===== /api/admin/allowed-emails =====

test("allowed-emails: 생성·목록·삭제가 관리자 세션에서 동작한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const created = await request("/api/admin/allowed-emails", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ email: "New@Example.kr", note: "테스트" }),
    });
    expect(created.status).toBe(201);
    // 이메일은 trim + lowercase 정규화된다 — 중복 판정이 그 문자열에 의존한다
    expect(db.prepare("SELECT email, created_by FROM allowed_emails").get()).toMatchObject({
      email: "new@example.kr",
      created_by: "admin@jungto.org",
    });

    const list = await request("/api/admin/allowed-emails", { headers: { cookie: admin, ...get } });
    expect(list.status).toBe(200);
    const listed = await list.json() as { allowedEmails: { email: string }[] };
    expect(listed.allowedEmails.map((e) => e.email)).toContain("new@example.kr");

    // 삭제는 email 이 아니라 행 id 를 받는다 — DELETE ... WHERE id = ?1 이다
    const rowId = (db.prepare("SELECT id FROM allowed_emails").get() as { id: string }).id;
    const removed = await request(`/api/admin/allowed-emails/${rowId}`, {
      method: "DELETE",
      headers: { cookie: admin, ...get },
    });
    expect(removed.status).toBe(200);
    expect((db.prepare("SELECT COUNT(*) AS n FROM allowed_emails").get() as { n: number }).n).toBe(0);
  } finally { db.close(); }
});

test("allowed-emails: 중복 이메일과 형식 오류를 구분한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    db.exec("INSERT INTO allowed_emails (id, email) VALUES ('x', 'taken@jungto.org');");
    const dup = await request("/api/admin/allowed-emails", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ email: "taken@jungto.org" }),
    });
    expect(dup.status).toBe(409);

    const bad = await request("/api/admin/allowed-emails", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ email: "이건-email-아님" }),
    });
    expect(bad.status).toBe(400);
  } finally { db.close(); }
});

// ===== /api/reservations — 메모 필수 · 반납 예정일 (B-06·B-07) =====

test("reservations: 메모와 반납 예정일을 검증하고 due_at 을 저장한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    // 지부·지회·모둠 검사를 통과시킨 뒤 이 테스트가 보려는 메모·반납 예정일 검증에 집중한다.
    db.prepare("UPDATE members SET affiliation = '청년지부 · 서울 · 동부' WHERE id = 'user'").run();
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '4인용 텐트', 'rental', 2);");
    const post = (body: Record<string, unknown>) =>
      request("/api/reservations", {
        method: "POST",
        headers: { cookie: user, ...json },
        body: JSON.stringify(body),
      });

    const noMemo = await post({ item_id: 1, due_date: defaultDueDateKst() });
    expect(noMemo.status).toBe(400);
    expect(await noMemo.json()).toEqual({ error: "memo_required" });

    const blankMemo = await post({ item_id: 1, memo: "   ", due_date: defaultDueDateKst() });
    expect(blankMemo.status).toBe(400);

    const badFormat = await post({ item_id: 1, memo: "모임용", due_date: "2026/11/10" });
    expect(badFormat.status).toBe(400);
    expect(await badFormat.json()).toEqual({ error: "bad_due_date" });

    const outOfRange = await post({ item_id: 1, memo: "모임용", due_date: "2020-01-01" });
    expect(outOfRange.status).toBe(400);
    expect(await outOfRange.json()).toEqual({ error: "due_date_out_of_range" });

    const ok = await post({ item_id: 1, memo: "모임용", due_date: defaultDueDateKst() });
    expect(ok.status).toBe(201);
    const row = db.prepare("SELECT member_memo, due_at FROM reservations").get() as {
      member_memo: string;
      due_at: string | null;
    };
    expect(row.member_memo).toBe("모임용");
    expect(row.due_at).toMatch(/T14:59:59\.999Z$/);
  } finally { db.close(); }
});

test("reservations: 반납 특이사항을 저장하고 내 대여·관리자 목록에 내려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status, due_at)
       VALUES (1, 1, 'user', 1, 'rented', '2099-01-01T00:00:00.000Z');`,
    );

    const returned = await request("/api/reservations/1/return", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({ note: "  구성품 일부가 빠질 뻔함  " }),
    });
    expect(returned.status).toBe(200);
    const row = db.prepare("SELECT return_note FROM reservations WHERE id = 1").get() as {
      return_note: string | null;
    };
    expect(row.return_note).toBe("구성품 일부가 빠질 뻔함");

    const mine = await request("/api/reservations/mine", {
      headers: { cookie: user, ...get },
    });
    const mineBody = (await mine.json()) as {
      reservations: { id: number; return_note: string | null }[];
    };
    expect(mineBody.reservations.find((r) => r.id === 1)?.return_note).toBe(
      "구성품 일부가 빠질 뻔함",
    );

    const list = await request("/api/admin/reservations", {
      headers: { cookie: admin, ...get },
    });
    const listBody = (await list.json()) as {
      reservations: { id: number; return_note: string | null }[];
    };
    expect(listBody.reservations.find((r) => r.id === 1)?.return_note).toBe(
      "구성품 일부가 빠질 뻔함",
    );
  } finally { db.close(); }
});

// ===== /api/admin/reservations — 승인·거절 (B-10) =====
test("admin reservations: 승인·거절 전이와 거절 사유를 검증한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status, due_at) VALUES
        (1, 1, 'user', 1, 'pending', '2099-01-01T00:00:00.000Z'),
        (2, 1, 'user', 1, 'pending', '2099-01-01T00:00:00.000Z');`,
    );

    // 일반 회원은 승인·거절 불가
    expect((await request("/api/admin/reservations/1/approve", {
      method: "POST",
      headers: { cookie: user, ...json },
    })).status).toBe(403);

    const noReason = await request("/api/admin/reservations/2/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({}),
    });
    expect(noReason.status).toBe(400);
    expect(await noReason.json()).toEqual({ error: "reason_required" });

    const rejected = await request("/api/admin/reservations/2/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ reason: "재고 부족" }),
    });
    expect(rejected.status).toBe(200);
    expect(db.prepare("SELECT status, rejected_reason FROM reservations WHERE id = 2").get()).toMatchObject({
      status: "rejected",
      rejected_reason: "재고 부족",
    });

    const approved = await request("/api/admin/reservations/1/approve", {
      method: "POST",
      headers: { cookie: admin, ...json },
    });
    expect(approved.status).toBe(200);
    expect(db.prepare("SELECT status, decided_by FROM reservations WHERE id = 1").get()).toMatchObject({
      status: "rented",
      decided_by: "admin",
    });

    // 이미 처리된 건은 409
    const again = await request("/api/admin/reservations/1/approve", {
      method: "POST",
      headers: { cookie: admin, ...json },
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "bad_status" });
  } finally { db.close(); }
});

test("admin reservations: 일괄 승인은 여러 건을 한 번에 전이하고 결과를 나눠 돌려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 3);");
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status) VALUES
        (1, 1, 'user', 1, 'pending'),
        (2, 1, 'user', 1, 'pending'),
        (3, 1, 'user', 1, 'pending'),
        (4, 1, 'user', 1, 'rejected');`,
    );

    // 일반 회원은 일괄 승인도 불가
    expect((await request("/api/admin/reservations/approve", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({ ids: [1] }),
    })).status).toBe(403);

    // ids 없는 요청은 400
    const empty = await request("/api/admin/reservations/approve", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [] }),
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "ids_required" });

    // 중복 id 는 한 번만, 이미 처리된 건은 failed 로 남고 나머지는 승인된다.
    const res = await request("/api/admin/reservations/approve", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [1, 1, 2, 4], due_date: defaultDueDateKst() }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      approved: [1, 2],
      failed: [{ id: 4, error: "bad_status" }],
    });
    expect(
      db.prepare("SELECT id, status FROM reservations WHERE id IN (1, 2, 4) ORDER BY id").all(),
    ).toEqual([
      { id: 1, status: "rented" },
      { id: 2, status: "rented" },
      { id: 4, status: "rejected" },
    ]);

    // 전부 실패하면 409 — 첫 실패 사유를 에러 코드로 쓴다.
    const none = await request("/api/admin/reservations/approve", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [1, 4] }),
    });
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({
      error: "bad_status",
      approved: [],
      failed: [
        { id: 1, error: "bad_status" },
        { id: 4, error: "bad_status" },
      ],
    });
  } finally { db.close(); }
});

test("admin reservations: 일괄 거절은 같은 사유로 여러 건을 전이하고 결과를 나눠 돌려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 3);");
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status) VALUES
        (1, 1, 'user', 1, 'pending'),
        (2, 1, 'user', 1, 'pending'),
        (3, 1, 'user', 1, 'rented');`,
    );

    // 일반 회원은 일괄 거절도 불가
    expect((await request("/api/admin/reservations/reject", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({ ids: [1], reason: "재고 부족" }),
    })).status).toBe(403);

    // ids·사유 없는 요청은 400
    const empty = await request("/api/admin/reservations/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [], reason: "재고 부족" }),
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "ids_required" });

    const noReason = await request("/api/admin/reservations/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [1] }),
    });
    expect(noReason.status).toBe(400);
    expect(await noReason.json()).toEqual({ error: "reason_required" });

    // 중복 id 는 한 번만, 이미 처리된 건은 failed 로 남고 나머지는 거절된다.
    const res = await request("/api/admin/reservations/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [1, 1, 2, 3], reason: "재고 부족" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      rejected: [1, 2],
      failed: [{ id: 3, error: "bad_status" }],
    });
    expect(
      db.prepare("SELECT id, status, rejected_reason FROM reservations WHERE id IN (1, 2, 3) ORDER BY id").all(),
    ).toEqual([
      { id: 1, status: "rejected", rejected_reason: "재고 부족" },
      { id: 2, status: "rejected", rejected_reason: "재고 부족" },
      { id: 3, status: "rented", rejected_reason: null },
    ]);

    // 전부 실패하면 409 — 첫 실패 사유를 에러 코드로 쓴다.
    const none = await request("/api/admin/reservations/reject", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ ids: [1, 3], reason: "재고 부족" }),
    });
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({
      error: "bad_status",
      rejected: [],
      failed: [
        { id: 1, error: "bad_status" },
        { id: 3, error: "bad_status" },
      ],
    });
  } finally { db.close(); }
});

// ===== /api/admin/reservations — 반납 예정일 변경 =====
test("admin reservations: 반납 예정일 변경은 rented 건만 허용하고 날짜 범위를 검증한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    const oldUpdated = "2026-01-01T00:00:00.000Z";
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status, due_at, updated_at) VALUES
        (1, 1, 'user', 1, 'rented', '2020-01-01T14:59:59.999Z', '${oldUpdated}'),
        (2, 1, 'user', 1, 'pending', '2020-01-01T14:59:59.999Z', '${oldUpdated}'),
        (3, 1, 'user', 1, 'returned', '2020-01-01T14:59:59.999Z', '${oldUpdated}');`,
    );

    const post = (id: number | string, body: unknown, headers: Record<string, string>) =>
      request(`/api/admin/reservations/${id}/due-date`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    const adminHeaders = { cookie: admin, ...json };
    const userHeaders = { cookie: user, ...json };

    // 인증·권한
    expect((await post(1, { due_date: defaultDueDateKst() }, json)).status).toBe(401);
    expect((await post(1, { due_date: defaultDueDateKst() }, userHeaders)).status).toBe(403);

    // id·날짜 검증
    expect((await post("abc", { due_date: defaultDueDateKst() }, adminHeaders)).status).toBe(400);
    expect(await (await post(1, {}, adminHeaders)).json()).toEqual({ error: "bad_due_date" });
    expect(await (await post(1, { due_date: "  " }, adminHeaders)).json()).toEqual({ error: "bad_due_date" });
    expect(await (await post(1, { due_date: "2026/12/25" }, adminHeaders)).json()).toEqual({ error: "bad_due_date" });

    const today = kstToday();
    expect(await (await post(1, { due_date: today }, adminHeaders)).json()).toEqual({ error: "due_date_out_of_range" });
    expect(await (await post(1, { due_date: addDaysIso(today, 31) }, adminHeaders)).json()).toEqual({
      error: "due_date_out_of_range",
    });

    // 없는 건 / 잘못된 상태
    expect((await post(999, { due_date: addDaysIso(today, 1) }, adminHeaders)).status).toBe(404);
    expect(await (await post(2, { due_date: addDaysIso(today, 1) }, adminHeaders)).json()).toEqual({
      error: "bad_status",
    });
    expect(await (await post(3, { due_date: addDaysIso(today, 1) }, adminHeaders)).json()).toEqual({
      error: "bad_status",
    });

    // 경계값: 내일·30일 후 허용, due_at 은 KST 끝 ISO 로 저장되고 updated_at 은 그대로다
    const tomorrow = addDaysIso(today, 1);
    const ok = await post(1, { due_date: tomorrow }, adminHeaders);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(db.prepare("SELECT due_at, updated_at FROM reservations WHERE id = 1").get()).toEqual({
      due_at: dueAtFromKstDate(tomorrow),
      updated_at: oldUpdated,
    });

    const thirty = addDaysIso(today, 30);
    expect((await post(1, { due_date: thirty }, adminHeaders)).status).toBe(200);
    expect((db.prepare("SELECT due_at FROM reservations WHERE id = 1").get() as { due_at: string }).due_at).toBe(
      dueAtFromKstDate(thirty),
    );

    // 연체 파생 해제 — overdue 필터에서 빠진다
    const overdue = await request("/api/admin/reservations?status=overdue", {
      headers: { cookie: admin, ...get },
    });
    expect((await overdue.json() as { reservations: { id: number }[] }).reservations).toEqual([]);
    // 다른 상태의 행은 그대로다
    expect(db.prepare("SELECT due_at FROM reservations WHERE id = 2").get()).toEqual({
      due_at: "2020-01-01T14:59:59.999Z",
    });
  } finally { db.close(); }
});

test("admin reservations: pending·rejected 상태로 목록을 거를 수 있다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    db.exec(
      `INSERT INTO reservations (id, item_id, member_id, qty, status) VALUES
        (1, 1, 'user', 1, 'pending'),
        (2, 1, 'user', 1, 'rejected');`,
    );
    const pending = await request("/api/admin/reservations?status=pending", {
      headers: { cookie: admin, ...get },
    });
    expect(pending.status).toBe(200);
    expect((await pending.json() as { reservations: { id: number }[] }).reservations.map((r) => r.id)).toEqual([1]);

    const rejected = await request("/api/admin/reservations?status=rejected", {
      headers: { cookie: admin, ...get },
    });
    expect((await rejected.json() as { reservations: { id: number }[] }).reservations.map((r) => r.id)).toEqual([2]);
  } finally { db.close(); }
});

// ===== /api/admin/reembed-all =====

test("reembed-all: 관리자만 실행할 수 있고 물품 목록을 되돌려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    db.exec("INSERT INTO items (id, name) VALUES (1, '빔 프로젝터'), (2, '등산 배낭');");

    // AI 바인딩이 없으면 embedItem 이 실패를 삼키므로 물품 수는 그대로다 — 실행은 성공해야 한다
    const res = await request("/api/admin/reembed-all", { method: "POST", headers: { cookie: admin, ...get } });
    expect(res.status).toBe(200);
    const body = await res.json() as { processed: number; next_after: number | null };
    expect(body).toEqual({ processed: 2, next_after: null });
    // 실패해도 데이터는 온전히 남는다
    expect((db.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number }).n).toBe(2);

    // 배치를 다 채우면 커서가 남아야 한다 — 클라이언트가 다음 페이지를 돌린다.
    // 경계 상수(EMBEDS_PER_CALL=15)를 99로 바꾸면 이 단언이 깨진다.
    db.exec(`INSERT INTO items (name)
             SELECT '물품' || value FROM json_each('[3,4,5,6,7,8,9,10,11,12,13,14,15]');`);
    const full = await request("/api/admin/reembed-all", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ all: true }),
    });
    const fullBody = await full.json() as { processed: number; next_after: number | null };
    expect(fullBody.processed).toBe(15);
    expect(fullBody.next_after).not.toBeNull();
  } finally { db.close(); }
});

// ===== /api/admin/categories =====

test("admin categories: 관리자만 만들���� 수 있고 물품 태그가 함께 붙는다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const created = await request("/api/admin/categories", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ name: "회의장비" }),
    });
    expect(created.status).toBe(201);
    expect((db.prepare("SELECT COUNT(*) AS n FROM categories").get() as { n: number }).n).toBe(1);

    const dup = await request("/api/admin/categories", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ name: "회의장비" }),
    });
    expect(dup.status).toBe(409);

    // 일반 회원은 403 — 권한 메타 테스트와 별개로 본문 검증에 걸리지 않는지도 본다
    const user = await member("user", "user");
    expect((await request("/api/admin/categories", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({ name: "무단" }),
    })).status).toBe(403);
  } finally { db.close(); }
});

test("admin categories: 이름을 고치면 물품의 FTS 태그도 따라간다", async () => {
  // tag 는 FTS 텍스트의 일부다 — 여기서 어긋나면 검색 결과가 밀린다
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    db.exec("INSERT INTO categories (id, name) VALUES (1, '옛이름');");
    db.exec("INSERT INTO items (id, name) VALUES (1, '빔 프로젝터');");
    db.exec("INSERT INTO item_categories (item_id, category_id) VALUES (1, 1);");
    db.exec("INSERT INTO items_fts (rowid, name, description, location, tags) VALUES (1, '빔 프로젝터', '', '', '옛이름');");

    const res = await request("/api/admin/categories/1", {
      method: "PATCH",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ name: "새이름" }),
    });
    expect(res.status).toBe(200);
    // 색인 태그는 그 시점 카테고리 이름의 복사본이다 — 이름만 고치면 새 이름으로 검색해도
    // 물품이 안 나온다. renameCategory 가 같은 batch 에서 색인까지 다시 만든다.
    const fts = db.prepare("SELECT tags FROM items_fts WHERE rowid = 1").get() as { tags: string };
    expect(fts.tags).toBe("새이름");
  } finally { db.close(); }
});

test("admin categories: 삭제하면 물품은 남고 FTS 태그에서만 빠진다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    db.exec("INSERT INTO categories (id, name) VALUES (1, '캠핑');");
    db.exec("INSERT INTO items (id, name) VALUES (1, '버너');");
    db.exec("INSERT INTO item_categories (item_id, category_id) VALUES (1, 1);");
    db.exec("INSERT INTO items_fts (rowid, name, description, location, tags) VALUES (1, '버너', '', '', '캠핑');");

    const res = await request("/api/admin/categories/1", {
      method: "DELETE",
      headers: { cookie: admin, ...json },
    });
    expect(res.status).toBe(200);
    // 조인 행은 CASCADE 로 사라지지만 items_fts 는 남는다 — 삭제 전에 확보한 물품 id 로
    // 색인에서도 이름을 빼야 옛 이름으로 검색했을 때 유령이 남지 않는다
    const fts = db.prepare("SELECT tags FROM items_fts WHERE rowid = 1").get() as { tags: string };
    expect(fts.tags).toBe("");
    expect((db.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM item_categories").get() as { n: number }).n).toBe(0);
  } finally { db.close(); }
});
// ===== /api/admin/items — 위치 정규화·생애주기 (0005) =====

test("admin items: 등록 시 위치 이름이 locations 로 정규화되고 단건 조회가 이름으로 돌아온다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const admin = await member("admin", "admin");
    const created = await request("/api/admin/items", {
      method: "POST",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({
        name: "버너",
        // 예전 status: 'repair' 는 수량 축(qty_repair)으로 내려갔다
        lifecycle: "active",
        total_qty: 3,
        qty_repair: 1,
        location: "B창고",
        kind: "rental",
      }),
    });
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: number };

    // 위치는 이름이 아니라 사전 행을 가리킨다 — API 는 다시 이름으로 풀어 내려준다
    const row = db.prepare("SELECT location_id, qty_repair, lifecycle FROM items WHERE id = ?1").get(id) as
      { location_id: number; qty_repair: number; lifecycle: string };
    expect(row.lifecycle).toBe("active");
    expect(row.qty_repair).toBe(1);
    expect(
      (db.prepare("SELECT name FROM locations WHERE id = ?1").get(row.location_id) as { name: string }).name,
    ).toBe("B창고");

    const detail = await request(`/api/admin/items/${id}`, { headers: { cookie: admin, ...get } });
    expect(detail.status).toBe(200);
    const { item } = await detail.json() as {
      item: { location: string | null; lifecycle: string; qty_repair: number; rentable_qty?: number };
    };
    expect(item.location).toBe("B창고");
    expect(item.lifecycle).toBe("active");
    expect(item.qty_repair).toBe(1);

    // 같은 위치 이름으로 수정해도 사전에 중복 행이 생기지 않는다
    const updated = await request(`/api/admin/items/${id}`, {
      method: "PUT",
      headers: { cookie: admin, ...json },
      body: JSON.stringify({ location: "B창고", lifecycle: "retired", qty_repair: 0 }),
    });
    expect(updated.status).toBe(200);
    expect((db.prepare("SELECT COUNT(*) AS n FROM locations").get() as { n: number }).n).toBe(1);
    expect(
      (db.prepare("SELECT lifecycle FROM items WHERE id = ?1").get(id) as { lifecycle: string }).lifecycle,
    ).toBe("retired");
  } finally { db.close(); }
});

// ===== PUT /api/me/profile — 지부·지회·모둠 필수 =====

test("profile: 지부·지회·모둠 조합을 검증하고 소속 문자열을 만든다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    const put = (body: Record<string, unknown>) =>
      request("/api/me/profile", {
        method: "PUT",
        headers: { cookie: user, ...json },
        body: JSON.stringify(body),
      });
    const base = { name: "김하늘", phone: "010-1234-5678" };

    // 지부·지회·모둠은 선택이 아니다 — 누락·잘못된 조합은 저장 전에 거부한다
    expect((await put(base)).status).toBe(400);
    expect((await put({ ...base, division: "청년지부" })).status).toBe(400);
    expect((await put({ ...base, division: "청년지부", branch: "서울" })).status).toBe(400);
    expect(
      (await put({ ...base, division: "청년지부", branch: "서울", group: "부산/경남" })).status,
    ).toBe(400);
    expect((await put({ ...base, division: "대중지부", branch: "", group: "해운대" })).status).toBe(
      400,
    );
    expect(
      (db.prepare("SELECT affiliation FROM members WHERE id = 'user'").get() as { affiliation: string | null })
        .affiliation,
    ).toBeNull();

    const ok = await put({ ...base, division: "청년지부", branch: "남부", group: "부산/경남" });
    expect(ok.status).toBe(200);
    expect(db.prepare("SELECT name, phone, affiliation FROM members WHERE id = 'user'").get()).toMatchObject({
      name: "김하늘",
      phone: "010-1234-5678",
      affiliation: "청년지부 · 남부 · 부산/경남",
    });

    // 대중지부는 목록에 없는 지회·모둠을 그대로 저장한다
    const custom = await put({ ...base, division: "대중지부", branch: "부산", group: "해운대" });
    expect(custom.status).toBe(200);
    expect(
      (db.prepare("SELECT affiliation FROM members WHERE id = 'user'").get() as { affiliation: string })
        .affiliation,
    ).toBe("대중지부 · 부산 · 해운대");
  } finally { db.close(); }
});

test("profile: division 없이 오는 예전 클라이언트는 청년지부로 저장한다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    const res = await request("/api/me/profile", {
      method: "PUT",
      headers: { cookie: user, ...json },
      body: JSON.stringify({
        name: "김하늘",
        phone: "010-1234-5678",
        branch: "서울",
        group: "동부",
      }),
    });
    expect(res.status).toBe(200);
    expect(
      (db.prepare("SELECT affiliation FROM members WHERE id = 'user'").get() as { affiliation: string })
        .affiliation,
    ).toBe("청년지부 · 서울 · 동부");
  } finally { db.close(); }
});

test("reservations: 지회·모둠이 없는 회원은 신청할 수 없다", async () => {
  const { db, request, member } = httpFixture();
  try {
    // fixture 회원은 연락처가 있지만 소속은 없다 — 화면 가드를 우회한 직접 호출도 막힌다
    const user = await member("user", "user");
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    const res = await request("/api/reservations", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({ item_id: 1, memo: "모임용", due_date: defaultDueDateKst() }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "affiliation_required" });
  } finally { db.close(); }
});

// ===== /api/reservations/batch — 장바구니 묶음 신청 =====

test("reservations batch: 여러 물품을 한 번에 신청하고 항목별 결과를 돌려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    db.prepare("UPDATE members SET affiliation = '청년지부 · 서울 · 동부' WHERE id = 'user'").run();
    db.exec(
      `INSERT INTO items (id, name, kind, total_qty) VALUES
        (1, '4인용 텐트', 'rental', 2),
        (2, '랜턴', 'rental', 1);`,
    );

    const res = await request("/api/reservations/batch", {
      method: "POST",
      headers: { cookie: user, ...json },
      body: JSON.stringify({
        items: [
          { item_id: 1, qty: 2 },
          { item_id: 2, qty: 1 },
          // 없는 물품 — 부분 성공이 성립하는지 확인한다
          { item_id: 999, qty: 1 },
        ],
        memo: "행사 준비",
        due_date: defaultDueDateKst(),
      }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as { results: CartReservationResult[] };
    // 응답 순서는 요청 순서와 같다 — 화면이 실패 줄을 그대로 매칭한다
    expect(body.results.map((result) => [result.item_id, result.ok])).toEqual([
      [1, true],
      [2, true],
      [999, false],
    ]);
    const missing = body.results[2];
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe("not_found");

    // 성공한 물품은 저장되고, 실패한 항목은 아무 행도 만들지 않는다
    const rows = db
      .prepare(
        "SELECT item_id, qty, status, member_memo, group_id FROM reservations ORDER BY item_id",
      )
      .all() as {
      item_id: number;
      qty: number;
      status: string;
      member_memo: string;
      group_id: string;
    }[];
    expect(rows.map((row) => [row.item_id, row.qty, row.status])).toEqual([
      [1, 2, "pending"],
      [2, 1, "pending"],
    ]);
    expect(rows.every((row) => row.member_memo === "행사 준비")).toBe(true);
    // 한 물품의 pending/reserved 만 같은 group_id — 물품마다 독립 신청이다
    expect(new Set(rows.map((row) => row.group_id)).size).toBe(2);
  } finally { db.close(); }
});

test("reservations batch: 요청 모양을 검증하고 전부 실패해도 항목별 사유를 돌려준다", async () => {
  const { db, request, member } = httpFixture();
  try {
    const user = await member("user", "user");
    db.prepare("UPDATE members SET affiliation = '청년지부 · 서울 · 동부' WHERE id = 'user'").run();
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (1, '텐트', 'rental', 2);");
    // 3번은 반납을 기다리는 예약이 이미 자리를 다 차지했다 — 신규 예약도 마감.
    db.exec("INSERT INTO items (id, name, kind, total_qty) VALUES (3, '무선 마이크', 'rental', 1);");
    db.exec(
      "INSERT INTO reservations (item_id, member_id, qty, status) VALUES (3, 'user', 1, 'reserved');",
    );

    const post = (body: Record<string, unknown>) =>
      request("/api/reservations/batch", {
        method: "POST",
        headers: { cookie: user, ...json },
        body: JSON.stringify(body),
      });

    const empty = await post({ items: [], memo: "모임용" });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "empty_cart" });

    const duplicated = await post({
      items: [
        { item_id: 1, qty: 1 },
        { item_id: 1, qty: 1 },
      ],
      memo: "모임용",
    });
    expect(duplicated.status).toBe(400);
    expect(await duplicated.json()).toEqual({ error: "duplicate_item" });

    const tooMany = await post({
      items: Array.from({ length: 21 }, (_, index) => ({
        item_id: index + 1,
        qty: 1,
      })),
      memo: "모임용",
    });
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toMatchObject({ error: "too_many_items" });

    const badQty = await post({ items: [{ item_id: 1, qty: 0 }], memo: "모임용" });
    expect(badQty.status).toBe(400);
    expect(await badQty.json()).toEqual({ error: "bad_qty" });

    const noMemo = await post({ items: [{ item_id: 1, qty: 1 }] });
    expect(noMemo.status).toBe(400);
    expect(await noMemo.json()).toEqual({ error: "memo_required" });

    const badDue = await post({
      items: [{ item_id: 1, qty: 1 }],
      memo: "모임용",
      due_date: "2020-01-01",
    });
    expect(badDue.status).toBe(400);
    expect(await badDue.json()).toEqual({ error: "due_date_out_of_range" });

    // 전부 실패 — 요청 자체는 성립하므로 200, 본문이 항목별 사유를 담는다
    const none = await post({
      items: [{ item_id: 3, qty: 1 }],
      memo: "모임용",
      due_date: defaultDueDateKst(),
    });
    expect(none.status).toBe(200);
    const noneBody = (await none.json()) as { results: CartReservationResult[] };
    expect(noneBody.results[0]).toMatchObject({
      item_id: 3,
      ok: false,
      error: "queue_full",
      max_request: 0,
    });
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE item_id = 3").get() as {
        n: number;
      }).n,
    ).toBe(1);
  } finally { db.close(); }
});
