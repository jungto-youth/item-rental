// 목록 조회 인덱스 — 페이지네이션·필터 쿼리가 전체 스캔으로 떨어지지 않게 한다.
import { test, expect } from "vitest";
import { freshDb } from "./_migrated-db.ts";

test("list query indexes exist", () => {
  const db = freshDb();
  try {
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as {
        name: string;
      }[]
    ).map((row) => row.name);
    for (const name of [
      "idx_reservations_member_created",
      "idx_reservations_status_created",
      "idx_reservations_group",
      "idx_members_role_active",
    ]) {
      expect(names, `누락된 인덱스: ${name}`).toContain(name);
    }
  } finally {
    db.close();
  }
});
