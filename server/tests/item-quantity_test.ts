// 물품 보유 수량 하한 — DB 수준에서 1 미만을 거절한다.
import { test, expect } from "vitest";
import { freshDb } from "./_migrated-db.ts";

test("items.total_qty below 1 is rejected by the database", () => {
  const db = freshDb();
  try {
    expect(() =>
      db.prepare("INSERT INTO items (name, total_qty) VALUES ('0개', 0)").run(),
    ).toThrow();
    expect(() =>
      db.prepare("INSERT INTO items (name, total_qty) VALUES ('음수', -1)").run(),
    ).toThrow();

    db.prepare("INSERT INTO items (name, total_qty) VALUES ('정상', 1)").run();
    expect(() =>
      db.prepare("UPDATE items SET total_qty = 0 WHERE name = '정상'").run(),
    ).toThrow();
    expect(
      (db.prepare("SELECT total_qty FROM items WHERE name = '정상'").get() as {
        total_qty: number;
      }).total_qty,
    ).toBe(1);
  } finally {
    db.close();
  }
});
