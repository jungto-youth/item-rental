// 목록 페이지네이션 — limit/offset, hasMore, 마지막 페이지, 검색·필터 유지.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";

test("admin members: pagination, hasMore, search, active admin count", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    const admin = await cookie("admin", "admin");
    db.exec(`
      INSERT INTO members (id, email, name, created_at) VALUES
        ('m1', 'm1@jungto.org', '김하늘', '2026-01-03'),
        ('m2', 'm2@jungto.org', '이바다', '2026-01-02');
    `);
    const first = await request("/api/admin/members?limit=2", {
      headers: { cookie: admin },
    });
    const firstBody = (await first.json()) as {
      members: { id: string }[];
      hasMore: boolean;
      activeAdminCount: number;
    };
    expect(firstBody.members).toHaveLength(2);
    expect(firstBody.hasMore).toBe(true);
    expect(firstBody.activeAdminCount).toBe(1);

    const last = await request("/api/admin/members?limit=2&offset=2", {
      headers: { cookie: admin },
    });
    const lastBody = (await last.json()) as {
      members: { id: string }[];
      hasMore: boolean;
    };
    expect(lastBody.members).toHaveLength(1);
    expect(lastBody.hasMore).toBe(false);

    const searched = await request("/api/admin/members?q=바다", {
      headers: { cookie: admin },
    });
    const searchedBody = (await searched.json()) as {
      members: { id: string }[];
      hasMore: boolean;
    };
    expect(searchedBody.members.map((m) => m.id)).toEqual(["m2"]);
    expect(searchedBody.hasMore).toBe(false);
  } finally {
    db.close();
  }
});

test("admin inquiries: status filter, counts, pagination", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    const admin = await cookie("admin", "admin");
    await cookie("member");
    db.exec(`
      INSERT INTO inquiries (member_id, title, body, status, created_at) VALUES
        ('member', '텐트 문의', '본문', 'open', '2026-01-03');
      INSERT INTO inquiries
        (member_id, title, body, status, answer, answered_by, answered_at, created_at)
      VALUES
        ('member', '반납 문의', '본문', 'answered', '답변', 'admin',
         '2026-01-02T10:00:00.000Z', '2026-01-02');
    `);
    const filtered = await request(
      "/api/admin/inquiries?status=open&limit=30",
      { headers: { cookie: admin } },
    );
    const body = (await filtered.json()) as {
      inquiries: { id: number; title: string }[];
      hasMore: boolean;
      counts: { all: number; open: number; answered: number };
    };
    expect(body.inquiries).toHaveLength(1);
    expect(body.counts).toEqual({ all: 2, open: 1, answered: 1 });

    const searched = await request("/api/admin/inquiries?q=반납", {
      headers: { cookie: admin },
    });
    const searchedBody = (await searched.json()) as {
      inquiries: { title: string }[];
      counts: { all: number; open: number; answered: number };
    };
    expect(searchedBody.inquiries.map((i) => i.title)).toEqual(["반납 문의"]);
    expect(searchedBody.counts).toEqual({ all: 1, open: 0, answered: 1 });
  } finally {
    db.close();
  }
});

test("my reservations: active scope is complete and history excludes active", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    const member = await cookie("member");
    db.exec(`INSERT INTO items (id, name, total_qty) VALUES (1, '텐트', 5);`);
    // 오래된 대여 중 1건 + 그 뒤의 반납 이력 31건
    db.prepare(
      "INSERT INTO reservations (item_id, member_id, status, qty, created_at) VALUES (1, 'member', 'rented', 1, '2020-01-01T00:00:00.000Z')",
    ).run();
    for (let i = 1; i <= 31; i++) {
      db.prepare(
        "INSERT INTO reservations (item_id, member_id, status, qty, created_at) VALUES (1, 'member', 'returned', 1, ?)",
      ).run(`2026-01-${String(i).padStart(2, "0")}T00:00:00.000Z`);
    }

    const active = await request("/api/reservations/mine?scope=active", {
      headers: { cookie: member },
    });
    const activeBody = (await active.json()) as {
      reservations: { status: string }[];
      hasMore: boolean;
    };
    expect(activeBody.reservations.map((r) => r.status)).toEqual(["rented"]);
    expect(activeBody.hasMore).toBe(false);

    const history = await request(
      "/api/reservations/mine?scope=history&limit=30",
      { headers: { cookie: member } },
    );
    const historyBody = (await history.json()) as {
      reservations: { status: string }[];
      hasMore: boolean;
    };
    expect(historyBody.reservations).toHaveLength(30);
    expect(historyBody.hasMore).toBe(true);
    expect(historyBody.reservations.every((r) => r.status === "returned")).toBe(true);

    const last = await request(
      "/api/reservations/mine?scope=history&limit=30&offset=30",
      { headers: { cookie: member } },
    );
    const lastBody = (await last.json()) as {
      reservations: unknown[];
      hasMore: boolean;
    };
    expect(lastBody.reservations).toHaveLength(1);
    expect(lastBody.hasMore).toBe(false);
  } finally {
    db.close();
  }
});

test("my reservations: unknown scope is rejected", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    const member = await cookie("member");
    const res = await request("/api/reservations/mine?scope=unknown", {
      headers: { cookie: member },
    });
    expect(res.status).toBe(400);
  } finally {
    db.close();
  }
});

test("my reservations and inquiries paginate with hasMore", async () => {
  const { db, request, cookie } = httpFixture();
  try {
    const member = await cookie("member");
    db.exec(`
      INSERT INTO items (id, name, total_qty) VALUES (1, '텐트', 3);
      INSERT INTO reservations (item_id, member_id, status, qty, created_at) VALUES
        (1, 'member', 'returned', 1, '2026-01-03'),
        (1, 'member', 'returned', 1, '2026-01-02');
      INSERT INTO inquiries (member_id, title, body, status, created_at) VALUES
        ('member', '첫 문의', '본문', 'open', '2026-01-03'),
        ('member', '둘째 문의', '본문', 'open', '2026-01-02');
    `);

    const resPage = await request("/api/reservations/mine?limit=1", {
      headers: { cookie: member },
    });
    const resBody = (await resPage.json()) as {
      reservations: unknown[];
      hasMore: boolean;
    };
    expect(resBody.reservations).toHaveLength(1);
    expect(resBody.hasMore).toBe(true);

    const resLast = await request("/api/reservations/mine?limit=1&offset=1", {
      headers: { cookie: member },
    });
    const resLastBody = (await resLast.json()) as {
      reservations: unknown[];
      hasMore: boolean;
    };
    expect(resLastBody.reservations).toHaveLength(1);
    expect(resLastBody.hasMore).toBe(false);

    const inqPage = await request("/api/inquiries/mine?limit=1", {
      headers: { cookie: member },
    });
    const inqBody = (await inqPage.json()) as {
      inquiries: unknown[];
      hasMore: boolean;
    };
    expect(inqBody.inquiries).toHaveLength(1);
    expect(inqBody.hasMore).toBe(true);
  } finally {
    db.close();
  }
});
