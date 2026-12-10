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
