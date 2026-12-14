// 검색 레이트 리밋 — 회원 단위와 IP 단위를 이중으로 센다.
//
// 이전에는 IP 하나로만 셌기 때문에, 같은 와이파이(교실·동아리) 뒤의 회원들이 서로의
// 한도를 잡아먹었다. 회원 한도(30/분)와 네트워크 한도(120/분)를 분리하고, 어느 한쪽이라도
// 넘으면 429 + Retry-After 로 응답한다.
//
// 레이트 리밋 상태는 isolate 모듈 전역이라 파일 안 테스트끼리 공유된다 —
// 테스트마다 회원 id 와 IP 를 다르게 써서 서로 간섭하지 않게 한다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

const MEMBER_LIMIT = 30;
const IP_LIMIT = 120;

async function setup(ai = true) {
  const fixture = httpFixture();
  if (ai) {
    // 의미 검색이 매 요청 Workers AI 를 부르지 않게 — 임베딩이 없어 후보는 비어 있다
    (fixture.env as unknown as { AI: unknown }).AI = {
      run: async () => ({ data: [[1, 0, 0]] }),
    };
  }
  const search = (cookie: string, ip: string) =>
    fixture.request(`/api/items?q=${encodeURIComponent("의자")}`, {
      headers: { cookie, "cf-connecting-ip": ip },
    });
  return { ...fixture, search };
}

test("같은 IP의 두 회원은 각자의 한도로 센다", async () => {
  const { db, member, search } = await setup();
  try {
    const ip = "203.0.113.10";
    const a = await member("rate-shared-a");
    const b = await member("rate-shared-b");

    for (let i = 0; i < MEMBER_LIMIT; i++) {
      expect((await search(a, ip)).status).toBe(200);
    }
    // 이전에는 여기서 IP 한도(30)가 먼저 걸려 429 였다
    for (let i = 0; i < MEMBER_LIMIT; i++) {
      expect((await search(b, ip)).status).toBe(200);
    }
  } finally {
    db.close();
  }
});

test("회원 한도를 넘으면 429와 Retry-After를 준다", async () => {
  const { db, member, search } = await setup();
  try {
    const cookie = await member("rate-solo");
    const ip = "203.0.113.11";

    for (let i = 0; i < MEMBER_LIMIT; i++) {
      expect((await search(cookie, ip)).status).toBe(200);
    }
    const denied = await search(cookie, ip);
    expect(denied.status).toBe(429);
    // errorText 가 429 를 사용자 문구로 매핑하므로 code 는 그대로 유지한다
    expect(await denied.json()).toEqual({ error: "too_many_requests" });
    const retryAfter = Number(denied.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
  } finally {
    db.close();
  }
});

test("한 회원이 한도를 넘겨도 같은 IP의 다른 회원 한도는 남는다", async () => {
  const { db, member, search } = await setup();
  try {
    const ip = "203.0.113.13";
    const hammer = await member("rate-hammer");
    const other = await member("rate-other");

    // 회원 한도에 걸린 요청은 비용이 없으므로 IP 예산을 쓰지 않아야 한다.
    // (IP 예산을 함께 깎으면 한 사람이 두들겨 동료 전체를 막는다)
    for (let i = 0; i < IP_LIMIT + MEMBER_LIMIT; i++) await search(hammer, ip);
    for (let i = 0; i < MEMBER_LIMIT; i++) {
      expect((await search(other, ip)).status).toBe(200);
    }
  } finally {
    db.close();
  }
});

test("같은 IP에서 회원들이 합계 IP 한도를 넘기면 429다", async () => {
  const { db, member, search } = await setup();
  try {
    const ip = "203.0.113.12";
    const perMember = MEMBER_LIMIT;
    const members = IP_LIMIT / perMember; // 4명 × 30회 = 120회

    const cookies: string[] = [];
    for (let i = 0; i < members; i++) cookies.push(await member(`rate-ip-${i}`));
    for (const cookie of cookies) {
      for (let i = 0; i < perMember; i++) {
        expect((await search(cookie, ip)).status).toBe(200);
      }
    }

    const extra = await member("rate-ip-extra");
    const denied = await search(extra, ip);
    expect(denied.status).toBe(429);
    expect(Number(denied.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  } finally {
    db.close();
  }
});
