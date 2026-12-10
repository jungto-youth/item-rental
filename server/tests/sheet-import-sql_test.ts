// 시트 반영 SQL 회귀 테스트 — 생성된 SQL을 실제 마이그레이션 스키마에 적용해
// 재고 가드가 서비스(updateItem)와 같은 불변식을 지키는지 검증한다.
//
// 왜 필요한가: 이 SQL은 서비스 계층을 거치지 않고 시트 재반영 경로가 직접 실행한다.
// 가드가 없으면 대여 중·승인 대기·예약 대기 수량보다 보유 수량을 줄여
// 재고가 음수가 되고, 승인 불가능한 예약이 남는다.
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, expect } from "vitest";
import { buildSheetImportSql, type ImportPlan } from "../scripts/sheet-import-sql.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const migrationsDir = new URL("../../migrations-d1/", import.meta.url);
const schema = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, migrationsDir), "utf8"))
  .join("\n");

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return db;
}

let seq = 0;
function addMember(db: DatabaseSync): string {
  const id = `m${++seq}`;
  db.prepare("INSERT INTO members (id, email, name) VALUES (?1, ?2, ?3)")
    .run(id, `${id}@jungto.org`, `회원${seq}`);
  return id;
}

function addReservation(db: DatabaseSync, status: string, qty: number) {
  db.prepare(
    `INSERT INTO reservations (item_id, member_id, status, qty) VALUES (1, ?1, ?2, ?3)`,
  ).run(addMember(db), status, qty);
}

function existingItem(db: DatabaseSync, totalQty = 5) {
  db.prepare(
    `INSERT INTO items (id, name, source_key, total_qty, lifecycle)
     VALUES (1, '텐트', 'Y26-001', ?1, 'active')`,
  ).run(totalQty);
}

function plan(overrides: Partial<ImportPlan> = {}): ImportPlan {
  return {
    id: "Y26-001",
    name: "텐트",
    description: null,
    total_qty: 5,
    lifecycle: "active",
    qty_repair: 0,
    kind: "rental",
    location: "비품실",
    ...overrides,
  };
}

function apply(db: DatabaseSync, plans: ImportPlan[]) {
  db.exec(buildSheetImportSql(plans, { update: true }).join("\n"));
}

function itemTotal(db: DatabaseSync): number {
  const row = db.prepare("SELECT total_qty FROM items WHERE id = 1").get() as
    | { total_qty: number }
    | undefined;
  return Number(row?.total_qty);
}

test("sheet import: 대여 중+승인 대기보다 보유를 줄이면 문장이 실패하고 값은 그대로다", () => {
  const db = freshDb();
  try {
    existingItem(db, 5);
    addReservation(db, "rented", 3);
    addReservation(db, "pending", 2);

    expect(() => apply(db, [plan({ total_qty: 3 })])).toThrow(/NOT NULL/);
    expect(itemTotal(db)).toBe(5);
  } finally {
    db.close();
  }
});

test("sheet import: 예약 대기보다 보유를 줄이면 문장이 실패한다", () => {
  const db = freshDb();
  try {
    existingItem(db, 5);
    addReservation(db, "reserved", 4);

    expect(() => apply(db, [plan({ total_qty: 3 })])).toThrow(/NOT NULL/);
    expect(itemTotal(db)).toBe(5);
  } finally {
    db.close();
  }
});

test("sheet import: 점유 수량을 감당하면 보유 수량과 FTS를 함께 갱신한다", () => {
  const db = freshDb();
  try {
    existingItem(db, 5);
    addReservation(db, "rented", 2);

    apply(db, [
      plan({
        name: "텐트 (갱신)",
        description: "새 설명",
        total_qty: 4,
        location: "창고",
      }),
    ]);

    const item = db.prepare("SELECT name, total_qty, description FROM items WHERE id = 1")
      .get() as { name: string; total_qty: number; description: string };
    expect(item).toEqual({ name: "텐트 (갱신)", total_qty: 4, description: "새 설명" });

    const fts = db.prepare(
      "SELECT name, description, location FROM items_fts WHERE rowid = 1",
    ).get() as { name: string; description: string; location: string };
    expect(fts).toEqual({ name: "텐트 (갱신)", description: "새 설명", location: "창고" });
  } finally {
    db.close();
  }
});

test("sheet import: 미시작 대여가 남아 있으면 폐기 전환이 실패한다", () => {
  const db = freshDb();
  try {
    existingItem(db, 5);
    addReservation(db, "pending", 1);

    expect(() =>
      apply(db, [plan({ lifecycle: "retired", total_qty: 5 })]),
    ).toThrow(/NOT NULL/);

    const item = db.prepare("SELECT lifecycle FROM items WHERE id = 1").get() as {
      lifecycle: string;
    };
    expect(item.lifecycle).toBe("active");
  } finally {
    db.close();
  }
});

// seed.ts 는 D1 접속 없이 SQL 파일을 만들므로, 실제 스크립트를 실행해 나온 산출물을
// 마이그레이션 스키마에 그대로 적용해 본다 — "생성만 되고 실행은 안 되는" 회귀를 잡는다.
test("db:seed 생성 SQL이 현재 스키마에 적용된다", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/seed.ts", import.meta.url))], {
    cwd: repoRoot,
    stdio: "pipe",
  });

  const seedSql = readFileSync(new URL("../scripts/out/seed.sql", import.meta.url), "utf8");
  const db = freshDb();
  try {
    expect(() => db.exec(seedSql)).not.toThrow();
    const row = db.prepare(
      "SELECT COUNT(*) AS n FROM items_fts WHERE rowid IN (SELECT id FROM items)",
    ).get() as { n: number };
    expect(Number(row.n)).toBeGreaterThan(0);
  } finally {
    db.close();
  }
});
