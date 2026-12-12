// 배포 정적 자산 보안 헤더 — CSP 는 스크립트 인라인을 허용하지 않고, HSTS 를 포함한다.
import { readFileSync } from "node:fs";
import { test, expect } from "vitest";

const headers = readFileSync(
  new URL("../../web/public/_headers", import.meta.url),
  "utf8",
);

test("static assets ship CSP and HSTS headers", () => {
  expect(headers).toMatch(/Content-Security-Policy:/);
  expect(headers).toMatch(/Strict-Transport-Security:\s*max-age=\d+/);
  // 스크립트는 self 만 — unsafe-inline/nonce 없는 정적 자산이라 hash 로 좁힐 대상이 없다.
  expect(headers).toMatch(/script-src 'self'/);
  expect(headers).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(headers).toMatch(/frame-ancestors 'none'/);
  expect(headers).toMatch(/X-Content-Type-Options:\s*nosniff/);
});
