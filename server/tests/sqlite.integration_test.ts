// 실 SQLite(node:sqlite) 통합 테스트 — 스텁이 흉내낼 수 없는 SQL 동작을 검증한다.
// 스텁 테스트(*.service_test.ts)가 "어떤 SQL을 날리는가"를 단언한다면, 여기선 그 SQL이
// 실제로 무슨 행동을 하는가를 검증한다. 대상:
//   - 대여 가드 INSERT (동시성 안전성의 핵심 — 스텁으로는 절대 검증 못 함)
//   - 마지막 관리자 보호 가드 UPDATE
//   - 물품 등록·수정의 batch 원자성 + items_fts 동기화
// 스키마는 실제 D1 마이그레이션 파일(migrations-d1/)을 그대로 실행해 만든다 —
// 테스트용 DDL 사본이 프로덕션 스키마와 어긋나는 것을 막는다.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { test, expect } from "vitest";
import { createReservation, cancelReservation, cancelReservationByAdmin, returnReservation, listReservations, getMyReservations, approveReservation, rejectReservation, changeReservationDueDate } from "../src/services/reservations.service.ts";
import { withdrawMember, setMemberRole, deleteMemberRegistration } from "../src/services/members.service.ts";
import { createItem, updateItem, deleteItem } from "../src/services/items.service.ts";
import { renameCategory, deleteCategory } from "../src/services/categories.service.ts";
import { listItems } from "../src/services/search.service.ts";
import {
  answerInquiry,
  createInquiry,
  getInquiryForViewer,
  listInquiriesForAdmin,
  listMyInquiries,
} from "../src/services/inquiries.service.ts";
import type { Sql } from "../src/db.ts";

// workers-types 의 전역 URL 과 Node 의 url.URL 이 서로 다른 타입이라 href 문자열로 넘긴다
// 마이그레이션 파일명은 하드코딩하지 않는다 — 새 파일이 자동으로 테스트 스키마에 적용된다.
const migrationsDir = new URL("../../migrations-d1/", import.meta.url);
const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const readMigration = (name: string) =>
  readFileSync(new URL(name, migrationsDir), "utf8");
const schema = migrationFiles.map(readMigration).join("\n");
// 0012 이전 스키마 — 데이터 마이그레이션 테스트가 초과 pending 을 심고 0012 만 적용한다.
const schemaBefore0012 = migrationFiles
  .filter((name) => name < "0012")
  .map(readMigration)
  .join("\n");
const migration0012 = readMigration("0012_reservation_queue.sql");
// 0015 이전 스키마 — 소속 3단 마이그레이션을 실제 데이터로 검증한다.
const schemaBefore0015 = migrationFiles
  .filter((name) => name < "0015")
  .map(readMigration)
  .join("\n");
const migration0015 = readMigration("0015_affiliation_division.sql");

// node:sqlite를 Sql 어댑터로 — db.ts(getDb)와 같은 시그니처. 번호 파라미터(?1)는
// 전달 순서대로 묶인다는 것이 D1 과 같다(본 파일 상단에서 실증).
function sqliteSql(db: DatabaseSync): Sql {
  const run = (sql: string, params: unknown[] = []): Record<string, unknown>[] =>
    db.prepare(sql).all(...(params as SQLInputValue[])) as Record<string, unknown>[];
  return {
    query: <T>(sql: string, params: unknown[] = []) =>
      Promise.resolve(run(sql, params) as T[]),
    batch: async <T>(stmts: { sql: string; params?: unknown[] }[]) => {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => run(s.sql, s.params ?? []));
        db.exec("COMMIT");
        return out as unknown as T[][];
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return db;
}

// === 픽스처 헬퍼 ===

let seq = 0;
function addMember(db: DatabaseSync, role: "user" | "admin", deactivated = false) {
  const id = `m${++seq}`;
  db.prepare("INSERT INTO members (id, email, name, role, deactivated_at) VALUES (?1, ?2, ?3, ?4, ?5)")
    .run(id, `${id}@jungto.org`, `회원${seq}`, role, deactivated ? "2026-01-01T00:00:00.000Z" : null);
  return id;
}

function addItem(db: DatabaseSync, opts: { total_qty?: number; qty_repair?: number; lifecycle?: string; kind?: string } = {}) {
  const r = db.prepare(
    `INSERT INTO items (name, lifecycle, total_qty, qty_repair, kind)
     VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id`,
  ).all(`물품${++seq}`, opts.lifecycle ?? "active", opts.total_qty ?? 2, opts.qty_repair ?? 0, opts.kind ?? "rental");
  return Number((r as unknown as { id: number }[])[0].id);
}

// 위치는 0005 부터 locations 참조다 — 이름으로 사전을 upsert 하고 물품에 붙인다
function setLocation(db: DatabaseSync, itemId: number, name: string) {
  db.prepare("INSERT INTO locations (name) VALUES (?1) ON CONFLICT (name) DO NOTHING").run(name);
  db.prepare(
    "UPDATE items SET location_id = (SELECT id FROM locations WHERE name = ?1) WHERE id = ?2",
  ).run(name, itemId);
}

function rent(db: DatabaseSync, itemId: number, memberId: string, qty = 1, status = "rented") {
  db.prepare("INSERT INTO reservations (item_id, member_id, qty, status) VALUES (?1, ?2, ?3, ?4)")
    .run(itemId, memberId, qty, status);
}

// 신청 결과(최대 2세그먼트)에서 첫 행 id. 실패면 테스트를 즉시 깨뜨린다.
function firstReservationId(
  result: Awaited<ReturnType<typeof createReservation>>,
): number {
  if (!("ok" in result)) {
    throw new Error(`createReservation 실패: ${result.error}`);
  }
  return result.segments[0].id;
}

const env = {} as never; // embedItem 은 env.AI 부재 실패를 삼킨다 — 등록·수정은 성공해야 한다

// ===== 대여 가드 INSERT =====

test("가드 INSERT: 여유 수량 안이면 pending 으로 신청된다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");

  const result = await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 1 });

  expect("ok" in result).toEqual(true);
  if (!("ok" in result)) return;
  expect(result.segments).toHaveLength(1);
  expect(result.segments[0]).toMatchObject({ status: "pending", qty: 1 });
  const rows = db.prepare("SELECT qty, status FROM reservations").all() as { qty: number; status: string }[];
  expect(rows).toEqual([{ qty: 1, status: "pending" }]);
});

// ===== 반납 예정일·연체 파생 (B-06·B-08) =====

