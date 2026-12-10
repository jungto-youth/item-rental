// 관리자 물품 목록 — 서버 검색·상태 필터·페이지네이션 계약.
// 화면이 1000건을 받아 클라이언트에서 거르던 경로를 서버 조회로 옮긴다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

function seed(db: ReturnType<typeof httpFixture>["db"]) {
  db.exec(`
    INSERT INTO items (id, name, total_qty, qty_repair, lifecycle, kind) VALUES
      (1, '4인용 텐트', 5, 0, 'active', 'rental'),
      (2, 'LED 랜턴', 4, 0, 'active', 'rental'),
      (3, '텐트 수리품', 2, 2, 'active', 'rental'),
      (4, '폐기 텐트', 1, 0, 'retired', 'rental');
  `);
}

test("admin list applies q and state on the server", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    seed(db);
    const admin = await cookie("admin", "admin");
    const res = await request(
      "/api/admin/items?q=텐트&state=repair&limit=1&offset=0",
      { headers: { cookie: admin } },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: { id: number }[];
      total: number;
      matched: number;
      summary: unknown;
      hasMore: boolean;
    };
    expect(body.items.map((item) => item.id)).toEqual([3]);
    expect(body.matched).toBe(1);
    // total 은 state 와 무관하지만 q·category 는 적용된 수다 (랜턴 제외, 폐기 포함).
    expect(body.total).toBe(3);
    expect(body.summary).toBeDefined();
    expect(body.hasMore).toBe(false);
  } finally {
    db.close();
  }
});

test("admin list pagination reports hasMore from the filtered count", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    seed(db);
    const admin = await cookie("admin", "admin");
    const first = await request("/api/admin/items?q=텐트&limit=1&offset=0", {
      headers: { cookie: admin },
    });
    const firstBody = (await first.json()) as {
      items: { id: number }[];
      hasMore: boolean;
    };
    // q=텐트 → 1, 3, 4 (폐기 포함). offset 0 + limit 1 이면 남은 것이 있다.
    expect(firstBody.items).toHaveLength(1);
    expect(firstBody.hasMore).toBe(true);

    const last = await request("/api/admin/items?q=텐트&limit=10&offset=2", {
      headers: { cookie: admin },
    });
    const lastBody = (await last.json()) as { items: unknown[]; hasMore: boolean };
    expect(lastBody.items).toHaveLength(1);
    expect(lastBody.hasMore).toBe(false);
  } finally {
    db.close();
  }
});
