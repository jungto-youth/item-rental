// API 계약 회귀 — 서비스가 내려주는 행이 shared/api-types.ts 의 타입을 실제로 채우는지.
//
// 타입 캐스팅은 누락된 SELECT 필드를 컴파일 타임에 숨긴다. 그래서 응답 객체의 키를
// AdminReservation 의 모든 키와 대조한다. REQUIRED_KEYS 를 Record<keyof …, true> 로
// 선언해 두었으므로, 타입에 키가 늘거나 줄면 tsc 가 이 목록도 같이 고치라고 알려준다.
import { DatabaseSync } from "node:sqlite";
import { test, expect } from "vitest";
import { freshDb, sqliteSql } from "./_migrated-db.ts";
import { listReservations } from "../src/services/reservations.service.ts";
import type { AdminItem, AdminReservation } from "../../shared/api-types.ts";
import { getAdminItem } from "../src/services/items.service.ts";

const REQUIRED_KEYS: Record<keyof AdminReservation, true> = {
  id: true,
  item_id: true,
  item_name: true,
  item_photo: true,
  qty: true,
  status: true,
  member_memo: true,
  created_at: true,
  updated_at: true,
  due_at: true,
  is_overdue: true,
  decided_at: true,
  rejected_reason: true,
  return_photos: true,
  return_note: true,
  group_id: true,
  queue_ahead_qty: true,
  total_qty: true,
  member_id: true,
  member_name: true,
  member_email: true,
  member_phone: true,
  member_affiliation: true,
  member_affiliation_snapshot: true,
  admin_name: true,
  decided_by_name: true,
  returned_by_member: true,
  item_name_snapshot: true,
  item_location_snapshot: true,
  returned_at: true,
  admin_memo: true,
  item_rentable_qty: true,
  item_rented_qty: true,
  item_pending_qty: true,
  item_reserved_qty: true,
  approvable: true,
};

function seed(db: DatabaseSync) {
  db.prepare(
    "INSERT INTO members (id, email, name) VALUES ('m1', 'm1@jungto.org', '회원')",
  ).run();
  db.prepare(
    `INSERT INTO items (id, name, total_qty, lifecycle) VALUES (1, '텐트', 5, 'active')`,
  ).run();
  db.prepare(
    `INSERT INTO reservations (id, item_id, member_id, status, qty, due_at, group_id)
     VALUES (1, 1, 'm1', 'rented', 2, '2026-01-01T14:59:59.999Z', 'g1')`,
  ).run();
}

// 관리자 편집 폼이 받는 단건 행 — SELECT 컬럼과 shared AdminItem 이 어긋나지 않게 한다.
const ADMIN_ITEM_KEYS: Record<keyof AdminItem, true> = {
  id: true,
  name: true,
  description: true,
  lifecycle: true,
  total_qty: true,
  qty_repair: true,
  kind: true,
  location: true,
  categories: true,
};

test("admin item row fills every AdminItem key", async () => {
  const db = freshDb();
  try {
    db.prepare(
      `INSERT INTO items (id, name, description, total_qty, lifecycle, kind)
       VALUES (1, '텐트', '설명', 5, 'active', 'rental')`,
    ).run();
    const item = await getAdminItem(sqliteSql(db), 1);
    expect(item).not.toBeNull();
    for (const key of Object.keys(ADMIN_ITEM_KEYS)) {
      expect(item, `누락된 필드: ${key}`).toHaveProperty(key);
    }
    expect(item!.categories).toEqual([]);
  } finally {
    db.close();
  }
});

test("admin reservation row fills every AdminReservation key", async () => {
  const db = freshDb();
  try {
    seed(db);
    const { reservations } = await listReservations(sqliteSql(db), null);
    expect(reservations).toHaveLength(1);
    const row = reservations[0];
    for (const key of Object.keys(REQUIRED_KEYS)) {
      expect(row, `누락된 필드: ${key}`).toHaveProperty(key);
    }
    expect(row.item_photo).toBeNull();
    expect(row.admin_memo).toBeNull();
  } finally {
    db.close();
  }
});