test("반납 예정일: due_at 을 저장하고 is_overdue 를 파생한다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  const sql = sqliteSql(db);

  const dueAt = "2026-11-10T14:59:59.999Z";
  await createReservation(sql, { itemId, memberId, memo: "모임용", qty: 1, dueAt });

  const stored = db.prepare("SELECT due_at FROM reservations").get() as { due_at: string };
  expect(stored.due_at).toBe(dueAt);

  const mine = await getMyReservations(sql, memberId);
  expect(mine[0]).toMatchObject({ due_at: dueAt, is_overdue: false });

  // 과거 기한의 대여 중 행 — 연체 파생과 overdue 필터의 대상이다
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at)
     VALUES (?1, ?2, 1, 'rented', '2020-01-01T14:59:59.999Z')`,
  ).run(itemId, memberId);

  const listed = await listReservations(sql, null);
  expect(listed.reservations.filter((row) => row.is_overdue)).toHaveLength(1);

  const overdue = await listReservations(sql, "overdue");
  expect(overdue.reservations).toHaveLength(1);
  expect(overdue.reservations[0].is_overdue).toBe(true);
  expect(overdue.reservations[0].due_at).toBe("2020-01-01T14:59:59.999Z");
});

test("반납 예정일 변경: rented 건만 바꾸고 연체 파생·overdue 필터가 즉시 따라온다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  const sql = sqliteSql(db);
  const oldUpdated = "2026-01-01T00:00:00.000Z";
  db.prepare(
    `INSERT INTO reservations (id, item_id, member_id, qty, status, due_at, updated_at)
     VALUES (1, ?1, ?2, 1, 'rented', '2020-01-01T14:59:59.999Z', ?3)`,
  ).run(itemId, memberId, oldUpdated);
  db.prepare(
    `INSERT INTO reservations (id, item_id, member_id, qty, status, due_at, updated_at)
     VALUES (2, ?1, ?2, 1, 'pending', '2020-01-01T14:59:59.999Z', ?3)`,
  ).run(itemId, memberId, oldUpdated);

  expect((await listReservations(sql, "overdue")).reservations).toHaveLength(1);

  const newDue = "2099-01-01T14:59:59.999Z";
  expect(await changeReservationDueDate(sql, 1, newDue)).toEqual({ ok: true });
  expect(
    db.prepare("SELECT due_at, updated_at FROM reservations WHERE id = 1").get(),
  ).toEqual({ due_at: newDue, updated_at: oldUpdated });

  expect((await listReservations(sql, "overdue")).reservations).toHaveLength(0);
  const mine = await getMyReservations(sql, memberId);
  expect(mine.find((row) => row.id === 1)).toMatchObject({
    due_at: newDue,
    is_overdue: false,
  });

  expect(await changeReservationDueDate(sql, 2, newDue)).toEqual({ error: "bad_status" });
  expect(await changeReservationDueDate(sql, 999, newDue)).toEqual({ error: "not_found" });
  expect(
    (db.prepare("SELECT due_at FROM reservations WHERE id = 2").get() as { due_at: string }).due_at,
  ).toBe("2020-01-01T14:59:59.999Z");
});

// ===== 대여 이력 보존 (0004_rental_history) =====

test("이력 보존: 대여 시점의 물품명·위치가 스냅샷으로 남는다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  db.prepare("UPDATE items SET name = '프로젝터' WHERE id = ?1").run(itemId);
  setLocation(db, itemId, "3층 자료실");

  await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 1 });

  const row = db
    .prepare("SELECT item_name_snapshot, item_location_snapshot FROM reservations WHERE item_id = ?1")
    .get(itemId) as { item_name_snapshot: string | null; item_location_snapshot: string | null };
  expect(row).toEqual({ item_name_snapshot: "프로젝터", item_location_snapshot: "3층 자료실" });
});

test("이력 보존: 물품이 개명돼도 이미 쌓인 대여 행의 스냅샷은 안 바뀐다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  const nameAtRent = (db.prepare("SELECT name FROM items WHERE id = ?1").get(itemId) as { name: string }).name;

  await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 1 });
  db.prepare("UPDATE items SET name = '프로젝터 (Epson EF-12)' WHERE id = ?1").run(itemId);
  setLocation(db, itemId, "4층");

  // 이력 화면이 읽는 값(스냅샷 우선)은 대여 당시 이름 그대로이고, 현재 값만 바뀌어야 한다
  const list = await listReservations(sqliteSql(db), null);
  expect(list.reservations[0].item_name).toBe(nameAtRent);
  expect(list.reservations[0].item_location_snapshot).toBeNull();

  const [cur] = (await sqliteSql(db).query<{ name: string }>("SELECT name FROM items WHERE id = ?1", [itemId]));
  expect(cur.name).toBe("프로젝터 (Epson EF-12)");
});

test("이력 보존: 반납 시각은 returned_at 에만 담긴다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");

  const created = await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 1 });
  const resId = firstReservationId(created);
  const sql = sqliteSql(db);
  const read = () => db.prepare("SELECT status, returned_at FROM reservations WHERE id = ?1").get(resId) as
    { status: string; returned_at: string | null };

  expect(read()).toEqual({ status: "pending", returned_at: null });
  expect(await approveReservation(sql, resId, adminId)).toEqual({ ok: true });
  expect(read()).toEqual({ status: "rented", returned_at: null });

  expect(await returnReservation(sql, resId, adminId)).toEqual({ ok: true });
  const after = read();
  expect(after.status).toBe("returned");
  expect(after.returned_at).toBeTruthy();
});

test("이력 보존: 취소는 반납이므로 returned_at 이 채워지지 않는다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");

  const created = await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 1 });
  const resId = firstReservationId(created);

  expect(await cancelReservation(sqliteSql(db), resId, memberId)).toEqual({ ok: true });
  const after = db.prepare("SELECT status, returned_at FROM reservations WHERE id = ?1").get(resId) as
    { status: string; returned_at: string | null };
  expect(after).toEqual({ status: "cancelled", returned_at: null });
});

test("대여 중 건은 회원이 취소할 수 없고 관리자 취소는 사진을 보존한다", async () => {
  const db = freshDb();
  const itemId = addItem(db);
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");
  const sql = sqliteSql(db);

  const created = await createReservation(sql, {
    itemId,
    memberId,
    memo: null,
    qty: 1,
  });
  const resId = firstReservationId(created);
  expect(await approveReservation(sql, resId, adminId)).toEqual({ ok: true });
  db.prepare(
    `INSERT INTO reservation_photos (reservation_id, r2_key, sort_order, uploaded_role, uploaded_by)
     VALUES (?1, 'reservations/1/proof.webp', 1, 'admin', ?2)`,
  ).run(resId, adminId);

  // 회원 취소 — rented 는 거절된다.
  expect(await cancelReservation(sql, resId, memberId)).toEqual({
    error: "bad_status",
  });
  expect(
    db.prepare("SELECT status FROM reservations WHERE id = ?1").get(resId),
  ).toEqual({ status: "rented" });

  // 관리자 취소 — 성공하고 반납 사진은 증빙으로 남는다.
  expect(await cancelReservationByAdmin(sql, resId, adminId)).toEqual({ ok: true });
  expect(
    db.prepare("SELECT status FROM reservations WHERE id = ?1").get(resId),
  ).toEqual({ status: "cancelled" });
  expect(
    db
      .prepare("SELECT COUNT(*) AS n FROM reservation_photos WHERE reservation_id = ?1")
      .get(resId),
  ).toEqual({ n: 1 });
});

test("가드 INSERT: 재고를 넘으면 사전검사 too_many — 행이 남지 않는다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 2 });
  const memberId = addMember(db, "user");

  expect(
    await createReservation(sqliteSql(db), { itemId, memberId, memo: null, qty: 3 }),
  ).toEqual(
    {
      error: "too_many",
      rentable: 2,
    },
  );
  expect(
    (db.prepare("SELECT COUNT(*) n FROM reservations").all() as { n: number }[])[0].n,
  ).toEqual(
    0,
  );
});

test("승인 가드: 남은 수량 1을 두 신청이 겹쳐 승인하면 하나만 성공한다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 1 });
  const a = addMember(db, "user");
  const b = addMember(db, "user");
  const admin = addMember(db, "admin");
  const sql = sqliteSql(db);

  // R=1 — A 는 pending(재고 점유), B 는 대기열 reserved 가 된다.
  const createdA = await createReservation(sql, { itemId, memberId: a, memo: null, qty: 1 });
  const createdB = await createReservation(sql, { itemId, memberId: b, memo: null, qty: 1 });
  expect("ok" in createdA).toBe(true);
  expect("ok" in createdB).toBe(true);
  const idA = firstReservationId(createdA);
  const idB = firstReservationId(createdB);

  // 승인 시점에 원자적으로 재고를 다시 센다 — 두 번째 승인은 no_availability.
  expect(await approveReservation(sql, idA, admin)).toEqual({ ok: true });
  expect(await approveReservation(sql, idB, admin)).toEqual({
    error: "no_availability",
  });

  const rows = db
    .prepare("SELECT id, member_id, status FROM reservations ORDER BY id")
    .all();
  expect(rows).toEqual([
    { id: idA, member_id: a, status: "rented" },
    { id: idB, member_id: b, status: "reserved" },
  ]);
});

// ===== 예약 대기열 (0012) =====

test("신청 분해: R=10, 대여 5, 요청 10 → pending 5 + reserved 5", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 10 });
  const memberId = addMember(db, "user");
  for (let i = 0; i < 5; i++) rent(db, itemId, memberId, 1, "rented");

  const result = await createReservation(sqliteSql(db), {
    itemId,
    memberId,
    memo: null,
    qty: 10,
  });

  expect("ok" in result).toBe(true);
  if (!("ok" in result)) return;
  expect(result.segments.map((s) => [s.status, s.qty])).toEqual([
    ["pending", 5],
    ["reserved", 5],
  ]);
  const rows = db
    .prepare(
      "SELECT status, qty, group_id FROM reservations WHERE group_id = ?1 ORDER BY id",
    )
    .all(result.group_id) as { status: string; qty: number; group_id: string }[];
  expect(rows).toEqual([
    { status: "pending", qty: 5, group_id: result.group_id },
    { status: "reserved", qty: 5, group_id: result.group_id },
  ]);
});

test("신청 분해: 대기열이 가득 차면 queue_full — 행이 남지 않는다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 10 });
  const memberId = addMember(db, "user");
  for (let i = 0; i < 10; i++) rent(db, itemId, memberId, 1, "reserved");

  expect(
    await createReservation(sqliteSql(db), {
      itemId,
      memberId,
      memo: null,
      qty: 1,
    }),
  ).toEqual({ error: "queue_full", max_request: 0, rentable: 10 });

  const count = (db.prepare("SELECT COUNT(*) n FROM reservations").get() as { n: number }).n;
  expect(count).toBe(10);
});

test("예약 승인: 자리가 있으면 reserved → rented, 없으면 no_availability", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 2 });
  const a = addMember(db, "user");
  const b = addMember(db, "user");
  const admin = addMember(db, "admin");
  const sql = sqliteSql(db);

  // R=2, rented=1, reserved=1 → 승인 가능
  rent(db, itemId, a, 1, "rented");
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at)
     VALUES (?1, ?2, 1, 'reserved', NULL)`,
  ).run(itemId, b);
  const reservedId = Number(
    (db.prepare("SELECT id FROM reservations WHERE status = 'reserved'").get() as { id: number }).id,
  );
  expect(await approveReservation(sql, reservedId, admin, "2099-01-01T00:00:00.000Z")).toEqual({
    ok: true,
  });

  // R=2, rented=2, reserved=1 → 자리 없음
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at)
     VALUES (?1, ?2, 1, 'reserved', NULL)`,
  ).run(itemId, b);
  const blockedId = Number(
    (db.prepare("SELECT MAX(id) id FROM reservations").get() as { id: number }).id,
  );
  expect(await approveReservation(sql, blockedId, admin, "2099-01-01T00:00:00.000Z")).toEqual({
    error: "no_availability",
  });
});

test("관리자 목록: 대기 건은 FIFO, reserved 승인 가능 여부를 계산한다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const a = addMember(db, "user");
  const b = addMember(db, "user");
  rent(db, itemId, a, 1, "rented");
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at, created_at)
     VALUES (?1, ?2, 1, 'reserved', NULL, '2026-01-01T00:00:00.000Z')`,
  ).run(itemId, b);
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at, created_at)
     VALUES (?1, ?2, 1, 'reserved', NULL, '2026-01-02T00:00:00.000Z')`,
  ).run(itemId, a);

  const list = await listReservations(sqliteSql(db), "reserved");
  // 오래된 순
  expect(list.reservations.map((row) => row.member_id)).toEqual([b, a]);
  // R=3, rented=1 → 각 예약 1개는 승인 가능
  expect(list.reservations.every((row) => row.approvable)).toBe(true);

  // 대여를 2개 더 늘리면 자리가 없다 (1+1+2 > 3)
  rent(db, itemId, a, 2, "rented");
  const blocked = await listReservations(sqliteSql(db), "reserved");
  expect(blocked.reservations.every((row) => row.approvable)).toBe(false);
});

test("수량 가드: 예약 대기 수량보다 보유를 줄일 수 없다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 5 });
  const memberId = addMember(db, "user");
  rent(db, itemId, memberId, 3, "reserved");

  expect(await updateItem(sqliteSql(db), env, itemId, { total_qty: 2 })).toEqual({
    error: "reserved_qty_constraint",
  });
  expect(await updateItem(sqliteSql(db), env, itemId, { total_qty: 3 })).toEqual({
    ok: true,
  });
});

test("탈퇴: pending/reserved 는 취소되고 rented 는 유지된다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const memberId = addMember(db, "user");
  rent(db, itemId, memberId, 1, "pending");
  rent(db, itemId, memberId, 1, "reserved");
  rent(db, itemId, memberId, 1, "rented");

  expect(await withdrawMember(sqliteSql(db), memberId)).toEqual({ ok: true });

  const rows = db
    .prepare("SELECT status, qty FROM reservations ORDER BY status")
    .all() as { status: string; qty: number }[];
  expect(rows).toEqual([
    { status: "cancelled", qty: 1 },
    { status: "cancelled", qty: 1 },
    { status: "rented", qty: 1 },
  ]);
});

test("탈퇴 실패(last_admin)는 대기 예약을 취소하지 않는다", async () => {
  const db = freshDb();
  const admin = addMember(db, "admin");
  const itemId = addItem(db);
  rent(db, itemId, admin, 1, "pending");

  expect(await withdrawMember(sqliteSql(db), admin)).toEqual({ error: "last_admin" });

  const status = (db.prepare("SELECT status FROM reservations").get() as { status: string }).status;
  expect(status).toBe("pending");
});

test("승인·거절: 처리자와 신청 시점의 소속 스냅샷을 남긴다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 2 });
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");
  db.prepare("UPDATE members SET affiliation = '서울지부' WHERE id = ?1").run(memberId);
  const sql = sqliteSql(db);

  const approved = await createReservation(sql, {
    itemId,
    memberId,
    memo: "모임용",
    qty: 1,
  });
  const approvedId = firstReservationId(approved);

  const pendingList = await listReservations(sql, "pending");
  expect(pendingList.reservations[0]).toMatchObject({
    status: "pending",
    member_affiliation_snapshot: "서울지부",
  });

  // 신청 후 프로필 소속이 바뀌어도 이력의 스냅샷은 유지된다
  db.prepare("UPDATE members SET affiliation = '부산지부' WHERE id = ?1").run(memberId);

  expect(await approveReservation(sql, approvedId, adminId)).toEqual({ ok: true });
  const rented = (await listReservations(sql, "rented")).reservations[0];
  expect(rented).toMatchObject({
    status: "rented",
    member_affiliation: "부산지부",
    member_affiliation_snapshot: "서울지부",
  });
  expect(rented.decided_by_name).toBeTruthy();
  expect(rented.decided_at).toBeTruthy();

  const rejected = await createReservation(sql, {
    itemId,
    memberId,
    memo: "두 번째 신청",
    qty: 1,
  });
  const rejectedId = firstReservationId(rejected);
  expect(await rejectReservation(sql, rejectedId, adminId, "재고 부족")).toEqual({
    ok: true,
  });
  const mine = (await getMyReservations(sql, memberId)).find(
    (row) => row.id === rejectedId,
  );
  expect(mine).toMatchObject({
    status: "rejected",
    rejected_reason: "재고 부족",
  });
  expect(mine?.decided_at).toBeTruthy();

  // 거절은 재고를 점유하지 않는다 — 대여 중 수량은 여전히 1
  const [active] = (await sql.query<{ active_now: number }>(
    `SELECT COALESCE(SUM(qty), 0) AS active_now FROM reservations
      WHERE item_id = ?1 AND status = 'rented'`,
    [itemId],
  )) as { active_now: number }[];
  expect(active.active_now).toBe(1);
});

test("승인: 기한이 지났거나 폐기된 물품은 승인하지 않는다", async () => {
  const db = freshDb();
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");
  const sql = sqliteSql(db);

  const expiredItem = addItem(db, { total_qty: 1 });
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at)
     VALUES (?1, ?2, 1, 'pending', '2000-01-01T00:00:00.000Z')`,
  ).run(expiredItem, memberId);
  const expiredId = Number(
    (db.prepare("SELECT id FROM reservations").get() as { id: number }).id,
  );
  expect(await approveReservation(sql, expiredId, adminId)).toEqual({
    error: "due_date_required",
  });

  const retiredItem = addItem(db, { total_qty: 1, lifecycle: "retired" });
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, qty, status, due_at)
     VALUES (?1, ?2, 1, 'pending', '2099-01-01T00:00:00.000Z')`,
  ).run(retiredItem, memberId);
  const retiredId = Number(
    (db.prepare("SELECT id FROM reservations WHERE item_id = ?1").get(retiredItem) as {
      id: number;
    }).id,
  );
  expect(await approveReservation(sql, retiredId, adminId)).toEqual({
    error: "item_not_active",
  });
});

test("가드 INSERT: 반납·취소된 수량은 점유에서 빠진다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 2 });
  const a = addMember(db, "user");
  const b = addMember(db, "user");
  rent(db, itemId, a, 1, "returned");
  rent(db, itemId, a, 2, "cancelled");

  const result = await createReservation(sqliteSql(db), { itemId, memberId: b, memo: null, qty: 2 });
  expect("ok" in result).toEqual(true);
});

test("가드 INSERT: 수리중(qty_repair) 수량은 빌려줄 재고가 아니다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3, qty_repair: 2 });
  const memberId = addMember(db, "user");
  const sql = sqliteSql(db);

  expect(
    await createReservation(sql, { itemId, memberId, memo: null, qty: 2 }),
  ).toEqual(
    {
      error: "too_many",
      rentable: 1,
    },
  );
  expect(
    await createReservation(sql, { itemId, memberId, memo: null, qty: 1 }).then((r) => "ok" in r),
  ).toEqual(
    true,
  );
});

test("가드 INSERT: 폐기 물품은 item_not_active, 수리 소진 물품은 수량 부족으로 거절되고 소모품은 대여된다", async () => {
  const db = freshDb();
  const retired = addItem(db, { lifecycle: "retired" });
  // '수리중'은 이제 생애주기가 아니라 수량 축이다 — 보유 전부가 수리중이면 빌려줄 수량이 0
  const repair = addItem(db, { total_qty: 2, qty_repair: 2 });
  const consumable = addItem(db, { kind: "consumable" });
  const memberId = addMember(db, "user");
  const sql = sqliteSql(db);

  expect(
    await createReservation(sql, { itemId: retired, memberId, memo: null, qty: 1 }),
  ).toEqual(
    { error: "item_not_active" },
  );
  expect(
    await createReservation(sql, { itemId: repair, memberId, memo: null, qty: 1 }),
  ).toEqual(
    { error: "too_many", rentable: 0 },
  );
  expect(
    await createReservation(sql, { itemId: consumable, memberId, memo: null, qty: 1 }),
  ).toMatchObject({ ok: true });
});

test("가드 INSERT: 없는 물품은 not_found", async () => {
  const db = freshDb();
  const memberId = addMember(db, "user");
  expect(
    await createReservation(sqliteSql(db), { itemId: 999, memberId, memo: null, qty: 1 }),
  ).toEqual(
    { error: "not_found" },
  );
});

// ===== 0012 데이터 마이그레이션 =====

test("0012: 초과 pending 을 FIFO로 강등하고 반납 사진을 보존한다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaBefore0012);

  db.prepare(
    "INSERT INTO members (id, email, name, role) VALUES ('m1', 'm1@example.invalid', '회원', 'user')",
  ).run();
  const itemId = Number(
    (db.prepare(
      `INSERT INTO items (name, lifecycle, total_qty, qty_repair, kind)
       VALUES ('마이그레이션 테스트', 'active', 10, 0, 'rental') RETURNING id`,
    ).all() as { id: number }[])[0].id,
  );

  const insert = db.prepare(
    `INSERT INTO reservations
       (id, item_id, member_id, status, qty, created_at, updated_at, due_at)
     VALUES (?1, ?2, 'm1', ?3, ?4, ?5, ?5, ?6)`,
  );
  // R=10, rented 5 → 예산 5. pending 4 / 6 / 3 (created_at 순)
  for (let i = 0; i < 5; i++) {
    insert.run(
      1 + i,
      itemId,
      "rented",
      1,
      `2026-01-0${i + 1}T00:00:00.000Z`,
      "2099-01-01T00:00:00.000Z",
    );
  }
  insert.run(6, itemId, "pending", 4, "2026-02-01T00:00:00.000Z", "2099-02-01T00:00:00.000Z");
  insert.run(7, itemId, "pending", 6, "2026-02-02T00:00:00.000Z", "2099-02-01T00:00:00.000Z");
  insert.run(8, itemId, "pending", 3, "2026-02-03T00:00:00.000Z", "2099-02-01T00:00:00.000Z");

  db.prepare(
    `INSERT INTO reservation_photos
       (id, reservation_id, r2_key, sort_order, uploaded_role)
     VALUES (1, 6, 'reservations/6/a.jpg', 0, 'member'),
            (2, 1, 'reservations/1/b.jpg', 0, 'admin')`,
  ).run();

  db.exec(migration0012);

  const rows = db
    .prepare("SELECT id, status, qty, due_at, group_id FROM reservations ORDER BY id")
    .all() as {
    id: number;
    status: string;
    qty: number;
    due_at: string | null;
    group_id: string;
  }[];

  // 예산 안에 완전히 들어오는 첫 pending 만 남는다 (행 분할 없음)
  expect(rows.slice(5)).toEqual([
    { id: 6, status: "pending", qty: 4, due_at: "2099-02-01T00:00:00.000Z", group_id: "legacy-6" },
    { id: 7, status: "reserved", qty: 6, due_at: null, group_id: "legacy-7" },
    { id: 8, status: "reserved", qty: 3, due_at: null, group_id: "legacy-8" },
  ]);
  expect(rows.map((row) => row.group_id)).toEqual([
    "legacy-1",
    "legacy-2",
    "legacy-3",
    "legacy-4",
    "legacy-5",
    "legacy-6",
    "legacy-7",
    "legacy-8",
  ]);

  // 반납 사진은 그대로 살아 있어야 한다 (자식 먼저 DROP)
  expect(
    db
      .prepare("SELECT id, reservation_id, r2_key, uploaded_role FROM reservation_photos ORDER BY id")
      .all(),
  ).toEqual([
    { id: 1, reservation_id: 6, r2_key: "reservations/6/a.jpg", uploaded_role: "member" },
    { id: 2, reservation_id: 1, r2_key: "reservations/1/b.jpg", uploaded_role: "admin" },
  ]);

  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);

  // FK CASCADE 복원 확인 — 부모 삭제 시 사진도 삭제된다
  db.exec("BEGIN");
  db.prepare("DELETE FROM reservations WHERE id = 1").run();
  expect(
    db.prepare("SELECT COUNT(*) AS n FROM reservation_photos WHERE reservation_id = 1").get(),
  ).toEqual({ n: 0 });
  db.exec("ROLLBACK");
});

// ===== 0015 소속 3단 마이그레이션 =====

test("0015: 기존 지회·모둠 2단 값에 청년지부를 붙이고 모르는 값은 보존한다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaBefore0015);

  db.prepare(
    `INSERT INTO members (id, email, name, role, affiliation) VALUES
       ('m1', 'm1@example.invalid', '회원1', 'user', '서울 · 동부'),
       ('m2', 'm2@example.invalid', '회원2', 'user', '남부 · 부산/경남'),
       ('m3', 'm3@example.invalid', '회원3', 'user', NULL),
       ('m4', 'm4@example.invalid', '회원4', 'user', '알 수 없음')`,
  ).run();

  const itemId = Number(
    (db.prepare(
      `INSERT INTO items (name, lifecycle, total_qty, qty_repair, kind)
       VALUES ('마이그레이션 테스트', 'active', 10, 0, 'rental') RETURNING id`,
    ).all() as { id: number }[])[0].id,
  );

  db.prepare(
    `INSERT INTO reservations
       (id, item_id, member_id, status, qty, member_affiliation_snapshot)
     VALUES (1, ?1, 'm1', 'pending', 1, '서울 · 동부'),
            (2, ?1, 'm1', 'pending', 1, '서울지부'),
            (3, ?1, 'm1', 'pending', 1, NULL)`,
  ).run(itemId);

  db.exec(migration0015);

  expect(db.prepare("SELECT id, affiliation FROM members ORDER BY id").all()).toEqual([
    { id: "m1", affiliation: "청년지부 · 서울 · 동부" },
    { id: "m2", affiliation: "청년지부 · 남부 · 부산/경남" },
    { id: "m3", affiliation: null },
    { id: "m4", affiliation: "알 수 없음" },
  ]);
  expect(
    db.prepare("SELECT id, member_affiliation_snapshot FROM reservations ORDER BY id").all(),
  ).toEqual([
    { id: 1, member_affiliation_snapshot: "청년지부 · 서울 · 동부" },
    { id: 2, member_affiliation_snapshot: "서울지부" },
    { id: 3, member_affiliation_snapshot: null },
  ]);
});

// ===== 마지막 관리자 보호 =====

test("마지막 관리자: 유일한 활성 관리자의 해임·탈퇴는 last_admin으로 거절된다", async () => {
  const db = freshDb();
  const a = addMember(db, "admin");
  const b = addMember(db, "admin", true); // 탈퇴한 관리자 — 개수에서 빠져야 한다 (회귀 대상)
  const sql = sqliteSql(db);

  expect(await setMemberRole(sql, a, "user")).toEqual({ error: "last_admin" });
  expect(await withdrawMember(sql, a)).toEqual({ error: "last_admin" });

  // 해임·탈퇴가 부분 적용되지 않았다 — 원자 거절
  const roles = db.prepare("SELECT id, role, deactivated_at FROM members ORDER BY id").all() as {
    id: string; role: string; deactivated_at: string | null;
  }[];
  expect(
    roles,
  ).toEqual(
    [
      { id: a, role: "admin", deactivated_at: null },
      { id: b, role: "admin", deactivated_at: "2026-01-01T00:00:00.000Z" },
    ],
  );
});

test("마지막 관리자: 관리자 2명이면 해임되고, 그 순간부터 남은 한 명이 보호된다", async () => {
  const db = freshDb();
  const a = addMember(db, "admin");
  const b = addMember(db, "admin");
  const sql = sqliteSql(db);

  expect(await setMemberRole(sql, a, "user")).toEqual({ ok: true });
  expect(await setMemberRole(sql, b, "user")).toEqual({ error: "last_admin" });
});

test("마지막 관리자: 승격과 일반 회원 탈퇴는 개수와 무관하게 통과한다", async () => {
  const db = freshDb();
  const admin = addMember(db, "admin");
  const user = addMember(db, "user");
  const sql = sqliteSql(db);

  expect(await setMemberRole(sql, user, "admin")).toEqual({ ok: true });
  expect(await withdrawMember(sql, user)).toEqual({ ok: true });
  // 탈퇴한 방금 관리자는 활성 수에서 빠진다 — 원래 관리자는 여전히 마지막으로 보호된다
  expect(await setMemberRole(sql, admin, "user")).toEqual({ error: "last_admin" });
});

test("마지막 관리자: 없는 회원은 not_found", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  expect(
    await setMemberRole(sql, "ghost", "user"),
  ).toEqual(
    { error: "not_found" },
  );
  expect(await withdrawMember(sql, "ghost")).toEqual({ error: "not_found" });
});

// ===== 물품 등록·수정 — batch 원자성 + FTS 동기화 =====

function ftsRow(db: DatabaseSync, itemId: number) {
  return (db.prepare(
    `SELECT name, description, location, tags FROM items_fts WHERE rowid = ?1`,
  ).all(itemId) as { name: string; description: string; location: string; tags: string }[])[0] ?? null;
}

function categoryRows(db: DatabaseSync, itemId: number) {
  return (db.prepare(
    `SELECT c.name FROM item_categories ic JOIN categories c ON c.id = ic.category_id
      WHERE ic.item_id = ?1 ORDER BY c.name`,
  ).all(itemId) as { name: string }[]).map((r) => r.name);
}

function addCategory(db: DatabaseSync, name: string): number {
  return Number((db.prepare("INSERT INTO categories (name) VALUES (?1) RETURNING id").all(name) as { id: number }[])[0].id);
}

test("createItem: 물품 + 태그 + FTS 행이 한 번에 생긴다 — 태그는 FTS에 공백 조인", async () => {
  const db = freshDb();
  const c1 = addCategory(db, "캠핑");
  const c2 = addCategory(db, "등산");

  const id = await createItem(sqliteSql(db), env, {
    name: "4인용 텐트",
    lifecycle: "active",
    total_qty: 2,
    attrs: { location: "A창고", category_ids: [c1, c2] },
  });

  expect(
    ftsRow(db, id),
  ).toEqual(
    {
      name: "4인용 텐트",
      description: "",
      location: "A창고",
      tags: "등산 캠핑", // 이름순 group_concat — embedItem 텍스트 규칙과 동일
    },
  );
  expect(categoryRows(db, id)).toEqual(["등산", "캠핑"]);
});

test("createItem: 존재하지 않는 태그 id면 batch 전체가 롤백된다 — 물품만 남지 않는다", async () => {
  const db = freshDb();
  let threw = false;
  try {
    await createItem(sqliteSql(db), env, {
      name: "고아 물품",
      lifecycle: "active",
      total_qty: 1,
      attrs: { category_ids: [9999] },
    });
  } catch {
    threw = true;
  }

  expect(threw).toEqual(true);
  expect(
    (db.prepare("SELECT COUNT(*) n FROM items").all() as { n: number }[])[0].n,
  ).toEqual(
    0,
  );
  expect(
    (db.prepare("SELECT COUNT(*) n FROM item_categories").all() as { n: number }[])[0].n,
  ).toEqual(
    0,
  );
  expect(
    (db.prepare("SELECT COUNT(*) n FROM items_fts").all() as { n: number }[])[0].n,
  ).toEqual(
    0,
  );
});

test("updateItem: 컬럼 + 태그 수정이 반영되고 FTS 도 새 텍스트로 갱신된다", async () => {
  const db = freshDb();
  const c1 = addCategory(db, "캠핑");
  const c2 = addCategory(db, "물놀이");
  const id = await createItem(sqliteSql(db), env, {
    name: "구식 이름",
    lifecycle: "active",
    total_qty: 1,
    attrs: { location: "B창고", category_ids: [c1] },
  });

  const result = await updateItem(sqliteSql(db), env, id, {
    name: "신식 이름",
    category_ids: [c2],
  });

  expect(result).toEqual({ ok: true });
  expect(
    ftsRow(db, id),
  ).toEqual(
    {
      name: "신식 이름",
      description: "",
      location: "B창고",
      tags: "물놀이",
    },
  );
  expect(categoryRows(db, id)).toEqual(["물놀이"]);
});

test("updateItem: 태그만 바꿔도 FTS 가 갱신되고, 컬럼은 그대로다", async () => {
  const db = freshDb();
  const c1 = addCategory(db, "캠핑");
  const id = await createItem(sqliteSql(db), env, {
    name: "이름",
    lifecycle: "active",
    total_qty: 3,
    attrs: { category_ids: [c1] },
  });
  addCategory(db, "겨울");

  const winter = Number((db.prepare("SELECT id FROM categories WHERE name = '겨울'").all() as { id: number }[])[0].id);
  expect(
    await updateItem(sqliteSql(db), env, id, { category_ids: [winter] }),
  ).toEqual(
    { ok: true },
  );

  expect(ftsRow(db, id)?.tags).toEqual("겨울");
  const item = (db.prepare("SELECT name, total_qty FROM items WHERE id = ?1").all(id) as { name: string; total_qty: number }[])[0];
  expect(item).toEqual({ name: "이름", total_qty: 3 });
});

test("deleteItem: 대여 이력이 있으면 지우지 않고 has_history 를 돌려준다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const itemId = await createItem(sql, env, {
    name: "버너",
    lifecycle: "active",
    total_qty: 1,
    attrs: {},
  });
  const memberId = addMember(db, "user");
  await createReservation(sql, { itemId, memberId, memo: null, qty: 1 });

  expect(await deleteItem(sql, env, itemId)).toEqual({ error: "has_history" });
  expect(
    (db.prepare("SELECT COUNT(*) n FROM items WHERE id = ?1").all(itemId) as {
      n: number;
    }[])[0].n,
  ).toBe(1);
  expect(ftsRow(db, itemId)).not.toBeNull();
});

test("deleteItem: 물품을 지우면 FTS 행도 함께 사라진다 — 색인에 고아가 남지 않는다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const id = await createItem(sql, env, {
    name: "버너",
    lifecycle: "active",
    total_qty: 1,
    attrs: {},
  });
  expect(ftsRow(db, id)).not.toBeNull();

  expect(await deleteItem(sql, env, id)).toEqual({ ok: true });

  expect(ftsRow(db, id)).toBeNull();
  expect(
    (db.prepare("SELECT COUNT(*) n FROM items").all() as { n: number }[])[0].n,
  ).toEqual(0);
});

// ===== 카테고리 이름변경·삭제 — 검색 색인 재동기화 =====

// MATCH 는 trigram 색인이라 3글자 이상만 걸린다 — 실제 검색과 같은 조건으로 확인한다
function ftsHits(db: DatabaseSync, term: string): number[] {
  return (db.prepare(
    `SELECT rowid FROM items_fts WHERE items_fts MATCH ?1 ORDER BY rowid`,
  ).all(`"${term}"`) as { rowid: number }[]).map((r) => r.rowid);
}

test("renameCategory: 붙은 물품의 FTS 태그가 새 이름으로 바뀌어 새 이름으로 검색된다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const c1 = addCategory(db, "캠핑용");
  const id = await createItem(sql, env, {
    name: "버너",
    lifecycle: "active",
    total_qty: 1,
    attrs: { category_ids: [c1] },
  });
  expect(ftsHits(db, "캠핑용")).toEqual([id]);

  expect(await renameCategory(sql, c1, "등산용")).toEqual({ ok: true, id: c1 });

  // 조인 행과 색인이 같은 이름을 들고 있어야 한다 — 색인이 옛 이름을 들고 있으면
  // 새 이름으로 검색해도 물품이 안 나온다 (이름만 고치던 때의 증상)
  expect(categoryRows(db, id)).toEqual(["등산용"]);
  expect(ftsRow(db, id)?.tags).toEqual("등산용");
  expect(ftsHits(db, "등산용")).toEqual([id]);
  expect(ftsHits(db, "캠핑용")).toEqual([]);
});

test("deleteCategory: 물품은 남고 FTS 태그에서만 빠진다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const c1 = addCategory(db, "캠핑용");
  const id = await createItem(sql, env, {
    name: "버너",
    lifecycle: "active",
    total_qty: 1,
    attrs: { category_ids: [c1] },
  });

  expect(await deleteCategory(sql, c1)).toEqual({ ok: true });

  // 조인 행은 CASCADE 로 사라지지만 색인은 따로 있다 — 옛 이름으로 검색해도 유령이
  // 남지 않아야 하고, 물품 행 자체는 그대로 남아야 한다
  expect(categoryRows(db, id)).toEqual([]);
  expect(ftsRow(db, id)?.tags).toEqual("");
  expect(ftsHits(db, "캠핑용")).toEqual([]);
  expect(
    (db.prepare("SELECT COUNT(*) n FROM items").all() as { n: number }[])[0].n,
  ).toEqual(1);
});

test("updateItem: 없는 물품 수정은 not_found — 부분 변경이 남지 않는다", async () => {
  const db = freshDb();
  const c1 = addCategory(db, "캠핑");

  expect(
    await updateItem(sqliteSql(db), env, 999, { name: "x", category_ids: [c1] }),
  ).toEqual(
    { error: "not_found" },
  );
  expect(
    (db.prepare("SELECT COUNT(*) n FROM item_categories").all() as { n: number }[])[0].n,
  ).toEqual(
    0,
  );
});

// ===== 보유 수량 감소 가드 =====
// 대여 가능 수량은 total_qty − qty_repair 이므로 이것이 현재 점유량보다 작아지면
// 회수할 수 없는 대여가 생기고 목록에 '대여 가능 -1' 이 찍힌다.

test("가드: 대여 중인 수량 아래로 보유를 줄이면 거부되고 값이 안 바뀐다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const memberId = addMember(db, "user");
  rent(db, itemId, memberId, 2);

  expect(await updateItem(sqliteSql(db), env, itemId, { total_qty: 1 })).toEqual({
    error: "rented_qty_constraint",
  });

  const [row] = db.prepare("SELECT total_qty FROM items WHERE id = ?1").all(itemId) as {
    total_qty: number;
  }[];
  expect(row.total_qty).toBe(3);
});

test("가드: 대여 중인 수량까지 줄이는 것은 허용된다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const memberId = addMember(db, "user");
  rent(db, itemId, memberId, 2);

  // 2개를 빌린 상태에서 보유를 2로 — 전부 나간 상태라 성립한다
  expect(await updateItem(sqliteSql(db), env, itemId, { total_qty: 2 })).toEqual({ ok: true });
  const [row] = db.prepare("SELECT total_qty FROM items WHERE id = ?1").all(itemId) as {
    total_qty: number;
  }[];
  expect(row.total_qty).toBe(2);
});

test("가드: 사전 검사와 UPDATE 사이에 대여가 늘어나도 원자적으로 막는다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const memberId = addMember(db, "user");
  rent(db, itemId, memberId, 1);

  // 사전 검사가 'active_now = 1' 을 읽은 직후 다른 관리자가 남은 수량을 빌려버리는 상황.
  // UPDATE 안의 가드가 조건을 다시 확인하므로 이 값은 저장돼서는 안 된다.
  const base = sqliteSql(db);
  let injected = false;
  const spy = {
    ...base,
    query: async (text: string, params?: unknown[]) => {
      const res = (await base.query(text, params)) as Record<string, unknown>[];
      if (!injected && text.includes("AS rented_qty")) {
        injected = true;
        db.prepare(
          "INSERT INTO reservations (item_id, member_id, qty, status) VALUES (?1, ?2, 2, 'rented')",
        ).run(itemId, memberId);
      }
      return res;
    },
  } as Sql;

  expect(await updateItem(spy, env, itemId, { total_qty: 2 })).toEqual({
    error: "rented_qty_constraint",
  });
  const [row] = db.prepare("SELECT total_qty FROM items WHERE id = ?1").all(itemId) as {
    total_qty: number;
  }[];
  expect(row.total_qty).toBe(3);
});

test("가드: 수량을 건드리지 않는 수정은 대여 검사를 걸지 않는다", async () => {
  const db = freshDb();
  const itemId = addItem(db, { total_qty: 3 });
  const memberId = addMember(db, "user");
  // 이미 잘못된 상태 — 보유 1인데 2개를 빌린 상태를 그대로 둔다
  db.prepare("UPDATE items SET total_qty = 1 WHERE id = ?1").run(itemId);
  rent(db, itemId, memberId, 2);

  expect(await updateItem(sqliteSql(db), env, itemId, { name: "이름만 수정" })).toEqual({
    ok: true,
  });
  const [row] = db.prepare("SELECT name FROM items WHERE id = ?1").all(itemId) as {
    name: string;
  }[];
  expect(row.name).toBe("이름만 수정");
});

// ===== 위치 정규화 (0005 §9.1) =====

test("위치: 등록·수정 시 locations 로 정규화되고 같은 이름은 재사용된다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const id = await createItem(sql, env, {
    name: "버너",
    lifecycle: "active",
    total_qty: 1,
    attrs: { location: "B창고" },
  });

  const locIdOf = (itemId: number) =>
    (db.prepare("SELECT location_id FROM items WHERE id = ?1").get(itemId) as { location_id: number | null }).location_id;
  const locationRows = () =>
    db.prepare("SELECT id, name FROM locations ORDER BY id").all() as { id: number; name: string }[];

  // 등록 — 이름이 사전에 생기고 물품이 그 id 를 가리킨다. FTS 위치도 이름으로 채워진다
  const bId = locIdOf(id);
  expect(locationRows()).toEqual([{ id: bId, name: "B창고" }]);
  expect(ftsRow(db, id)?.location).toEqual("B창고");

  // 다른 물품이 같은 이름을 쓰면 새 행을 만들지 않는다
  const second = await createItem(sql, env, {
    name: "랜턴",
    lifecycle: "active",
    total_qty: 1,
    attrs: { location: "B창고" },
  });
  expect(locIdOf(second)).toEqual(bId);
  expect(locationRows()).toHaveLength(1);

  // 수정 — 새 이름이면 사전에 추가되고, FTS 위치도 따라간다
  expect(await updateItem(sql, env, id, { location: "C창고" })).toEqual({ ok: true });
  const cId = locIdOf(id);
  expect(cId).not.toEqual(bId);
  expect(locationRows().map((l) => l.name)).toEqual(["B창고", "C창고"]);
  expect(ftsRow(db, id)?.location).toEqual("C창고");

  // null 로 지우면 위치 미지정 — 물품 행은 남는다
  expect(await updateItem(sql, env, id, { location: null })).toEqual({ ok: true });
  expect(locIdOf(id)).toBeNull();
  expect(ftsRow(db, id)?.location).toEqual("");
});

test("FTS 스모크: 등록된 물품이 trigram 매치로 검색된다", async () => {
  const db = freshDb();
  await createItem(sqliteSql(db), env, {
    name: "등산용 배낭 40L",
    lifecycle: "active",
    total_qty: 1,
    attrs: {},
  });
  await createItem(sqliteSql(db), env, {
    name: "코퉈",
    lifecycle: "active",
    total_qty: 1,
    attrs: {},
  });

  // trigram 은 3글자 이상만 매치한다 — 1-2글자는 앱이 LIKE 폴백으로 처리하는 대상
  const hits = (db.prepare("SELECT rowid FROM items_fts WHERE items_fts MATCH ?1").all('"등산용"') as unknown[]).length;
  expect(hits).toEqual(1);
});

// ===== 탐색 목록 (listItems) — 관리자 카테고리 필터·행 카테고리 =====

function tagItem(db: DatabaseSync, itemId: number, categoryId: number) {
  db.prepare("INSERT INTO item_categories (item_id, category_id) VALUES (?1, ?2)").run(itemId, categoryId);
}

test("listItems: withCategories 는 관리자 행에만 카테고리를 채운다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const catId = addCategory(db, "캠핑");
  const itemId = addItem(db);
  tagItem(db, itemId, catId);

  const admin = await listItems(sql, { limit: 10, offset: 0, withCategories: true });
  expect(admin.items[0].categories).toEqual([{ id: catId, name: "캠핑" }]);

  const member = await listItems(sql, { limit: 10, offset: 0 });
  expect(member.items[0].categories).toEqual(undefined);
});

test("listItems: 카테고리 필터가 행과 카운트에 함께 적용된다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const catId = addCategory(db, "사무");
  const tagged = addItem(db);
  const untagged = addItem(db);
  tagItem(db, tagged, catId);
  addItem(db, { lifecycle: "retired" }); // 폐기는 필터와 무관하게 항상 제외

  const inCat = await listItems(sql, { limit: 10, offset: 0, category: String(catId) });
  expect(inCat.items.map((i) => i.id)).toEqual([tagged]);
  expect(inCat.total).toEqual(1);

  const none = await listItems(sql, { limit: 10, offset: 0, category: "none" });
  expect(none.items.map((i) => i.id)).toEqual([untagged]);
  expect(none.total).toEqual(1);

  const all = await listItems(sql, { limit: 10, offset: 0 });
  expect(all.items.length).toEqual(2);
  expect(all.total).toEqual(2);
});

test("listItems: 카테고리 필터는 태그가 붙은 행만 남긴다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const catId = addCategory(db, "청소");
  const rentable = addItem(db);
  const broken = addItem(db, { total_qty: 1, qty_repair: 1 });
  tagItem(db, rentable, catId);
  tagItem(db, broken, catId);

  const res = await listItems(sql, {
    limit: 10,
    offset: 0,
    category: String(catId),
    withCategories: true,
  });
  expect(res.items.map((i) => i.id).sort()).toEqual([rentable, broken].sort());
  expect(res.matched).toEqual(2);
});

test("listItems: includeRetired 는 폐기 물품을 행과 카운트에 포함한다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const active = addItem(db);
  const retired = addItem(db, { lifecycle: "retired" });

  const base = await listItems(sql, { limit: 10, offset: 0 });
  expect(base.items.map((i) => i.id)).toEqual([active]);
  expect(base.total).toEqual(1);

  // ORDER BY id DESC — 나중에 등록된(폐기) 물품이 먼저 온다
  const all = await listItems(sql, {
    limit: 10,
    offset: 0,
    includeRetired: true,
  });
  expect(all.items.map((i) => i.id)).toEqual([retired, active]);
  expect(all.total).toEqual(2);
});

test("listItems: q 는 정규화된 위치 이름도 본다 — 행과 카운트에 함께 적용", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const inStorage = addItem(db);
  const elsewhere = addItem(db);
  setLocation(db, inStorage, "3층 자료실");

  const res = await listItems(sql, {
    limit: 10,
    offset: 0,
    q: "자료실",
  });
  expect(res.items.map((i) => i.id)).toEqual([inStorage]);
  expect(res.total).toEqual(1);
  // 다른 물품은 여전히 보인다 — 조인이 행을 잃지 않는다
  const all = await listItems(sql, { limit: 10, offset: 0 });
  expect(all.items.map((i) => i.id).sort()).toEqual([inStorage, elsewhere].sort());
});

test("listItems: state 탭은 행만 거르고 summary·total 은 모집단을 유지한다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const free = addItem(db, { total_qty: 2 });
  const rented = addItem(db, { total_qty: 2 });
  const repaired = addItem(db, { total_qty: 1, qty_repair: 1 });
  addItem(db, { lifecycle: "retired", total_qty: 5 }); // 요약에서 제외
  const consumable = addItem(db, { kind: "consumable", total_qty: 5 }); // 소모품도 대여 가능 종류에 포함
  db.prepare(
    "INSERT INTO reservations (item_id, member_id, qty, status) VALUES (?1, ?2, 1, 'rented')",
  ).run(rented, addMember(db, "user"));

  // 요약은 모두 종류 수 — 전체 4(폐기 제외) · 대여 가능 3 · 대여 중 1 · 수리 중 1
  const all = await listItems(sql, { limit: 10, offset: 0, includeRetired: true });
  expect(all.summary).toEqual({ types: 4, available: 3, rented: 1, repair: 1 });
  expect(all.total).toEqual(5); // retired 포함 행 수

  const rentedTab = await listItems(sql, {
    limit: 10,
    offset: 0,
    state: "rented",
  });
  expect(rentedTab.items.map((i) => i.id)).toEqual([rented]);
  expect(rentedTab.matched).toEqual(1);
  expect(rentedTab.summary).toEqual(all.summary);

  const availableTab = await listItems(sql, {
    limit: 10,
    offset: 0,
    state: "available",
  });
  expect(availableTab.items.map((i) => i.id).sort()).toEqual(
    [free, rented, consumable].sort(),
  );
  expect(availableTab.matched).toEqual(3);
  // repaired 는 수리 수량이 전부라 대여할 수 없다
  expect(availableTab.items.some((i) => i.id === repaired)).toBe(false);
});

// ===== 문의 =====

test("문의: 작성·내 목록·답변·관리자 목록이 실제 SQL 에서 동작한다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");
  const itemId = addItem(db);
  const itemName = (
    db.prepare("SELECT name FROM items WHERE id = ?1").get(itemId) as {
      name: string;
    }
  ).name;

  const created = await createInquiry(sql, {
    memberId,
    title: "이번 주말에 빌릴 수 있나요?",
    body: "토요일 오전에 필요합니다.",
    itemId,
  });
  expect(created).toMatchObject({ ok: true, itemName });
  if (!("ok" in created)) return;

  const mine = await listMyInquiries(sql, memberId);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({
    id: created.id,
    title: "이번 주말에 빌릴 수 있나요?",
    status: "open",
    item_id: itemId,
    item_name: itemName,
    answered_at: null,
  });

  // 작성자·관리자만 상세를 볼 수 있다
  expect(await getInquiryForViewer(sql, created.id, memberId, false)).toMatchObject({
    body: "토요일 오전에 필요합니다.",
    answer: null,
  });
  expect(await getInquiryForViewer(sql, created.id, "other", false)).toBeNull();
  expect(await getInquiryForViewer(sql, created.id, adminId, true)).not.toBeNull();

  expect(await answerInquiry(sql, created.id, "이번 주말에는 가능합니다.", adminId)).toEqual({
    ok: true,
  });

  const answered = await getInquiryForViewer(sql, created.id, memberId, false);
  expect(answered).toMatchObject({
    status: "answered",
    answer: "이번 주말에는 가능합니다.",
  });
  expect(answered?.answered_at).toBeTruthy();

  const adminList = await listInquiriesForAdmin(sql);
  const adminName = (
    db.prepare("SELECT name FROM members WHERE id = ?1").get(adminId) as {
      name: string;
    }
  ).name;
  expect(adminList[0]).toMatchObject({
    id: created.id,
    member_id: memberId,
    answered_by_name: adminName,
  });
});

test("문의: 답변 대기 우선 정렬과 item_id SET NULL 을 지킨다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");
  const itemId = addItem(db);
  const first = await createInquiry(sql, {
    memberId,
    title: "먼저 답변한 문의",
    body: "본문",
    itemId,
  });
  const second = await createInquiry(sql, {
    memberId,
    title: "나중에 남긴 문의",
    body: "본문",
    itemId: null,
  });
  if (!("ok" in first) || !("ok" in second)) throw new Error("문의 생성 실패");
  await answerInquiry(sql, first.id, "답변", adminId);

  const list = await listInquiriesForAdmin(sql);
  // answered 보다 open 이 먼저
  expect(list.map((row) => row.id)).toEqual([second.id, first.id]);

  // 물품이 삭제돼도 문의는 남고 item_id 만 NULL 이 된다
  db.prepare("DELETE FROM items WHERE id = ?1").run(itemId);
  const row = db.prepare("SELECT item_id FROM inquiries WHERE id = ?1").get(first.id) as {
    item_id: number | null;
  };
  expect(row.item_id).toBeNull();
});

test("문의: 등록 정보 삭제 시 문의도 같은 batch 에서 지운다", async () => {
  const db = freshDb();
  const sql = sqliteSql(db);
  const memberId = addMember(db, "user", true);
  const created = await createInquiry(sql, {
    memberId,
    title: "탈퇴 회원 문의",
    body: "본문",
    itemId: null,
  });
  expect("ok" in created).toBe(true);

  expect(await deleteMemberRegistration(sql, memberId)).toEqual({ ok: true });
  const count = (
    db.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE member_id = ?1").get(memberId) as {
      n: number;
    }
  ).n;
  expect(count).toBe(0);
});

test("문의: answered 상태는 답변·답변자·시각이 모두 있어야 한다", () => {
  const db = freshDb();
  const memberId = addMember(db, "user");
  const adminId = addMember(db, "admin");

  expect(() =>
    db
      .prepare(
        `INSERT INTO inquiries (member_id, title, body, status, answered_by, answered_at)
         VALUES (?1, '제목', '본문', 'answered', ?2, '2026-11-24T00:00:00.000Z')`,
      )
      .run(memberId, adminId),
  ).toThrow(/CHECK constraint failed/);
});

