// 고정 창(fixed window) 레이트 리밋 — 검색처럼 비용이 드는 엔드포인트의 1차 방어.
//
// 창은 시각을 windowMs 로 나눈 경계에 맞춘다(예: 60초 창이면 매 분 00초에 초기화).
// 남은 시간을 Retry-After 로 돌려주므로, 막힌 쪽은 언제 다시 시도할지 알 수 있다.
import { test, expect } from "vitest";
import { createRateLimiter } from "../src/services/rate-limit.ts";

const MINUTE = 60_000;

test("정해진 횟수까지 허용하고 다음 요청을 막는다", () => {
  let now = 1_000_000;
  const limiter = createRateLimiter({ limit: 2, windowMs: MINUTE, now: () => now });

  expect(limiter.hit("member:1").ok).toBe(true);
  expect(limiter.hit("member:1").ok).toBe(true);
  expect(limiter.hit("member:1").ok).toBe(false);
});

test("차단 시 남은 창 시간을 초 단위로 돌려준다", () => {
  // 1_000_000ms 는 창 경계(960_000)에서 40초 지난 시점 — 20초 남았다
  let now = 1_000_000;
  const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, now: () => now });

  limiter.hit("member:1");
  const denied = limiter.hit("member:1");
  expect(denied.ok).toBe(false);
  if (!denied.ok) expect(denied.retryAfterSec).toBe(20);
});

test("창이 지나면 다시 허용한다", () => {
  let now = 1_000_000;
  const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, now: () => now });

  expect(limiter.hit("member:1").ok).toBe(true);
  expect(limiter.hit("member:1").ok).toBe(false);
  now += MINUTE; // 다음 창
  expect(limiter.hit("member:1").ok).toBe(true);
});

test("키가 다르면 서로의 한도에 영향을 주지 않는다", () => {
  const now = 1_000_000;
  const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, now: () => now });

  expect(limiter.hit("member:1").ok).toBe(true);
  expect(limiter.hit("member:1").ok).toBe(false);
  // 같은 시각이라도 다른 키는 자기 한도로 센다 — 같은 네트워크(IP)의 다른 회원
  expect(limiter.hit("member:2").ok).toBe(true);
  expect(limiter.hit("ip:203.0.113.1").ok).toBe(true);
});

test("키가 한도를 넘게 쌓이면 창이 지난 키를 정리한다", () => {
  let now = 1_000_000;
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: MINUTE,
    maxKeys: 2,
    now: () => now,
  });

  limiter.hit("a");
  limiter.hit("b");
  now += MINUTE; // a·b 는 지난 창
  limiter.hit("c");

  // 지난 창 키가 남아 있으면 size 는 3 — 정리되면 이번 창 키 하나만 남는다
  expect(limiter.size()).toBe(1);
});
