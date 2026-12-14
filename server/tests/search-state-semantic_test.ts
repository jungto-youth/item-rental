// 검색 + 상태 탭 — 의미 후보도 탭 안에서 뽑는지.
//
// 의미 후보는 SQL 이 아니라 JS 코사인 루프에서 고르므로, 후보를 추린 뒤 탭으로 거르면
// 다른 탭 물품이 SEMANTIC_CAP 자리를 차지해 탭 일치 물품이 밀려난다. 코사인 루프 안에서
// 거르는지는 이 파일에서만 검증한다(벡터 캐시가 isolate 전역이라 파일을 분리한다).
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

function vecBlob(v: number[]): Uint8Array {
  const out = new Uint8Array(v.length * 4);
  const dv = new DataView(out.buffer);
  v.forEach((x, i) => dv.setFloat32(i * 4, x, true));
  return out;
}

test("검색 + 대여 가능 탭: 의미 후보에서 다른 탭 물품은 빠진다", async () => {
  const fixture = httpFixture();
  const { db, env } = fixture;
  try {
    const cookie = await fixture.member("user");
    const insert = db.prepare(
      "INSERT INTO items (id, name, total_qty, embedding) VALUES (?1, ?2, 1, ?3)",
    );
    // 질의와 같은 방향 — 둘 다 의미 후보가 되지만 402 는 대여 중이다
    insert.run(401, "돗자리", vecBlob([1, 0, 0]));
    insert.run(402, "대형 돗자리", vecBlob([1, 0, 0]));
    db.prepare(
      "INSERT INTO reservations (item_id, member_id, status, qty) VALUES (402, 'user', 'rented', 1)",
    ).run();
    (env as unknown as { AI: unknown }).AI = { run: async () => ({ data: [[1, 0, 0]] }) };

    // 키워드로는 아무것도 맞지 않는 검색어 — 의미 후보만 남긴다
    const res = (await (
      await fixture.request(
        `/api/items?q=${encodeURIComponent("캠핑용품")}&state=available`,
        { headers: { cookie } },
      )
    ).json()) as { items: { id: number }[]; similar: boolean };

    expect(res.items.map((item) => item.id)).toEqual([401]);
    expect(res.similar).toBe(true);
  } finally {
    db.close();
  }
});
