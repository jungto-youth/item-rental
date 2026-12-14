// 검색 + 상태 탭 통합 — 탭 조건은 후보 단계에서 적용돼야 한다.
//
// 이전 구조는 검색이 상위 30개를 먼저 자르고 화면이 탭으로 걸렀다. 그래서 30등 밖에 있는
// 탭 일치 물품은 결과에서 사라졌다("대여 가능" 탭에서 검색하면 실제로 있는데 '없습니다').
// 이제 검색도 state 를 받아 FTS·LIKE·의미 후보 각각을 탭 안으로 좁힌 뒤 30개를 고른다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

const RENTED_COUNT = 30;

async function setup() {
  const fixture = httpFixture();
  const { db, env } = fixture;
  const cookie = await fixture.member("user");
  // items 와 items_fts 는 앱의 쓰기 경로가 함께 갱신한다 — 픽스처도 둘 다 채운다
  const addItem = (
    id: number,
    name: string,
    description: string | null = null,
    qty = { total: 1, repair: 0 },
  ) => {
    db.prepare(
      "INSERT INTO items (id, name, description, total_qty, qty_repair) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).run(id, name, description, qty.total, qty.repair);
    db.prepare(
      "INSERT INTO items_fts (rowid, name, description, location, tags) VALUES (?1, ?2, ?3, '', '')",
    ).run(id, name, description ?? "");
  };
  const addRented = db.prepare(
    "INSERT INTO reservations (item_id, member_id, status, qty) VALUES (?1, 'user', 'rented', 1)",
  );
  // 이름으로 맞는 30종 — 전부 대여 중이라 '대여 가능' 탭에서는 빠져야 한다
  for (let i = 1; i <= RENTED_COUNT; i++) {
    addItem(i, `대여의자 ${String(i).padStart(2, "0")}`);
    addRented.run(i);
  }
  // 설명으로만 맞는 1종 — 이름 일치(가중치 3)보다 낮아 전체 랭킹 31위로 밀린다
  addItem(100, "보관함", "의자 보관용");
  // 수리 중 1종 — 수리 수량이 보유 수량과 같아 '대여 가능'에는 들지 않는다 ('수리 중' 탭 검증용)
  addItem(200, "수리의자", null, { total: 1, repair: 1 });
  // 3글자 이상 토큰(FTS 경로)으로만 맞는 대여 가능 1종
  addItem(300, "대여의자 보관함");
  (env as unknown as { AI: unknown }).AI = {
    run: async () => ({ data: [[1, 0, 0]] }),
  };
  const search = async (qs: string) =>
    (await (
      await fixture.request(`/api/items?${qs}`, { headers: { cookie } })
    ).json()) as { items: { id: number }[]; similar: boolean };
  return { ...fixture, search };
}

test("검색 + 대여 가능 탭: 30위 밖에 있는 탭 일치 물품도 찾는다", async () => {
  const { db, search } = await setup();
  try {
    const res = await search(`q=${encodeURIComponent("의자")}&state=available`);
    const ids = res.items.map((item) => item.id);
    // 설명 일치(100)는 전체 랭킹에서 31위 — 탭을 먼저 적용해야 살아남는다
    expect(ids).toContain(100);
    expect(ids.every((id) => id === 100 || id === 300)).toBe(true);
    expect(res.similar).toBe(false);
  } finally {
    db.close();
  }
});

test("검색 + 대여 중 탭: 다른 상태의 물품은 결과에 들어오지 않는다", async () => {
  const { db, search } = await setup();
  try {
    const res = await search(`q=${encodeURIComponent("의자")}&state=rented`);
    expect(res.items).toHaveLength(RENTED_COUNT);
    expect(res.items.every((item) => item.id <= RENTED_COUNT)).toBe(true);
  } finally {
    db.close();
  }
});

test("검색 + 수리 중 탭: 수리 수량이 있는 물품만 남는다", async () => {
  const { db, search } = await setup();
  try {
    const res = await search(`q=${encodeURIComponent("의자")}&state=repair`);
    expect(res.items.map((item) => item.id)).toEqual([200]);
  } finally {
    db.close();
  }
});

test("검색 + 대여 가능 탭: FTS(3글자↑) 후보도 탭 안에서 뽑는다", async () => {
  const { db, search } = await setup();
  try {
    const res = await search(`q=${encodeURIComponent("대여의자")}&state=available`);
    expect(res.items.map((item) => item.id)).toEqual([300]);
  } finally {
    db.close();
  }
});

test("검색 + 탭 없음: 종전과 같이 전체 랭킹 상위 30개를 유지한다", async () => {
  const { db, search } = await setup();
  try {
    const res = await search(`q=${encodeURIComponent("의자")}`);
    expect(res.items).toHaveLength(30);
    expect(res.items.map((item) => item.id)).not.toContain(100);
    expect(res.similar).toBe(false);
  } finally {
    db.close();
  }
});
