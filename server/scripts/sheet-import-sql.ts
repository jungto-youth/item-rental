// 시트(구글시트) → D1 반영 SQL 생성기.
//
// 스크립트(import-items.ts)에서 분리한 이유: 생성된 SQL을 실제 마이그레이션 스키마에
// 적용해 보는 회귀 테스트(sheet-import-sql_test.ts)가 필요하기 때문이다.
// 이 경로는 서비스 계층을 거치지 않으므로, 보유 수량·폐기 전환 가드를 여기서 직접 건다.
//
// 재고 가드 (updateItem 과 같은 식):
//   새 R = 새 total_qty - 새 qty_repair
//   R >= 대여 중 + 승인 대기
//   R >= 예약 대기
//   폐기 전환이면 대여 중 + 승인 대기 + 예약 대기가 0
//
// 가드에 걸리면 total_qty 를 NULL 로 만들어 NOT NULL 제약으로 그 문장을 실패시킨다.
// 조용히 건너뛰면 시트와 DB 가 어긋난 채로 남기 때문이다.
export type ImportPlan = {
  id: string;
  name: string;
  description: string | null;
  total_qty: number;
  lifecycle: "active" | "retired";
  qty_repair: number;
  kind: "rental" | "consumable";
  location: string | null;
};

// SQL 문자열 리터럴 — ' 를 '' 로 이중화
const q = (v: string | null) =>
  v === null ? "NULL" : `'${v.replace(/'/g, "''")}'`;

const OPEN_STATUSES = "'rented', 'pending', 'reserved'";

function stockGuard(p: ImportPlan): string {
  const nextRentable = `(${p.total_qty} - ${p.qty_repair})`;
  const conditions = [
    `${nextRentable} >= (SELECT COALESCE(SUM(r.qty), 0) FROM reservations r
                          WHERE r.item_id = items.id AND r.status IN ('rented', 'pending'))`,
    `${nextRentable} >= (SELECT COALESCE(SUM(r.qty), 0) FROM reservations r
                          WHERE r.item_id = items.id AND r.status = 'reserved')`,
  ];
  if (p.lifecycle === "retired") {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM reservations r
                    WHERE r.item_id = items.id AND r.status IN (${OPEN_STATUSES}))`,
    );
  }
  return conditions.join("\n             AND ");
}

export function buildSheetImportSql(
  plan: ImportPlan[],
  opts: { update: boolean },
): string[] {
  const stmts: string[] = [];

  // locations 는 별도 테이블(0005) — CSV 의 이름을 먼저 확보한 뒤 id 로 참조한다.
  const locationNames = [
    ...new Set(plan.map((p) => p.location).filter((v): v is string => !!v)),
  ];
  for (const name of locationNames) {
    stmts.push(`INSERT OR IGNORE INTO locations (name) VALUES (${q(name)});`);
  }

  // items.location_id 참조식
  const locRef = (name: string | null) =>
    name === null
      ? "NULL"
      : `(SELECT id FROM locations WHERE name = ${q(name)})`;

  // items_fts 색인 문장 — server/src/services/item-fts.service.ts 와 같은 규칙
  // (위치는 locations 조인, 태그는 카테고리 이름). 여기서는 카테고리를 붙이지 않으므로 tags 는 빈 값.
  const ftsInsert = (predicate: string) =>
    `INSERT INTO items_fts (rowid, name, description, location, tags)\n` +
    `SELECT i.id, i.name, COALESCE(i.description, ''),\n` +
    `       COALESCE((SELECT l.name FROM locations l WHERE l.id = i.location_id), ''),\n` +
    `       COALESCE((SELECT group_concat(c.name, ' ') FROM (SELECT c.name FROM item_categories ic\n` +
    `          JOIN categories c ON c.id = ic.category_id\n` +
    `         WHERE ic.item_id = i.id ORDER BY c.name) c), '')\n` +
    `  FROM items i WHERE ${predicate}`;

  for (const p of plan) {
    // 멱등 가드 — 같은 source_key 가 있으면 건너뛴다
    stmts.push(
      `INSERT INTO items (name, description, total_qty, source_key, kind, lifecycle, qty_repair, location_id)\n` +
        `SELECT ${q(p.name)}, ${q(p.description)}, ${p.total_qty}, ${q(p.id)}, ${q(p.kind)}, ${q(p.lifecycle)}, ${p.qty_repair}, ${locRef(p.location)}\n` +
        `WHERE NOT EXISTS (SELECT 1 FROM items WHERE source_key = ${q(p.id)});`,
    );
    // INSERT가 0행이어도(이미 있음) FTS 행이 없으면 채운다
    stmts.push(
      ftsInsert(`i.source_key = ${q(p.id)}`) +
        `\n  AND NOT EXISTS (SELECT 1 FROM items_fts WHERE rowid = i.id);`,
    );
    if (opts.update) {
      // 기존 행 갱신 — 없는 key면 무시된다(0행 UPDATE).
      // 점유·예약 수량을 감당하지 못하면 total_qty 가 NULL 이 되어 NOT NULL 제약으로 실패한다.
      stmts.push(
        `UPDATE items SET name = ${q(p.name)}, description = ${q(p.description)},\n` +
          `       total_qty = CASE WHEN ${stockGuard(p)}\n` +
          `         THEN ${p.total_qty} ELSE NULL END,\n` +
          `       kind = ${q(p.kind)}, lifecycle = ${q(p.lifecycle)},\n` +
          `       qty_repair = ${p.qty_repair}, location_id = ${locRef(p.location)},\n` +
          `       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')\n` +
          `WHERE source_key = ${q(p.id)};`,
      );
      // 갱신된 텍스트를 FTS에도 반영 — DELETE+INSERT(FTS5는 UPSERT 미지원)
      stmts.push(
        `DELETE FROM items_fts WHERE rowid IN (SELECT id FROM items WHERE source_key = ${q(p.id)});\n` +
          ftsInsert(`i.source_key = ${q(p.id)}`) +
          ";",
      );
    }
  }

  return stmts;
}
