// 폐기(retired) 물품은 의미 후보에서도 빠진다 — 후보 상한(8)을 차지하지 않게.
//
// 의미 후보는 SQL 이 아니라 isolate 벡터 캐시를 JS 로 도는 코사인이라, 후보 id 집합으로
// 거른다. 벡터 캐시가 파일(worker) 전역이므로 이 검증은 별도 파일에 둔다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

function vecBlob(v: number[]): Uint8Array {
  const out = new Uint8Array(v.length * 4);
  const dv = new DataView(out.buffer);
  v.forEach((x, i) => dv.setFloat32(i * 4, x, true));
  return out;
}

test("의미 후보 상한(8)을 폐기 물품이 모두 차지해도 살아 있는 물품이 남는다", async () => {
  const fixture = httpFixture();
  const { db, env } = fixture;
  try {
    const cookie = await fixture.member("retired-semantic");
    const insert = db.prepare(
      "INSERT INTO items (id, name, total_qty, lifecycle, embedding) VALUES (?1, ?2, 1, ?3, ?4)",
    );
    // 살아 있는 물품은 유사도가 살짝 낮다 — 폐기 물품 8개가 상한을 다 먹으면 밀려난다
    insert.run(1, "돗자리", "active", vecBlob([0.9, 0.1, 0]));
    for (let i = 0; i < 8; i++) {
      insert.run(100 + i, `폐기 돗자리 ${i}`, "retired", vecBlob([1, 0, 0]));
    }
    (env as unknown as { AI: unknown }).AI = { run: async () => ({ data: [[1, 0, 0]] }) };

    const res = (await (
      await fixture.request(`/api/items?q=${encodeURIComponent("캠핑용품")}`, {
        headers: { cookie },
      })
    ).json()) as { items: { id: number }[]; similar: boolean };

    expect(res.items.map((item) => item.id)).toEqual([1]);
    expect(res.similar).toBe(true);
  } finally {
    db.close();
  }
});
