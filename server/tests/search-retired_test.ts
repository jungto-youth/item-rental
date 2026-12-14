// 폐기(retired) 물품은 검색 후보가 아니다 — 후보 상한을 먹지 않도록 단계마다 같은 조건을 건다.
//
// 최종 목록 SQL 이 폐기 물품을 걸러내긴 하지만, 후보를 뽑는 단계에서 걸러야 한다.
// 폐기 물품이 FTS 상위 50(또는 의미 상위 8)을 차지하면 살아 있는 물품이 그만큼 밀려난다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

async function setup(
  items: { id: number; name: string; description?: string; lifecycle?: string }[],
) {
  const fixture = httpFixture();
  const { db, env } = fixture;
  const cookie = await fixture.member("retired-search");
  for (const item of items) {
    db.prepare(
      "INSERT INTO items (id, name, description, lifecycle, total_qty) VALUES (?1, ?2, ?3, ?4, 1)",
    ).run(item.id, item.name, item.description ?? null, item.lifecycle ?? "active");
    // 폐기해도 색인 행은 남는다(삭제만 색인에서 지운다) — 픽스처도 그 상태를 재현한다
    db.prepare(
      "INSERT INTO items_fts (rowid, name, description, location, tags) VALUES (?1, ?2, ?3, '', '')",
    ).run(item.id, item.name, item.description ?? "");
  }
  (env as unknown as { AI: unknown }).AI = {
    run: async () => ({ data: [[1, 0, 0]] }),
  };
  const search = async (q: string) =>
    (await (
      await fixture.request(`/api/items?q=${encodeURIComponent(q)}`, {
        headers: { cookie },
      })
    ).json()) as { items: { id: number }[]; similar: boolean };
  return { ...fixture, search };
}

test("FTS 후보 상한(50)을 폐기 물품이 차지해도 살아 있는 물품이 남는다", async () => {
  // 이름이 같으면 bm25 동점 → rowid DESC 로 폐기 물품(높은 id)이 50칸을 모두 차지한다.
  // 살아 있는 물품(id 1)은 51위로 밀려 FTS 후보에서 빠지던 케이스.
  const retired = Array.from({ length: 50 }, (_, i) => ({
    id: 100 + i,
    name: "보관박스",
    lifecycle: "retired",
  }));
  const { db, search } = await setup([{ id: 1, name: "보관박스" }, ...retired]);
  try {
    const res = await search("보관박스");
    expect(res.items.map((item) => item.id)).toEqual([1]);
    expect(res.similar).toBe(false);
  } finally {
    db.close();
  }
});

test("LIKE 후보는 이미 폐기 물품을 거른다 (회귀)", async () => {
  const { db, search } = await setup([
    { id: 2, name: "보관함", description: "의자 보관용" },
    ...Array.from({ length: 5 }, (_, i) => ({
      id: 200 + i,
      name: `의자 ${i}`,
      lifecycle: "retired",
    })),
  ]);
  try {
    const res = await search("의자");
    expect(res.items.map((item) => item.id)).toEqual([2]);
  } finally {
    db.close();
  }
});
