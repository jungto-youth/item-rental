// 레이어 규칙 — SQL 은 server/src/services 만 소유한다.
// 라우트가 db.query/db.batch 를 직접 부르면 HTTP 파싱·검증과 데이터 접근이 섞인다.
//
// 기존 ast-grep 규칙(rules/ast-grep-rules)은 편집기 보조로 남기고, CI에서는 이 구조
// 테스트가 같은 규칙을 강제한다 — 새 라우트 파일이 규칙을 어기면 바로 실패한다.
import { readdirSync, readFileSync } from "node:fs";
import { test, expect } from "vitest";

const routesDir = new URL("../src/routes/", import.meta.url);

function routeFiles(): string[] {
  const out: string[] = [];
  const walk = (url: URL) => {
    for (const entry of readdirSync(url, { withFileTypes: true })) {
      const child = new URL(entry.name, url);
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, url));
      else if (entry.name.endsWith(".ts")) out.push(child.pathname);
    }
  };
  walk(routesDir);
  return out.sort();
}

test("routes do not run SQL directly", () => {
  const violations: string[] = [];
  for (const file of routeFiles()) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (/\bdb\.(query|batch)\(/.test(line)) {
        violations.push(`${file.replace(routesDir.pathname, "routes/")}:${index + 1} ${line.trim()}`);
      }
    });
  }
  expect(violations).toEqual([]);
});
