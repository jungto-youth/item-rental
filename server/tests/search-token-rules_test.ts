// 검색 토큰 결합 규칙 — docs/architecture/search.md 의 정책 표를 그대로 검증한다.
//
//   3글자 이상 : FTS5 MATCH + bm25 — 모든 긴 토큰이 들어 있어야 후보 (AND)
//   1~2글자   : LIKE 가중 점수 — 하나라도 맞으면 후보 (OR)
//   혼합      : 두 랭커의 독립 후보를 RRF 로 융합 — 긴 토큰은 랭킹 신호이지 범위 제한이 아니다
//
// trigram 은 3글자 미만 토큰을 만들 수 없어 긴 토큰은 FTS, 짧은 토큰은 LIKE 로 나뉜다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

async function setup(items: { id: number; name: string; description?: string }[]) {
  const fixture = httpFixture();
  const { db, env } = fixture;
  const cookie = await fixture.member("token-rules");
  for (const item of items) {
    db.prepare(
      "INSERT INTO items (id, name, description, total_qty) VALUES (?1, ?2, ?3, 1)",
    ).run(item.id, item.name, item.description ?? null);
    // items_fts 는 앱의 쓰기 경로가 items 와 함께 갱신한다 — 픽스처도 둘 다 채운다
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

test("긴 토큰만 있으면 모두 들어 있어야 후보가 된다 (AND)", async () => {
  const { db, search } = await setup([
    { id: 1, name: "캠핑박스 보관함" },
    { id: 2, name: "캠핑박스" },
    { id: 3, name: "보관함" },
  ]);
  try {
    const res = await search("캠핑박스 보관함");
    expect(res.items.map((item) => item.id)).toEqual([1]);
  } finally {
    db.close();
  }
});

test("짧은 토큰만 있으면 하나라도 맞으면 후보가 된다 (OR + 가중 점수)", async () => {
  const { db, search } = await setup([
    { id: 10, name: "의자" },
    { id: 11, name: "텐트" },
    { id: 12, name: "보관함", description: "의자 텐트" },
  ]);
  try {
    const res = await search("의자 텐트");
    // 이름 일치(3+3)가 설명 일치(1+1)보다 위, 이름끼리 동점은 id DESC
    expect(res.items.map((item) => item.id)).toEqual([11, 10, 12]);
  } finally {
    db.close();
  }
});

test("혼합 검색: 짧은 토큰만 맞는 물품도 후보가 된다 (긴 토큰은 범위 제한이 아니다)", async () => {
  const { db, search } = await setup([
    { id: 20, name: "4인용 텐트" },
    { id: 21, name: "텐트" },
    { id: 22, name: "4인용 의자" },
  ]);
  try {
    const res = await search("4인용 텐트");
    // '4인용'은 긴 토큰(FTS AND), '텐트'는 짧은 토큰(LIKE 독립 목록)이라
    // 긴 토큰이 없는 21번도 RRF 융합 상위에 남는다 — 정책상 의도된 재현율이다.
    expect(res.items.map((item) => item.id).sort()).toEqual([20, 21, 22]);
  } finally {
    db.close();
  }
});
