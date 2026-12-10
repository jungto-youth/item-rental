// Vitest 공용 픽스처 — 실제 마이그레이션 파일로 in-memory SQLite 스키마를 만든다.
// 테스트용 DDL 사본이 프로덕션 스키마와 어긋나는 것을 막는다.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import type { Sql } from "../src/db.ts";

const migrationsDir = new URL("../../migrations-d1/", import.meta.url);
const schema = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, migrationsDir), "utf8"))
  .join("\n");

export function freshDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return db;
}

// db.ts(getDb)와 같은 시그니처. 번호 파라미터(?1)는 전달 순서대로 묶인다.
export function sqliteSql(db: DatabaseSync): Sql {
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
