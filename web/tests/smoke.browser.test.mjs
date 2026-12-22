// 웹 앱 스모크 테스트 — 실제 페이지를 고정 fixture 로 렌더하고
// 화면 진입·핵심 상호작용·콘솔 오류를 확인한다.
//   node web/tests/smoke.browser.test.mjs
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const screenshotDir = fileURLToPath(
  new URL("./visual/current/", import.meta.url),
);

const MEMBER = {
  id: "member",
  email: "member@example.invalid",
  name: "김하늘",
  phone: "010-0000-0000",
  affiliation: "청년지부 · 서울 · 동부",
  role: "user",
  deactivated_at: null,
};

const ADMIN = {
  id: "admin",
  email: "admin@example.invalid",
  name: "김운영",
  phone: "010-0000-0000",
  affiliation: "청년지부 · 서울 · 동부",
  role: "admin",
  deactivated_at: null,
};

const ITEMS = [
  {
    id: 101,
    name: "4인용 텐트",
    lifecycle: "active",
    total_qty: 5,
    qty_repair: 1,
    rentable_qty: 4,
    kind: "rental",
    location: "7층 비품실",
    description: "바닥재와 팩이 함께 들어 있습니다.",
    photos: [],
    availability_badge: "available",
    active_now: 1,
    categories: [{ id: 1, name: "캠핑" }],
  },
  {
    id: 102,
    name: "주차콘",
    lifecycle: "active",
    total_qty: 10,
    qty_repair: 0,
    rentable_qty: 10,
    kind: "rental",
    location: "2층 OA실",
    photos: [],
    availability_badge: "available",
    active_now: 0,
    categories: [{ id: 2, name: "행사" }],
  },
  {
    id: 103,
    name: "선풍기",
    lifecycle: "active",
    total_qty: 2,
    qty_repair: 2,
    rentable_qty: 0,
    kind: "rental",
    location: "2층 OA실",
    photos: [],
    availability_badge: "repair",
    active_now: 0,
    categories: [{ id: 3, name: "사무" }],
  },
  {
    // 지금은 전부 대여 중이라 예약만 가능한 물품 — "예약 가능" 탭/폼 검증용
    id: 104,
    name: "무선 마이크",
    lifecycle: "active",
    total_qty: 2,
    qty_repair: 0,
    rentable_qty: 2,
    kind: "rental",
    location: "3층 음향실",
    photos: [],
    availability_badge: "reserved",
    active_now: 2,
    categories: [{ id: 4, name: "음향" }],
  },
];

// 0012 — 상세/카드가 읽는 재고 3영역. 픽스처는 기본 0으로 둔다.
for (const item of ITEMS) {
  item.pending_qty ??= 0;
  item.reserved_qty ??= 0;
}

const RESERVATIONS = [
  {
    id: 1,
    item_id: 101,
    item_name: "4인용 텐트",
    item_photo: null,
    qty: 1,
    status: "rented",
    member_memo: "10/30 청년 모임",
    created_at: "2026-10-28T03:00:00.000Z",
    updated_at: "2026-10-28T03:00:00.000Z",
    due_at: "2026-11-05T14:59:59.999Z",
    is_overdue: false,
    decided_at: "2026-10-28T04:00:00.000Z",
    rejected_reason: null,
  },
  {
    id: 2,
    item_id: 102,
    item_name: "주차콘",
    item_photo: null,
    qty: 2,
    status: "returned",
    member_memo: null,
    created_at: "2026-10-20T03:00:00.000Z",
    updated_at: "2026-10-22T03:00:00.000Z",
    due_at: null,
    is_overdue: false,
    decided_at: null,
    rejected_reason: null,
  },
  {
    id: 3,
    item_id: 103,
    item_name: "선풍기",
    item_photo: null,
    qty: 1,
    status: "rented",
    member_memo: "사무실 사용",
    created_at: "2026-10-01T03:00:00.000Z",
    updated_at: "2026-10-01T03:00:00.000Z",
    due_at: "2026-10-10T14:59:59.999Z",
    is_overdue: true,
    decided_at: "2026-10-01T04:00:00.000Z",
    rejected_reason: null,
  },
  {
    id: 4,
    item_id: 101,
    item_name: "4인용 텐트",
    item_photo: null,
    qty: 1,
    status: "pending",
    member_memo: "주말 캠핑",
    created_at: "2026-11-02T03:00:00.000Z",
    updated_at: "2026-11-02T03:00:00.000Z",
    due_at: "2026-11-12T14:59:59.999Z",
    is_overdue: false,
    decided_at: null,
    rejected_reason: null,
  },
  {
    id: 5,
    item_id: 102,
    item_name: "주차콘",
    item_photo: null,
    qty: 1,
    status: "rejected",
    member_memo: "행사용",
    created_at: "2026-10-30T03:00:00.000Z",
    updated_at: "2026-10-31T03:00:00.000Z",
    due_at: null,
    is_overdue: false,
    decided_at: "2026-10-31T03:00:00.000Z",
    rejected_reason: "해당 기간에 이미 대여가 잡혀 있습니다",
  },
  {
    id: 6,
    item_id: 104,
    item_name: "무선 마이크",
    item_photo: null,
    qty: 2,
    status: "reserved",
    member_memo: "행사용",
    created_at: "2026-11-03T03:00:00.000Z",
    updated_at: "2026-11-03T03:00:00.000Z",
    due_at: null,
    is_overdue: false,
    decided_at: null,
    rejected_reason: null,
    queue_ahead_qty: 2,
  },
];

// 반납 사진 계약 — 서버는 사진이 없어도 항상 배열을 내려준다.
for (const row of RESERVATIONS) {
  row.return_photos = [];
  row.group_id ??= null;
  row.queue_ahead_qty ??= 0;
}

const ADMIN_RESERVATIONS = RESERVATIONS.map((row, index) => ({
  ...row,
  total_qty: 5,
  item_rentable_qty: 5,
  item_rented_qty: 1,
  item_pending_qty: row.status === "pending" ? 1 : 0,
  item_reserved_qty: row.status === "reserved" ? row.qty : 0,
  approvable: row.status === "pending" || row.status === "reserved",
  queue_ahead_qty: row.status === "reserved" ? row.queue_ahead_qty ?? 0 : 0,
  member_id: `member-${index}`,
  member_name: "김하늘",
  member_email: "member@example.invalid",
  member_phone: "010-0000-0000",
  member_affiliation: "서울지부",
  member_affiliation_snapshot: "서울지부",
  admin_name: row.status === "returned" ? "김운영" : null,
  decided_by_name:
    row.status === "pending" ? null : "김운영",
  returned_by_member: false,
  item_name_snapshot: row.item_name,
  item_location_snapshot: "7층 비품실",
  returned_at: row.status === "returned" ? row.updated_at : null,
  admin_memo: null,
}));

const INQUIRIES = [
  {
    id: 17,
    title: "등산 배낭 이번 주말에 빌릴 수 있나요?",
    body: "토요일 오전에 필요합니다. 가능할까요?",
    status: "answered",
    item_id: 101,
    item_name: "4인용 텐트",
    created_at: "2026-11-24T01:00:00.000Z",
    answered_at: "2026-11-24T03:00:00.000Z",
    answer: "이번 주말에는 대여 가능합니다.",
    member_id: "member",
    member_name: "김하늘",
    member_email: "member@example.invalid",
    member_phone: "010-0000-0000",
    answered_by_name: "김운영",
  },
  {
    id: 18,
    title: "대여 기간을 연장할 수 있나요?",
    body: "조금 더 빌리고 싶습니다.",
    status: "open",
    item_id: null,
    item_name: null,
    created_at: "2026-11-23T01:00:00.000Z",
    answered_at: null,
    answer: null,
    member_id: "member",
    member_name: "김하늘",
    member_email: "member@example.invalid",
    member_phone: "010-0000-0000",
    answered_by_name: null,
  },
];

let members = [
  {
    ...ADMIN,
    created_at: "2026-01-01",
    active_rental_count: 0,
  },
  {
    ...MEMBER,
    created_at: "2026-02-01",
    active_rental_count: 0,
  },
  {
    id: "busy",
    name: "대여 중 회원",
    email: "busy@example.invalid",
    phone: null,
    role: "user",
    deactivated_at: "2026-01-01",
    created_at: "2026-01-01",
    active_rental_count: 1,
  },
  {
    id: "ready",
    name: "정리 회원",
    email: "ready@example.invalid",
    phone: null,
    role: "user",
    deactivated_at: "2026-01-01",
    created_at: "2026-01-01",
    active_rental_count: 0,
  },
  // 긴 이름·이메일·소속 — 모바일에서 카드가 화면 밖으로 밀려나는지 검사한다.
  {
    id: "long",
    name: "아주아주아주긴이름의회원",
    email: "very.long.email.address.for.testing.overflow@example.invalid",
    phone: "010-1234-5678",
    affiliation: "아주 긴 소속 이름을 가진 부서입니다 정말로",
    role: "user",
    deactivated_at: null,
    created_at: "2026-01-01",
    active_rental_count: 0,
  },
];

async function mockApi(page, user, options = {}) {
  // meSequence — /api/me 응답을 호출 순서대로 바꾼다. "hold" 는 응답을 붙잡아 둔다.
  // 라우터가 캐시된 세션으로 먼저 그리고, 최신 권한은 백그라운드에서 확인하는지 검증한다.
  let meCalls = 0;
  await page.route("**/api/me", (route) => {
    const sequence = options.meSequence;
    if (sequence) {
      const next = sequence[Math.min(meCalls++, sequence.length - 1)];
      if (next === "hold") return;
      return route.fulfill({ json: { user: next } });
    }
    return route.fulfill({ json: { user } });
  });
  await page.route("**/api/dev/login", (route) =>
    route.fulfill({
      json: options.devLogin
        ? { enabled: true, configured: true }
        : { enabled: false },
    }),
  );
  await page.route("**/api/items**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/items") {
      const q = url.searchParams.get("q");
      const state = url.searchParams.get("state");
      const newCap = (item) =>
        Math.max(
          0,
          (item.rentable_qty ?? 0) -
            (item.active_now ?? 0) -
            (item.pending_qty ?? 0) -
            (item.reserved_qty ?? 0),
        );
      const queueCap = (item) =>
        Math.max(0, (item.rentable_qty ?? 0) - (item.reserved_qty ?? 0));
      let items = ITEMS;
      if (state === "available") {
        items = items.filter(
          (item) => item.kind !== "consumable" && newCap(item) > 0,
        );
      } else if (state === "reserved") {
        items = items.filter(
          (item) =>
            item.kind !== "consumable" &&
            newCap(item) === 0 &&
            queueCap(item) > 0,
        );
      } else if (state === "rented") {
        items = items.filter((item) => (item.active_now ?? 0) > 0);
      } else if (state === "repair") {
        items = items.filter((item) => (item.qty_repair ?? 0) > 0);
      }
      if (q) items = items.filter((item) => item.name.includes(q));
      return route.fulfill({
        json: {
          items,
          total: ITEMS.length,
          matched: items.length,
          summary: { types: 4, available: 2, rented: 2, repair: 1 },
          hasMore: false,
        },
      });
    }
    const id = Number(url.pathname.split("/").pop());
    const item = ITEMS.find((entry) => entry.id === id) ?? ITEMS[0];
    return route.fulfill({ json: { item } });
  });
  await page.route("**/api/categories", (route) =>
    route.fulfill({
      json: { categories: [{ id: 1, name: "캠핑", item_count: 1 }] },
    }),
  );
  await page.route("**/api/reservations/batch", (route) => {
    const body = route.request().postDataJSON();
    const results = (body?.items ?? []).map((line, index) => ({
      item_id: line.item_id,
      ok: true,
      group_id: `test-group-${index}`,
      segments: [
        {
          id: 100 + index,
          status: line.item_id === 104 ? "reserved" : "pending",
          qty: line.qty,
        },
      ],
    }));
    return route.fulfill({ status: 201, json: { results } });
  });
  await page.route("**/api/reservations", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      // 예약 전용 물품(104)은 전량 reserved 로 응답한다.
      if (body?.item_id === 104) {
        return route.fulfill({
          json: {
            group_id: "test-group",
            segments: [
              { id: 2, status: "reserved", qty: body?.qty ?? 1 },
            ],
          },
        });
      }
      return route.fulfill({
        json: {
          group_id: "test-group",
          segments: [{ id: 1, status: "pending", qty: body?.qty ?? 1 }],
        },
      });
    }
    return route.fallback();
  });
  await page.route("**/api/reservations/mine**", (route) => {
    const url = new URL(route.request().url());
    const scope = url.searchParams.get("scope") ?? "all";
    const limit = Number(url.searchParams.get("limit") ?? "30");
    const offset = Number(url.searchParams.get("offset") ?? "0");
    const activeStatuses = new Set(["pending", "reserved", "rented"]);
    let rows = RESERVATIONS;
    if (scope === "active") {
      rows = RESERVATIONS.filter((row) => activeStatuses.has(row.status));
    } else if (scope === "history") {
      rows = RESERVATIONS.filter((row) => !activeStatuses.has(row.status));
    }
    const pageRows =
      scope === "active" ? rows : rows.slice(offset, offset + limit);
    return route.fulfill({
      json: {
        reservations: pageRows,
        hasMore: scope !== "active" && offset + limit < rows.length,
      },
    });
  });
  await page.route("**/api/inquiries**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/inquiries/mine") {
      return route.fulfill({
        json: {
          inquiries: INQUIRIES.map(
            ({
              body: _body,
              answer: _answer,
              member_id: _memberId,
              member_name: _memberName,
              member_email: _memberEmail,
              member_phone: _memberPhone,
              answered_by_name: _answeredByName,
              ...summary
            }) => summary,
          ),
          hasMore: false,
        },
      });
    }
    if (url.pathname === "/api/inquiries" && route.request().method() === "POST") {
      return route.fulfill({ status: 201, json: { id: 17 } });
    }
    const id = Number(url.pathname.split("/").pop());
    const inquiry = INQUIRIES.find((entry) => entry.id === id) ?? INQUIRIES[0];
    return route.fulfill({ json: { inquiry } });
  });
  if (user?.role === "admin") {
    await page.route("**/api/admin/inquiries**", (route) => {
      if (route.request().method() === "PUT") {
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({
        json: {
          inquiries: INQUIRIES,
          hasMore: false,
          counts: {
            all: INQUIRIES.length,
            open: INQUIRIES.filter((row) => row.status === "open").length,
            answered: INQUIRIES.filter((row) => row.status === "answered")
              .length,
          },
        },
      });
    });
    await page.route("**/api/admin/members**", async (route) => {
      if (route.request().method() === "DELETE") {
        const id = route.request().url().split("/").pop();
        members = members.filter((member) => member.id !== id);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({
        json: { members, hasMore: false, activeAdminCount: 1 },
      });
    });
    await page.route("**/api/admin/allowed-emails**", (route) =>
      route.fulfill({ json: { allowedEmails: [] } }),
    );
    await page.route("**/api/admin/reservations**", (route) =>
      route.fulfill({ json: { reservations: ADMIN_RESERVATIONS, truncated: false } }),
    );
    await page.route("**/api/admin/items**", (route) => {
      const url = new URL(route.request().url());
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length === 4) {
        return route.fulfill({
          json: {
            item: {
              ...ITEMS[0],
              categories: [{ id: 1, name: "캠핑" }],
            },
          },
        });
      }
      return route.fulfill({
        json: { items: ITEMS, total: ITEMS.length, hasMore: false },
      });
    });
  }
}

const SCREENS = [
  { name: "home", path: "/", user: MEMBER, ready: ".item-card" },
  { name: "detail", path: "/items/101", user: MEMBER, ready: ".item-rental-form" },
  { name: "login", path: "/login", user: null, ready: ".page-login" },
  { name: "signup-profile", path: "/signup/profile", user: MEMBER, ready: ".profile-form" },
  { name: "mypage", path: "/mypage", user: MEMBER, ready: ".page-mypage .card" },
  { name: "my-rentals", path: "/my/rentals", user: MEMBER, ready: ".reservation-row" },
  { name: "cart", path: "/cart", user: MEMBER, ready: ".page-cart" },
  {
    name: "cart-filled",
    path: "/cart",
    user: MEMBER,
    ready: ".cart-line",
    storage: {
      "item-rental:cart:v1:member": JSON.stringify([
        { itemId: 101, qty: 2 },
        { itemId: 102, qty: 1 },
      ]),
    },
  },
  { name: "inquiries", path: "/inquiries", user: MEMBER, ready: ".inquiry-row" },
  { name: "inquiry-new", path: "/inquiries/new", user: MEMBER, ready: "form" },
  { name: "inquiry-detail", path: "/inquiries/17", user: MEMBER, ready: ".inquiry-detail" },
  { name: "admin-inquiries", path: "/admin/inquiries", user: ADMIN, ready: ".admin-inquiry" },
  { name: "admin-reservations", path: "/admin/reservations", user: ADMIN, ready: ".reservation-row" },
  { name: "admin-members", path: "/admin/members", user: ADMIN, ready: ".member" },
  { name: "item-form", path: "/items/new", user: ADMIN, ready: ".admin-page form" },
  { name: "design", path: "/design", user: MEMBER, ready: "#foundation" },
  { name: "policy", path: "/policy/privacy", user: MEMBER, ready: "article" },
  { name: "not-found", path: "/nope", user: MEMBER, ready: ".page-not-found" },
];

await mkdir(screenshotDir, { recursive: true });

const server = await createServer({
  configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});

let browser;
try {
  await server.listen();
  // 네이티브 date input 표시는 브라우저 UI 언어를 따른다 — 기준선도 한국어로.
  browser = await chromium.launch({ args: ["--lang=ko-KR"] });
  const base = server.resolvedUrls.local[0];

  // 1) 로그인하지 않으면 보호 화면은 /login 으로 먼저 이동한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await mockApi(page, null);
    await page.goto(new URL("/", base).href);
    await page.waitForURL(base + "login");
    assert.deepEqual(errors, []);
    await context.close();
    console.log("PASS anonymous home redirects to login");
  }

  // 1-1) 필수 프로필(연락처·지회·모둠)이 없으면 로그인 후 프로필 등록으로 이동한다.
  for (const [label, user, path, expectedNext] of [
    ["member without phone", { ...MEMBER, phone: null }, "/", "/"],
    ["admin without phone", { ...ADMIN, phone: null }, "/admin/members", "/admin/members"],
    // 기존 자유 입력 소속은 유효한 지회·모둠 조합이 아니다 — 다시 선택하게 한다
    ["member with legacy affiliation", { ...MEMBER, affiliation: "서울지부" }, "/mypage", null],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await mockApi(page, user);
    await page.goto(new URL(path.replace(/^\//, ""), base).href);
    await page.waitForURL((url) => url.pathname === "/signup/profile");
    assert.equal(
      new URL(page.url()).searchParams.get("next"),
      expectedNext,
      `${label} next`,
    );
    await page.locator(".profile-form").waitFor();
    assert.deepEqual(errors, [], `${label} console errors`);
    await context.close();
    console.log(`PASS ${label} redirects to profile`);
  }

  // 1-2) 보호 화면에서 로그인으로 넘어가면 next 를 로그인 callbackUrl 로 넘긴다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, null);
    await page.route("**/api/auth/csrf", (route) =>
      route.fulfill({ json: { csrfToken: "test-csrf" } }),
    );
    await page.route("**/api/auth/signin/google", (route) =>
      route.fulfill({ json: { url: "about:blank" } }),
    );
    await page.goto(new URL("inquiries/new?item=101", base).href);
    await page.waitForURL((url) => url.pathname === "/login");
    assert.equal(
      new URL(page.url()).searchParams.get("next"),
      "/inquiries/new?item=101",
    );
    const requestPromise = page.waitForRequest("**/api/auth/signin/google");
    await page.getByRole("button", { name: "Google로 계속하기" }).click();
    const request = await requestPromise;
    const body = new URLSearchParams(request.postData() ?? "");
    assert.equal(
      body.get("callbackUrl"),
      new URL("inquiries/new?item=101", base).href,
    );
    console.log("PASS login keeps next path");
    await context.close();
  }

  // 1-3) 공개 화면의 로그인 버튼도 현재 화면을 next 로 넘긴다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, null);
    await page.goto(new URL("policy/privacy", base).href);
    await page.locator("header").waitFor();
    assert.equal(
      await page.locator('header a[href^="/login"]').getAttribute("href"),
      "/login?next=%2Fpolicy%2Fprivacy",
    );
    console.log("PASS header login keeps next path");
    await context.close();
  }

  // 1-4) 캐시된 세션이 있으면 보호 화면은 /api/me 응답을 기다리지 않고 먼저 그린다.
  //      (최신 권한 확인은 백그라운드 — 응답을 붙잡아 두어도 화면이 열려야 한다)
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER, { meSequence: [MEMBER, "hold"] });
    await page.goto(base);
    const rentalsLink = page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "대여 내역" });
    await rentalsLink.waitFor();
    await rentalsLink.click();
    await page.waitForURL((url) => url.pathname === "/my/rentals");
    await page
      .getByRole("heading", { level: 1, name: "대여 내역" })
      .waitFor({ timeout: 1500 });
    console.log("PASS cached session renders before background refresh");
    await context.close();
  }

  // 1-5) 캐시된 회원이 관리자로 승격되면 새로고침 없이 관리자 화면에 들어간다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER, { meSequence: [MEMBER, ADMIN] });
    await page.goto(base);
    await page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "물품 현황" })
      .waitFor();
    await page.evaluate(() => {
      history.pushState({}, "", "/admin/members");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForURL((url) => url.pathname === "/admin/members");
    await page
      .getByRole("heading", { level: 1, name: "회원 관리" })
      .waitFor({ timeout: 3000 });
    console.log("PASS promoted member enters admin route without reload");
    await context.close();
  }

  // 1-6) 캐시된 관리자가 강등되면 백그라운드 확인 뒤 관리자 화면에서 이탈한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN, { meSequence: [ADMIN, MEMBER] });
    await page.goto(base);
    const adminNav = page.getByRole("navigation", { name: "주 메뉴" });
    await adminNav.getByRole("link", { name: "대여 관리" }).waitFor();
    await page.evaluate(() => {
      history.pushState({}, "", "/admin/reservations");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForURL((url) => url.pathname === "/", { timeout: 3000 });
    assert.equal(
      await adminNav.getByRole("link", { name: "대여 관리" }).count(),
      0,
      "강등 뒤 관리자 메뉴가 남아 있으면 안 된다",
    );
    console.log("PASS demoted admin leaves admin route");
    await context.close();
  }

  // 1-7) 같은 경로에서 query 만 바뀌면 화면 상태도 URL 을 따라 초기화된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("/?q=텐트&state=available", base).href);
    const search = page.getByLabel("물품 검색");
    await search.waitFor();
    assert.equal(await search.inputValue(), "텐트");
    await page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "물품 현황" })
      .click();
    await page.waitForURL((url) => url.pathname === "/" && url.search === "");
    assert.equal(await search.inputValue(), "", "검색어가 URL 변경 뒤 남으면 안 된다");
    assert.equal(
      await page
        .getByRole("group", { name: "물품 상태 필터" })
        .getByRole("button", { name: "전체" })
        .getAttribute("aria-pressed"),
      "true",
    );
    console.log("PASS same-route query change resets home state");
    await context.close();
  }

  // 1-7b) 검색 결과 개수·검색 중 상태·토큰 초과 안내가 화면 구조로 전달된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("/?q=텐트", base).href);
    const status = page.locator('[aria-label="검색 결과"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="검색 결과"]')
          ?.textContent?.includes("검색 결과 1개"),
      null,
      { timeout: 3000 },
    );
    assert.equal(
      await status.getAttribute("aria-live"),
      "polite",
      "검색 결과는 polite 라이브 리전으로 알려야 한다",
    );

    const search = page.getByLabel("물품 검색");
    await search.fill("가 나 다 라 마 바");
    await page.getByText("검색어는 최대 5개 단어까지").waitFor();
    // 결과가 없으면 Empty(role=status)가 안내하므로 라이브 리전은 비어 있어야 한다
    await page
      .getByText("'가 나 다 라 마 바'로 찾은 물품이 없습니다")
      .waitFor();
    assert.equal(
      (await status.textContent())?.trim(),
      "",
      "빈 결과는 Empty 가 안내하므로 라이브 리전에 중복으로 남기지 않는다",
    );
    console.log("PASS search result status is announced");
    await context.close();
  }

  // 1-8) 관리자 목록도 같은 경로의 query 변경을 따라간다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/reservations?status=overdue", base).href);
    await page.getByRole("heading", { level: 1, name: "대여 관리" }).waitFor();
    const filter = page.getByRole("group", { name: "상태 필터" });
    assert.equal(
      await filter.getByRole("button", { name: "기한 지남" }).getAttribute("aria-pressed"),
      "true",
    );
    await page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "대여 관리" })
      .click();
    await page.waitForURL(
      (url) => url.pathname === "/admin/reservations" && url.search === "",
    );
    assert.equal(
      await filter.getByRole("button", { name: "전체" }).getAttribute("aria-pressed"),
      "true",
      "필터가 URL 변경 뒤 남으면 안 된다",
    );
    console.log("PASS same-route query change resets admin filter");
    await context.close();
  }

  // 1-9) 장바구니에서 404(삭제)와 5xx(일시 오류)를 구분하고, 실패한 줄만 다시 시도한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let serverError = true;
    await mockApi(page, MEMBER);
    await page.route("**/api/items/101", (route) =>
      route.fulfill({ status: 404, json: { error: "not_found" } }),
    );
    await page.route("**/api/items/102", (route) =>
      serverError
        ? route.fulfill({ status: 500, json: { error: "internal" } })
        : route.fulfill({ json: { item: ITEMS[1] } }),
    );
    await page.addInitScript(() => {
      localStorage.setItem(
        "item-rental:cart:v1:member",
        JSON.stringify([
          { itemId: 101, qty: 1 },
          { itemId: 102, qty: 1 },
        ]),
      );
    });
    await page.goto(new URL("cart", base).href);
    await page.getByRole("heading", { level: 1, name: "장바구니" }).waitFor();
    await page.getByText("삭제되었거나 볼 수 없는 물품").waitFor();
    assert.equal(
      await page.getByText("삭제되었거나 볼 수 없는 물품").count(),
      1,
      "5xx 를 삭제된 물품으로 표시하면 안 된다",
    );
    await page.getByText("물품 정보를 불러오지 못했습니다").waitFor();

    serverError = false;
    await page.getByRole("button", { name: "다시 시도" }).click();
    await page.getByText("주차콘", { exact: true }).waitFor();
    console.log("PASS cart distinguishes 404 from 5xx and retries");
    await context.close();
  }

  // 1-10) 관리자 역할 변경은 확인을 거치고, 취소하면 select 가 원래 값으로 돌아간다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let rolePuts = 0;
    await mockApi(page, ADMIN);
    await page.route("**/api/admin/members/*/role", (route) => {
      rolePuts += 1;
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("admin/members", base).href);
    await page.getByRole("heading", { level: 1, name: "회원 관리" }).waitFor();
    const card = page.locator("article.member").filter({ hasText: "김하늘" });
    const select = card.locator("select");
    await select.selectOption("admin");
    const dialog = page.getByRole("dialog");
    await dialog.getByText("관리자로 지정하시겠습니까?").waitFor();
    await dialog.getByRole("button", { name: "취소" }).click();
    assert.equal(await select.inputValue(), "user", "취소하면 원래 역할로 돌아가야 한다");
    assert.equal(rolePuts, 0, "취소하면 서버를 호출하지 않는다");

    await select.selectOption("admin");
    const put = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && request.url().includes("/role"),
    );
    await page.getByRole("dialog").getByRole("button", { name: "지정" }).click();
    await put;
    assert.equal(rolePuts, 1, "확인하면 역할 변경을 호출한다");
    console.log("PASS role change requires confirmation");
    await context.close();
  }

  // 1-11) 서버 5xx 가 기계용 코드(API 500 — internal)로 화면에 새지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.route("**/api/items**", (route) =>
      route.fulfill({ status: 500, json: { error: "internal" } }),
    );
    await page.goto(base);
    await page.getByText(/서버에 문제가 생겼습니다/).waitFor();
    const text = await page.locator("main").innerText();
    assert.ok(!text.includes("API 500"), "기계용 상태 코드가 보이면 안 된다");
    assert.ok(!text.includes("internal"), "내부 오류 코드가 보이면 안 된다");
    console.log("PASS server error copy has no machine codes");
    await context.close();
  }

  // 1-12) 관리자 목록은 서버 검색·상태 필터·페이지네이션을 쓰고, 늦은 응답을 버린다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const adminRequests = [];
    await mockApi(page, ADMIN);
    await page.route("**/api/admin/items**", async (route) => {
      const url = new URL(route.request().url());
      const params = url.searchParams;
      adminRequests.push(params);
      const q = params.get("q") ?? "";
      const offset = Number(params.get("offset") ?? 0);
      // 검색 중에는 한 페이지만, 전체 목록은 3페이지까지 — 자동 페이지 이동을 검증한다.
      const hasMore = q ? false : offset + 1 < 3;
      if (q === "느림") await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({
        json: {
          items: [
            {
              ...ITEMS[0],
              id: offset + 1,
              name: q ? `검색:${q}` : `전체:${offset}`,
            },
          ],
          total: q ? 1 : 3,
          matched: q ? 1 : 3,
          summary: { types: 3, available: 3, rented: 0, repair: 0 },
          hasMore,
        },
      });
    });
    const waitForParams = async (predicate, timeout = 3000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        if (adminRequests.some(predicate)) return true;
        await page.waitForTimeout(50);
      }
      return false;
    };

    await page.goto(base);
    await page.getByText("전체:0", { exact: true }).waitFor();
    assert.ok(
      await waitForParams((params) => params.get("offset") === "1"),
      "다음 페이지를 offset=1 로 요청해야 한다",
    );

    await page.getByLabel("물품 검색").fill("텐트");
    assert.ok(
      await waitForParams(
        (params) => params.get("q") === "텐트" && params.get("offset") === "0",
      ),
      "검색어 변경은 offset=0 으로 다시 요청해야 한다",
    );

    await page
      .getByRole("group", { name: "물품 상태 필터" })
      .getByRole("button", { name: "수리 중" })
      .click();
    assert.ok(
      await waitForParams(
        (params) =>
          params.get("q") === "텐트" &&
          params.get("state") === "repair" &&
          params.get("offset") === "0",
      ),
      "상태 필터도 서버로 보내고 offset 을 초기화해야 한다",
    );

    // 늦은 응답(느림)이 최신 응답(빠름)을 덮어쓰지 않아야 한다.
    await page.getByLabel("물품 검색").fill("느림");
    await page.waitForTimeout(100);
    await page.getByLabel("물품 검색").fill("빠름");
    await page.getByText("검색:빠름", { exact: true }).waitFor();
    await page.waitForTimeout(800);
    assert.equal(
      await page.getByText("검색:느림", { exact: true }).count(),
      0,
      "늦은 응답이 최신 목록을 덮어쓰면 안 된다",
    );
    console.log("PASS admin list searches on the server and ignores stale responses");
    await context.close();
  }

  // 1-13) 필수 입력 오류는 aria-invalid·aria-describedby 로 연결된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, { ...MEMBER, phone: null, affiliation: null });
    await page.goto(new URL("signup/profile", base).href);
    await page.locator(".profile-form").waitFor();
    // 네이티브 required 는 통과하지만 앱 검증에서 걸리는 값 — 이름 공백, 짧은 전화번호.
    await page.getByLabel("이름 *").fill("   ");
    await page.getByLabel("휴대폰 번호 *").fill("123");
    await page.getByLabel("지부 *").selectOption("청년지부");
    await page.getByLabel("지회 *").selectOption("서울");
    await page.getByLabel("모둠 *").selectOption("동부");
    await page.getByRole("button", { name: /저장/ }).click();
    await page.getByText("이름을 입력해 주세요").waitFor();
    const name = page.getByLabel("이름 *");
    assert.equal(await name.getAttribute("aria-invalid"), "true");
    const describedBy = await name.getAttribute("aria-describedby");
    assert.ok(describedBy, "오류 설명과 연결되어야 한다");
    assert.ok(
      (await page.locator(`#${describedBy}`).innerText()).length > 0,
      "오류 설명 요소가 비어 있으면 안 된다",
    );
    console.log("PASS form errors are linked with aria attributes");
    await context.close();
  }

  // 1-13-1) 메모 필수 오류는 네이티브 말풍선 대신 인라인 문구·aria·포커스로 안내한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/101", base).href);
    await page.getByRole("button", { name: "대여하기", exact: true }).click();
    const memo = page.getByLabel("메모 *");
    await page.getByText("메모를 입력해 주세요.", { exact: true }).waitFor();
    assert.equal(await memo.getAttribute("aria-invalid"), "true");
    const describedBy = await memo.getAttribute("aria-describedby");
    assert.ok(describedBy, "오류 설명과 연결되어야 한다");
    assert.equal(await page.locator(`#${describedBy}`).innerText(), "메모를 입력해 주세요.");
    assert.equal(await page.evaluate(() => document.activeElement?.id), await memo.getAttribute("id"));
    assert.equal(await page.locator("form").first().evaluate((form) => form.noValidate), true);
    // 공백만 입력해도 같은 오류가 유지된다.
    await memo.fill("   ");
    await page.getByRole("button", { name: "대여하기", exact: true }).click();
    await page.getByText("메모를 입력해 주세요.", { exact: true }).waitFor();

    await page.evaluate(() =>
      localStorage.setItem("item-rental:cart:v1:member", JSON.stringify([{ itemId: 101, qty: 1 }])),
    );
    await page.goto(new URL("cart", base).href);
    await page.locator(".cart-line").first().waitFor();
    await page.getByRole("button", { name: "대여 신청", exact: true }).click();
    const cartMemo = page.getByLabel("메모 *");
    await page.getByText("메모를 입력해 주세요.", { exact: true }).waitFor();
    assert.equal(await cartMemo.getAttribute("aria-invalid"), "true");
    assert.equal(await page.evaluate(() => document.activeElement?.id), await cartMemo.getAttribute("id"));
    console.log("PASS memo required errors are inline and focused");
    await context.close();
  }

  // 1-13-2) 키보드가 올라온 근사 높이(390×500)에서도 메모 입력과 오류가 고정 바에 가리지 않는다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 500 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/101", base).href);
    const bar = page.locator(".mobile-rental-bar");
    await bar.waitFor();
    await bar.getByRole("button", { name: "대여하기", exact: true }).tap();
    const error = page.getByText("메모를 입력해 주세요.", { exact: true });
    await error.waitFor();
    const memoBox = await page.getByLabel("메모 *").boundingBox();
    const errorBox = await error.boundingBox();
    const barBox = await bar.boundingBox();
    assert.ok(barBox, "고정 바가 있어야 한다");
    assert.ok(
      memoBox && memoBox.y >= 0 && memoBox.y + memoBox.height <= barBox.y,
      `메모 입력이 고정 바에 가림: ${JSON.stringify({ memoBox, barBox })}`,
    );
    assert.ok(
      errorBox && errorBox.y >= 0 && errorBox.y + errorBox.height <= barBox.y,
      `메모 오류가 고정 바에 가림: ${JSON.stringify({ errorBox, barBox })}`,
    );
    console.log("PASS memo error stays above the mobile bar at keyboard height");
    await context.close();
  }

  // 1-14) 계정 메뉴는 ArrowDown 으로 열고 첫 항목으로 포커스를 옮긴다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    const trigger = page.getByRole("button", { name: /계정 메뉴/ });
    await trigger.waitFor();
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await page
      .getByRole("link", { name: "내 정보", exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      "내 정보",
      "ArrowDown 은 첫 항목으로 포커스를 옮겨야 한다",
    );
    console.log("PASS account menu supports ArrowDown focus");
    await context.close();
  }

  // 1-15) 관리자는 대여 중 건을 취소할 수 있고, 사진 보존 안내를 확인한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.route("**/api/admin/reservations/*/cancel", (route) =>
      route.fulfill({ json: { ok: true } }),
    );
    await page.goto(new URL("admin/reservations", base).href);
    await page.getByRole("heading", { level: 1, name: "대여 관리" }).waitFor();
    const rented = page
      .locator(".reservation-row")
      .filter({ hasText: "10/30 청년 모임" });
    await rented.getByRole("button", { name: "취소", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/반납 사진은 이력의 증빙으로 그대로 보존됩니다/).waitFor();
    const cancelRequest = page.waitForRequest((request) =>
      new URL(request.url()).pathname.endsWith("/cancel"),
    );
    await dialog.getByRole("button", { name: "대여 취소" }).click();
    const request = await cancelRequest;
    assert.ok(
      new URL(request.url()).pathname.endsWith("/cancel"),
      "관리자 취소 라우트를 호출해야 한다",
    );
    console.log("PASS admin cancels a rented reservation");
    await context.close();
  }

  // 1-16) 오래된 대여 중 건은 이력이 30건을 넘어도 활성 목록에 남는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const baseReturned = RESERVATIONS[1];
    const rows = [
      {
        ...RESERVATIONS[0],
        id: 1000,
        item_name: "오래된 대여",
        status: "rented",
        created_at: "2020-01-01T00:00:00.000Z",
      },
      ...Array.from({ length: 31 }, (_, index) => ({
        ...baseReturned,
        id: 2000 + index,
        item_name: `반납 ${index + 1}`,
        status: "returned",
        created_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
      })),
    ];
    await mockApi(page, MEMBER);
    await page.route("**/api/reservations/mine**", (route) => {
      const url = new URL(route.request().url());
      const scope = url.searchParams.get("scope") ?? "all";
      const limit = Number(url.searchParams.get("limit") ?? "30");
      const offset = Number(url.searchParams.get("offset") ?? "0");
      let pageRows = rows;
      if (scope === "active") pageRows = rows.filter((row) => row.status === "rented");
      else if (scope === "history") pageRows = rows.filter((row) => row.status !== "rented");
      else pageRows = rows;
      const sliced = scope === "active" ? pageRows : pageRows.slice(offset, offset + limit);
      return route.fulfill({
        json: {
          reservations: sliced,
          hasMore: scope !== "active" && offset + limit < pageRows.length,
        },
      });
    });
    await page.goto(new URL("my/rentals", base).href);
    await page.getByText(/오래된 대여/).waitFor();
    await page.locator("summary", { hasText: "이전 대여 내역" }).click();
    await page.getByText(/반납 30 ·/).waitFor();
    await page.getByRole("button", { name: "더 보기" }).click();
    await page.getByText(/반납 31 ·/).waitFor();
    console.log("PASS old active rental survives history pagination");
    await context.close();
  }

  // 2) 모든 화면이 렌더되고 콘솔 오류가 없다.
  for (const screen of SCREENS) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
      // 기준선 스크린샷은 실제 사용자와 같은 한국어 로케일로 찍는다.
      // 네이티브 date input 같은 브라우저 UI가 로케일을 따르기 때문이다.
      locale: "ko-KR",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await mockApi(page, screen.user);
    if (screen.storage) {
      const entries = screen.storage;
      await page.addInitScript((seed) => {
        for (const [key, value] of Object.entries(seed)) {
          localStorage.setItem(key, value);
        }
      }, entries);
    }
    // 1024px는 2열 셸이 갈라지는 경계다. 390/768/1024/1280을 모두 남긴다.
    for (const [width, height] of [
      [390, 844],
      [768, 1024],
      [1024, 900],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(new URL(screen.path.replace(/^\//, ""), base).href, {
        waitUntil: "networkidle",
      });
      await page.locator(screen.ready).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      await page.screenshot({
        path: path.join(screenshotDir, `${screen.name}-${width}.png`),
        fullPage: true,
      });
    }
    assert.deepEqual(errors, [], `${screen.name} console errors`);
    console.log(`PASS ${screen.name}`);
    await context.close();
  }

  // 3) 상세에서 대여하면 성공 상태가 보인다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/101", base).href);
    await page.getByLabel("메모 *").waitFor();
    assert.equal(await page.getByText("0/500", { exact: true }).count(), 1);
    assert.equal(
      await page.getByLabel("메모 *").getAttribute("maxlength"),
      "500",
    );
    await page.getByLabel("메모 *").fill("청년 모임용");
    await page.getByRole("button", { name: "대여하기", exact: true }).click();
    await page.getByText("대여를 신청했습니다", { exact: true }).waitFor();
    console.log("PASS rental success state");
    await context.close();
  }

  // 3-1) 재고가 모두 나간 물품은 예약으로 접수되고, 성공 화면이 분해 결과를 보여준다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/104", base).href);
    await page.getByText(/지금 대여 신청\s*0개/).waitFor();
    await page.getByRole("button", { name: "수량 증가" }).click();
    await page
      .getByText(/예약 대기\s*2개/)
      .filter({ visible: true })
      .waitFor();
    await page.getByLabel("메모 *").fill("행사용");
    await page.getByRole("button", { name: "예약하기", exact: true }).click();
    await page.getByText("예약을 접수했습니다", { exact: true }).waitFor();
    console.log("PASS reservation success state");
    await context.close();
  }

  // 3-2) "예약 가능" 탭은 지금은 없지만 대기열 자리가 있는 물품만 보여준다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "예약 가능", exact: true }).click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".item-card").count(), 1);
    await page.getByText("무선 마이크", { exact: true }).waitFor();
    console.log("PASS reserved tab");
    await context.close();
  }

  // 3-3) 목록에서 담기 → 하단 바 → 장바구니 묶음 신청.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByRole("button", { name: "주차콘 장바구니에 담기" }).click();
    await page.getByText(/장바구니 2종/).waitFor();
    await page.getByText(/최대 20종/).waitFor();
    await page.getByRole("link", { name: "신청하기" }).click();
    await page.waitForURL(/\/cart$/);
    await page.locator(".cart-line").first().waitFor();
    await page.getByText("모든 물품에 공통으로 남습니다", { exact: true }).waitFor();
    await page.getByLabel("메모 *").fill("청년 모임용");
    await page.getByRole("button", { name: "대여 신청", exact: true }).click();
    await page.getByText("2종을 신청했습니다", { exact: true }).waitFor();
    console.log("PASS cart batch request");
    await context.close();
  }

  // 3-3-1) 하단 바에서 부분 실패하면 결과 알림이 뷰포트 안에 보이고,
  //        실패 줄의 '다시 시도'는 그 줄 1건만 보낸다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    let batchCalls = 0;
    const bodies = [];
    await page.route("**/api/reservations/batch", async (route) => {
      const body = route.request().postDataJSON();
      bodies.push(body);
      batchCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 200));
      const results = (body.items ?? []).map((line) =>
        batchCalls === 1 && line.item_id === 102
          ? { item_id: line.item_id, ok: false, error: "no_availability" }
          : {
              item_id: line.item_id,
              ok: true,
              group_id: `g-${line.item_id}`,
              segments: [{ id: line.item_id, status: "pending", qty: line.qty }],
            },
      );
      await route.fulfill({ status: 201, json: { results } });
    });
    await page.goto(new URL("cart", base).href);
    await page.evaluate(() =>
      localStorage.setItem(
        "item-rental:cart:v1:member",
        JSON.stringify([{ itemId: 101, qty: 1 }, { itemId: 102, qty: 1 }]),
      ),
    );
    await page.reload();
    await page.locator(".cart-line").first().waitFor();
    await page.getByLabel("메모 *").fill("부분 실패 확인");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page
      .locator(".mobile-checkout-bar")
      .getByRole("button", { name: "대여 신청", exact: true })
      .tap();
    await page.getByText(/1종을 접수했습니다. 1종은 접수되지 않았습니다/).waitFor();
    await page.waitForFunction(() => {
      const notice = document.querySelector("#cart-result");
      if (!notice) return false;
      const rect = notice.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    const box = await page.locator("#cart-result").boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 844, `알림이 뷰포트 밖: ${JSON.stringify(box)}`);
    await page.waitForFunction(() => document.activeElement?.id === "cart-result");
    const failedLine = page.locator(".cart-line").filter({ hasText: "주차콘" });
    const retry = failedLine.getByRole("button", { name: "다시 시도" });
    await retry.tap();
    await page.waitForFunction(() => {
      const retryButton = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "다시 시도",
      );
      return retryButton?.disabled === true;
    });
    await page.getByText("2종을 신청했습니다", { exact: true }).waitFor();
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[1].items.map((line) => line.item_id), [102]);
    assert.equal(await page.evaluate(() => document.activeElement?.id !== "cart-result"), true);
    console.log("PASS partial failure notice is visible and retries one line");
    await context.close();
  }

  // 3-3-2) 재시도 중 서버가 메모를 거부하면 인라인 메모 오류로 안내한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    let batchCalls = 0;
    await page.route("**/api/reservations/batch", (route) => {
      batchCalls += 1;
      if (batchCalls > 1) {
        return route.fulfill({ status: 400, json: { error: "memo_required" } });
      }
      const body = route.request().postDataJSON();
      const results = (body.items ?? []).map((line) =>
        line.item_id === 102
          ? { item_id: line.item_id, ok: false, error: "no_availability" }
          : {
              item_id: line.item_id,
              ok: true,
              group_id: `g-${line.item_id}`,
              segments: [{ id: line.item_id, status: "pending", qty: line.qty }],
            },
      );
      return route.fulfill({ status: 201, json: { results } });
    });
    await page.goto(new URL("cart", base).href);
    await page.evaluate(() =>
      localStorage.setItem(
        "item-rental:cart:v1:member",
        JSON.stringify([{ itemId: 101, qty: 1 }, { itemId: 102, qty: 1 }]),
      ),
    );
    await page.reload();
    await page.locator(".cart-line").first().waitFor();
    await page.getByLabel("메모 *").fill("재시도 메모");
    await page.getByRole("button", { name: "대여 신청", exact: true }).click();
    await page.getByText(/1종은 접수되지 않았습니다/).waitFor();
    const failedLine = page.locator(".cart-line").filter({ hasText: "주차콘" });
    await failedLine.getByRole("button", { name: "다시 시도" }).click();
    const memo = page.getByLabel("메모 *");
    await page.getByText("메모를 입력해 주세요.", { exact: true }).waitFor();
    assert.equal(await memo.getAttribute("aria-invalid"), "true");
    assert.equal(await page.evaluate(() => document.activeElement?.id), await memo.getAttribute("id"));
    console.log("PASS retry memo error is inline and focused");
    await context.close();
  }

  // 3-4) 담기 칩을 다시 누르면 장바구니에서 빠진다 — 카드에서 수량을 늘리지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByText(/장바구니 1종/).waitFor();
    await page.getByRole("button", { name: "4인용 텐트 장바구니에서 빼기" }).click();
    await page.getByText(/장바구니 1종/).waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "4인용 텐트 장바구니에 담기" })
        .getAttribute("aria-label"),
      "4인용 텐트 장바구니에 담기",
    );
    console.log("PASS cart toggle");
    await context.close();
  }

  // 3-5) 담기 칩은 모바일에서 44px 이상의 터치 타깃을 가진다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    const chip = page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" });
    const box = await chip.boundingBox();
    assert.ok(box && box.height >= 44, `담기 칩 터치 타깃이 44px 미만: ${box?.height}`);
    await chip.tap();
    await page.getByText(/장바구니 1종/).waitFor();
    assert.equal(new URL(page.url()).pathname, "/", "담기 칩을 눌러도 상세로 이동하지 않는다");
    console.log("PASS cart chip touch target");
    await context.close();
  }

  // 3-5-1) 홈 필터 칩은 모바일에서 40px 이상의 터치 타깃을 가진다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    for (const name of ["전체", "대여 가능", "예약 가능", "대여 중", "수리 중"]) {
      const box = await page.getByRole("button", { name, exact: true }).boundingBox();
      assert.ok(box && box.height >= 40, `${name} 칩 높이 부족: ${box?.height}`);
    }
    console.log("PASS filter chips are at least 40px tall");
    await context.close();
  }

  // 3-6) 모바일 상세는 스크롤 없이 하단 CTA로 신청할 수 있다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/101", base).href);
    const bar = page.locator(".mobile-rental-bar");
    await bar.waitFor();
    const button = bar.getByRole("button", { name: "대여하기", exact: true });
    const box = await button.boundingBox();
    assert.ok(
      box && box.y > 700 && box.y + box.height <= 844,
      `하단 CTA 위치 이상: ${JSON.stringify(box)}`,
    );
    await page.getByLabel("메모 *").fill("청년 모임용");
    await button.tap();
    await page.getByText("대여를 신청했습니다", { exact: true }).waitFor();
    console.log("PASS mobile detail sticky CTA");
    await context.close();
  }

  // 3-6-1) 수량 요약은 모바일에서 고정 바에, 데스크톱에서 폼/사이드에만 보인다.
  {
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobile.newPage();
    await mockApi(mobilePage, MEMBER);
    await mobilePage.goto(new URL("items/101", base).href);
    await mobilePage.locator(".mobile-rental-bar").waitFor();
    assert.equal(await mobilePage.locator(".rental-summary").count(), 1);
    assert.equal(await mobilePage.locator(".rental-summary").isVisible(), false);
    assert.equal(await mobilePage.locator(".mobile-rental-bar").isVisible(), true);
    await mobilePage.evaluate(() =>
      localStorage.setItem("item-rental:cart:v1:member", JSON.stringify([{ itemId: 101, qty: 1 }])),
    );
    await mobilePage.goto(new URL("cart", base).href);
    await mobilePage.locator(".cart-line").first().waitFor();
    assert.equal(await mobilePage.locator(".cart-summary").count(), 1);
    assert.equal(await mobilePage.locator(".cart-summary").isVisible(), false);
    assert.equal(await mobilePage.locator(".mobile-checkout-bar").isVisible(), true);

    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const desktopPage = await desktop.newPage();
    await mockApi(desktopPage, MEMBER);
    await desktopPage.goto(new URL("items/101", base).href);
    await desktopPage.locator(".rental-summary").waitFor();
    assert.equal(await desktopPage.locator(".rental-summary").isVisible(), true);
    assert.equal(await desktopPage.locator(".mobile-rental-bar").isVisible(), false);
    await desktopPage.evaluate(() =>
      localStorage.setItem("item-rental:cart:v1:member", JSON.stringify([{ itemId: 101, qty: 1 }])),
    );
    await desktopPage.goto(new URL("cart", base).href);
    await desktopPage.locator(".cart-line").first().waitFor();
    assert.equal(await desktopPage.locator(".cart-summary").isVisible(), true);
    assert.equal(await desktopPage.locator(".mobile-checkout-bar").isVisible(), false);
    console.log("PASS quantity summary shows in one place per viewport");
    await mobile.close();
    await desktop.close();
  }

  // 3-6-2) 상세·장바구니 초안은 세션에 보존되고, 성공하면 지워지며, 다른 계정과 섞이지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    const detailKey = "item-rental:draft:v1:member:item:101";
    const cartKey = "item-rental:draft:v1:member:cart";

    await page.goto(new URL("items/101", base).href);
    await page.getByLabel("메모 *").fill("상세 초안");
    await page.getByRole("button", { name: "신청 수량 증가" }).click();
    await page.getByRole("button", { name: "30일", exact: true }).click();
    await page.waitForFunction((key) => sessionStorage.getItem(key) !== null, detailKey);
    await page.getByRole("link", { name: "목록으로" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await page.goto(new URL("items/101", base).href);
    await page.getByLabel("메모 *").waitFor();
    assert.equal(await page.getByLabel("메모 *").inputValue(), "상세 초안");
    assert.equal(await page.getByRole("spinbutton", { name: "신청 수량 직접 입력" }).inputValue(), "2");
    assert.equal(await page.getByRole("button", { name: "30일", exact: true }).getAttribute("aria-pressed"), "true");

    // 성공하면 초안이 지워진다.
    await page.getByRole("button", { name: "대여하기", exact: true }).click();
    await page.getByText("대여를 신청했습니다", { exact: true }).waitFor();
    assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), detailKey), null);

    // 다른 계정의 초안만 있으면 현재 계정 화면에 복원하지 않는다.
    await page.evaluate(() =>
      sessionStorage.setItem(
        "item-rental:draft:v1:other:item:101",
        JSON.stringify({ memo: "다른 계정", dueDate: "2020-01-01" }),
      ),
    );
    await page.goto(new URL("items/101", base).href);
    await page.getByLabel("메모 *").waitFor();
    assert.equal(await page.getByLabel("메모 *").inputValue(), "");
    assert.equal(await page.getByRole("spinbutton", { name: "신청 수량 직접 입력" }).inputValue(), "1");

    // 현재 계정 초안은 수량 상한과 날짜 범위를 다시 검증해 복원한다.
    await page.evaluate((key) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ memo: "범위 밖", dueDate: "2020-01-01", qty: 999 }),
      );
    }, detailKey);
    await page.goto(new URL("items/101", base).href);
    await page.getByLabel("메모 *").waitFor();
    assert.equal(await page.getByLabel("메모 *").inputValue(), "범위 밖");
    assert.equal(await page.getByRole("spinbutton", { name: "신청 수량 직접 입력" }).inputValue(), "4");
    assert.notEqual(await page.getByLabel("반납 예정일 *").inputValue(), "2020-01-01");

    // 장바구니 초안도 같은 세션 동안 유지되고, 신청이 끝나면 지워진다.
    await page.evaluate(() =>
      localStorage.setItem("item-rental:cart:v1:member", JSON.stringify([{ itemId: 101, qty: 1 }])),
    );
    await page.goto(new URL("cart", base).href);
    await page.locator(".cart-line").first().waitFor();
    await page.getByLabel("메모 *").fill("장바구니 초안");
    await page.getByRole("button", { name: "30일", exact: true }).click();
    await page.waitForFunction((key) => sessionStorage.getItem(key) !== null, cartKey);
    await page.goto(base);
    await page.goto(new URL("cart", base).href);
    await page.locator(".cart-line").first().waitFor();
    assert.equal(await page.getByLabel("메모 *").inputValue(), "장바구니 초안");
    assert.equal(await page.getByRole("button", { name: "30일", exact: true }).getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "대여 신청", exact: true }).click();
    await page.getByText("1종을 신청했습니다", { exact: true }).waitFor();
    assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), cartKey), null);
    console.log("PASS drafts persist per user, sanitize on read, and clear on success");
    await context.close();
  }

  // 3-7) 데스크톱 상세에서는 하단 CTA 바를 쓰지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("items/101", base).href);
    await page.getByRole("heading", { name: "4인용 텐트", exact: true }).waitFor();
    assert.equal(await page.locator(".mobile-rental-bar").isVisible(), false);
    console.log("PASS desktop has no sticky CTA");
    await context.close();
  }

  // 3-8) 모바일에서는 별도 안내 요약을 두지 않는다.
  {
    for (const [label, path, ready] of [
      ["대여 내역", "my/rentals", ".reservation-row"],
      ["문의 작성", "inquiries/new", "form"],
      ["문의 상세", "inquiries/17", ".inquiry-detail"],
    ]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await mockApi(page, MEMBER);
      await page.goto(new URL(path, base).href);
      await page.locator(ready).first().waitFor();
      assert.equal(
        await page.locator(".mobile-guide").count(),
        0,
        `${label}에는 모바일 안내가 없어야 한다`,
      );
      await context.close();
    }
    console.log("PASS no mobile guide on member screens");
  }

  // 3-8-1) 홈은 모바일에서도 안내를 두지 않고 검색·목록에 집중한다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    assert.equal(await page.locator(".mobile-guide").count(), 0);
    console.log("PASS mobile home has no guide");
    await context.close();
  }

  // 3-9) 데스크톱에서는 안내 요약을 쓰지 않는다 (우측 패널이 있으므로).
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.locator(".home-side").waitFor();
    assert.equal(await page.locator(".mobile-guide").isVisible(), false);
    console.log("PASS desktop keeps side panel only");
    await context.close();
  }

  // 4) 검색과 상태 필터가 목록을 좁힌다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByLabel("물품 검색").fill("텐트");
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".item-card").count(), 1);
    await page.getByLabel("물품 검색").fill("");
    await page.getByRole("button", { name: "수리 중", exact: true }).click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".item-card").count(), 2);
    console.log("PASS search and status filter");
    await context.close();
  }

  // 4-1) 문의 작성 → 상세 이동.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("inquiries/new", base).href);
    await page.getByLabel("제목 *").fill("등산 배낭 문의");
    await page.getByLabel("문의 내용 *").fill("이번 주말에 빌릴 수 있나요?");
    await page.getByRole("button", { name: "문의 접수", exact: true }).click();
    await page.waitForURL(/inquiries\/17/);
    await page.getByText("문의가 접수되었습니다.", { exact: true }).waitFor();
    console.log("PASS inquiry create");
    await context.close();
  }

  // 4-1-1) 물품 연결에 실패해도 일반 문의로 진행할 수 있다는 안내를 보여준다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.route("**/api/items/999", (route) =>
      route.fulfill({ status: 404, json: { error: "not_found" } }),
    );
    await page.goto(new URL("inquiries/new?item=999", base).href);
    await page
      .getByText("물품 정보를 불러오지 못했습니다. 일반 문의로 접수됩니다.", {
        exact: true,
      })
      .waitFor();
    console.log("PASS inquiry item link failure notice");
    await context.close();
  }

  // 4-2) 관리자 답변 등록.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/inquiries", base).href);
    await page.locator(".admin-inquiry").first().locator("button").first().click();
    await page.getByLabel("답변 *").fill("이번 주말에는 대여 가능합니다.");
    await page.getByRole("button", { name: "답변 수정", exact: true }).click();
    await page.getByText("답변을 등록했습니다", { exact: true }).waitFor();
    console.log("PASS admin inquiry answer");
    await context.close();
  }

  // 4-3) 문의 관리 — 검색이 상태 필터보다 위에 온다 (물품 현황과 같은 순서).
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/inquiries", base).href);
    await page.locator(".admin-inquiry").first().waitFor();
    const search = await page.getByLabel("문의 검색").boundingBox();
    const chip = await page
      .getByRole("group", { name: "답변 상태 필터" })
      .getByRole("button")
      .first()
      .boundingBox();
    assert.ok(search && chip, "검색과 필터가 보여야 한다");
    assert.ok(
      search.y + search.height <= chip.y,
      "검색은 필터 위에 있어야 한다",
    );
    console.log("PASS admin inquiries search above filter");
    await context.close();
  }

  // 5) 정책 탭 전환.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("policy/privacy", base).href);
    await page.getByRole("navigation", { name: "정책 문서" }).getByRole("link", { name: "이용약관", exact: true }).click();
    await page.getByRole("heading", { name: "이용약관", exact: true }).waitFor();
    console.log("PASS policy tab navigation");
    await context.close();
  }

  // 5-1) 목차 스크롤스파이 — 창이 커도 최상단은 첫 항목, 최하단은 마지막 항목.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("policy/terms", base).href);
    const toc = page.getByRole("navigation", { name: "이용약관 목차" });
    const activeLabel = () => toc.locator("a[aria-current='location']").textContent();
    await page.getByRole("heading", { name: "이용약관", exact: true }).waitFor();
    assert.equal(await activeLabel(), "목적", "최상단에서는 첫 항목이 활성");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    assert.equal(await activeLabel(), "약관 변경", "문서 끝에서는 마지막 항목이 활성");
    await toc.getByRole("link", { name: "물품 대여" }).click();
    await page.waitForTimeout(900);
    assert.equal(await activeLabel(), "물품 대여", "클릭한 항목이 활성");
    await page.mouse.move(400, 300);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
    await page.waitForTimeout(500);
    assert.equal(await activeLabel(), "목적", "직접 스크롤하면 다시 위치를 따라감");
    console.log("PASS doc toc scrollspy");
    await context.close();
  }

  // 6) 회원 관리 — 대여 중 회원은 삭제가 막히고, 가능한 회원은 확인 후 삭제된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/members", base).href);
    const busy = page.locator(".member", { hasText: "대여 중 회원" });
    await busy.waitFor();
    assert.equal(
      await busy.getByRole("button", { name: "등록 정보 삭제", exact: true }).isDisabled(),
      true,
    );
    const ready = page.locator(".member", { hasText: "정리 회원" });
    await ready.getByRole("button", { name: "등록 정보 삭제", exact: true }).click();
    await page.getByText(/완료된 대여·관리 이력은 익명으로 보존/).waitFor();
    await page.getByRole("button", { name: "취소", exact: true }).click();
    await ready.getByRole("button", { name: "등록 정보 삭제", exact: true }).click();
    await page.getByRole("button", { name: "등록 정보 삭제", exact: true }).last().click();
    await ready.waitFor({ state: "detached" });
    console.log("PASS member delete guard and confirmation");
    await context.close();
  }

  // 7) 프로필 저장 — PUT 한 번, 내 정보로 이동, 값 반영.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let user = { ...MEMBER, phone: null, affiliation: null };
    const updates = [];
    await page.route("**/api/me", (route) => route.fulfill({ json: { user } }));
    await page.route("**/api/me/profile", async (route) => {
      const body = route.request().postDataJSON();
      updates.push(body);
      user = {
        ...user,
        name: body.name,
        phone: body.phone,
        branch: body.branch,
        group: body.group,
        affiliation: `${body.division} · ${body.branch} · ${body.group}`,
      };
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("signup/profile", base).href);
    await page.getByLabel("휴대폰 번호").fill("010-0000-0001");
    // 지부를 먼저 고르면 청년지부의 지회·모둠 select 가 열린다.
    await page.getByLabel("지부").selectOption("청년지부");
    // 모둠은 지회에 종속된다 — 새 지회에 없는 모둠은 비우고, 공통 모둠은 유지한다.
    await page.getByLabel("지회").selectOption("경기");
    await page.getByLabel("모둠").selectOption("동부");
    await page.getByLabel("지회").selectOption("서울");
    assert.equal(await page.getByLabel("모둠").inputValue(), "동부");
    await page.getByLabel("지회").selectOption("남부");
    assert.equal(await page.getByLabel("모둠").inputValue(), "");
    await page.getByLabel("모둠").selectOption("충청");
    await page.getByLabel("지회").selectOption("서울");
    assert.equal(await page.getByLabel("모둠").inputValue(), "");
    await page.getByLabel("모둠").selectOption("동부");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.waitForURL(base + "mypage");
    await page.getByText("010-0000-0001", { exact: true }).waitFor();
    await page.getByText("청년지부 · 서울 · 동부", { exact: true }).waitFor();
    assert.deepEqual(updates, [
      {
        name: "김하늘",
        phone: "010-0000-0001",
        division: "청년지부",
        branch: "서울",
        group: "동부",
      },
    ]);
    console.log("PASS profile save refreshes mypage");
    await context.close();
  }

  // 7-1) 저장된 소속은 지부·지회·모둠 select 로 복원된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("signup/profile", base).href);
    await page.locator(".profile-form").waitFor();
    assert.equal(await page.getByLabel("지부").inputValue(), "청년지부");
    assert.equal(await page.getByLabel("지회").inputValue(), "서울");
    assert.equal(await page.getByLabel("모둠").inputValue(), "동부");
    // 지회·모둠은 가로 2열, 지회 옵션에는 "지회"가 붙지 않는다
    assert.deepEqual(
      await page.getByLabel("지회").locator("option").allTextContents(),
      ["선택", "서울", "경기", "남부"],
    );
    const branchBox = await page.getByLabel("지회").boundingBox();
    const groupBox = await page.getByLabel("모둠").boundingBox();
    assert.ok(branchBox && groupBox, "지회·모둠 select가 보여야 한다");
    assert.ok(Math.abs(branchBox.y - groupBox.y) < 2, "지회·모둠은 같은 줄에 있어야 한다");
    assert.ok(groupBox.x > branchBox.x, "모둠은 지회 오른쪽에 있어야 한다");
    console.log("PASS profile selects hydrate from saved affiliation");
    await context.close();
  }

  // 7-2) 대중지부는 지회·모둠을 직접 입력하고, 저장값에서 그대로 복원한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let user = { ...MEMBER, affiliation: "대중지부 · 부산 · 해운대" };
    const updates = [];
    await page.route("**/api/me", (route) => route.fulfill({ json: { user } }));
    await page.route("**/api/me/profile", async (route) => {
      const body = route.request().postDataJSON();
      updates.push(body);
      user = {
        ...user,
        name: body.name,
        phone: body.phone,
        affiliation: `${body.division} · ${body.branch} · ${body.group}`,
      };
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("signup/profile", base).href);
    await page.locator(".profile-form").waitFor();
    assert.equal(await page.getByLabel("지부").inputValue(), "대중지부");
    assert.equal(await page.getByLabel("지회").inputValue(), "부산");
    assert.equal(await page.getByLabel("모둠").inputValue(), "해운대");
    await page.getByLabel("지부").selectOption("대중지부");
    await page.getByLabel("지회").fill("광주");
    await page.getByLabel("모둠").fill("서구");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.waitForURL(base + "mypage");
    await page.getByText("대중지부 · 광주 · 서구", { exact: true }).waitFor();
    assert.deepEqual(updates, [
      {
        name: "김하늘",
        phone: "010-0000-0000",
        division: "대중지부",
        branch: "광주",
        group: "서구",
      },
    ]);
    console.log("PASS public division profile saves free-form affiliation");
    await context.close();
  }

  // 7-3) 프로필 저장을 마치면 next 화면으로 이어진다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let user = { ...MEMBER, phone: null, affiliation: null };
    await page.route("**/api/me", (route) => route.fulfill({ json: { user } }));
    await page.route("**/api/me/profile", async (route) => {
      const body = route.request().postDataJSON();
      user = {
        ...user,
        name: body.name,
        phone: body.phone,
        affiliation: `${body.division} · ${body.branch} · ${body.group}`,
      };
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(
      new URL("signup/profile?next=%2Finquiries%2Fnew", base).href,
    );
    await page.getByLabel("휴대폰 번호").fill("010-0000-0002");
    await page.getByLabel("지부").selectOption("청년지부");
    await page.getByLabel("지회").selectOption("서울");
    await page.getByLabel("모둠").selectOption("동부");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/inquiries/new");
    await page.locator("form").first().waitFor();
    console.log("PASS profile save continues to next");
    await context.close();
  }

  // 8) 물품 수정은 관리자 단건 + 공개 상세를 합쳐 초기값을 채운다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("items/101/edit", base).href);
    await page.getByRole("heading", { name: "물품 수정", exact: true }).waitFor();
    assert.equal(await page.getByLabel("이름 *").inputValue(), "4인용 텐트");
    assert.equal(await page.getByLabel("보관 위치").inputValue(), "7층 비품실");
    await page.locator(".category-tags-input .tag").filter({ hasText: "캠핑" }).waitFor();
    const saveBox = await page.getByRole("button", { name: "저장", exact: true }).boundingBox();
    assert.ok(saveBox && saveBox.y + saveBox.height <= 900, "저장 버튼이 첫 화면에 보여야 한다");
    console.log("PASS edit form hydrates from admin and public detail");
    await context.close();
  }

  // 9) 물품 등록 — 빈 이름은 막고, 저장하면 POST 후 목록으로 돌아간다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    let createBody = null;
    await page.route("**/api/admin/items", async (route) => {
      if (route.request().method() === "POST") {
        createBody = route.request().postDataJSON();
        await route.fulfill({ json: { id: 999 } });
        return;
      }
      await route.fallback();
    });
    await page.goto(new URL("items/new", base).href);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByText("물품 이름을 입력해 주세요.", { exact: true }).waitFor();
    assert.equal(createBody, null);
    await page.getByLabel("이름 *").fill("새 텐트");
    await page.getByLabel("보관 위치").fill("3층 창고");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.waitForURL(new URL("items/999", base).href);
    assert.equal(createBody.name, "새 텐트");
    assert.equal(createBody.location, "3층 창고");
    assert.deepEqual(createBody.category_ids, []);
    console.log("PASS item create validation and POST");
    await context.close();
  }

  // 9-1) 한글 IME 조합 중 엔터 — 마지막 글자가 별도 태그로 남지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("items/new", base).href);
    await page.getByRole("heading", { name: "물품 등록", exact: true }).waitFor();
    const input = page.locator(".category-tags-input input");
    await input.click();
    // 실제 IME 순서를 흉내 낸다: 조합 중 엔터 keydown(isComposing) →
    // compositionend. 조합 중에 커밋하면 입력값이 비워지면서 조합 중이던
    // 마지막 글자가 따로 남아 태그가 둘로 갈라진다.
    await input.fill("불교대");
    await input.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      );
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "대" }));
    });
    await page.locator(".category-tags-input .tag", { hasText: "불교대" }).waitFor();
    await page.waitForTimeout(50);
    assert.equal(await page.locator(".category-tags-input .tag").count(), 1);
    assert.equal(await input.inputValue(), "");
    console.log("PASS korean IME enter does not split tag");
    await context.close();
  }

  // 10) 관리자 홈은 관리자 목록을 쓰고 등록 진입점을 보여준다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    await page.locator(".home-side").getByText("물품 등록", { exact: true }).waitFor();
    console.log("PASS admin home list and register entry");
    await context.close();
  }

  // 10-1) 관리자도 회원과 같은 장바구니를 쓴다 — 담기·하단 바·장바구니 화면.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByText(/장바구니 1종/).waitFor();

    // 모바일에서는 물품 등록 FAB 이 장바구니 바 위로 비켜나야 겹치지 않는다.
    await page.setViewportSize({ width: 390, height: 844 });
    const fabBox = await page
      .getByRole("link", { name: "물품 등록" })
      .boundingBox();
    const barBox = await page
      .locator("div.fixed")
      .filter({ has: page.getByRole("link", { name: "신청하기" }) })
      .boundingBox();
    assert.ok(fabBox && barBox, "FAB·장바구니 바가 보여야 한다");
    assert.ok(
      fabBox.y + fabBox.height <= barBox.y,
      "물품 등록 FAB 은 장바구니 바 위에 있어야 한다",
    );

    await page.getByRole("link", { name: "신청하기" }).click();
    await page.waitForURL(/\/cart$/);
    await page.locator(".cart-line").first().waitFor();
    console.log("PASS admin cart");
    await context.close();
  }

  // 10-2) 관리자 목록 카드는 상세로 가고, 상세의 '수정'으로 수정 화면에 들어간다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    await page.locator(".item-card").first().click();
    await page.waitForURL(new URL("items/101", base).href);
    await page.locator(".item-rental-form").waitFor();
    await page.getByRole("button", { name: "수정", exact: true }).click();
    await page.waitForURL(new URL("items/101/edit", base).href);
    await page.getByRole("heading", { name: "물품 수정", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "공개 보기", exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "취소", exact: true }).click();
    await page.waitForURL(new URL("items/101", base).href);
    console.log("PASS admin list opens detail, edit returns to detail");
    await context.close();
  }

  // 11) 관리자도 헤더에서 대여 내역으로 이동할 수 있다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    await page
      .locator("header")
      .getByRole("link", { name: "대여 내역", exact: true })
      .click();
    await page.waitForURL(base + "my/rentals");
    await page.locator(".reservation-row").first().waitFor();
    await page
      .locator(".reservation-row", { hasText: "선풍기" })
      .getByText("기한 지남", { exact: true })
      .waitFor();
    console.log("PASS admin can open my rentals from header");
    await context.close();
  }

  // 12) 관리자는 기한 지난 대여만 모아 볼 수 있다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/reservations", base).href);
    await page.locator(".reservation-row").first().waitFor();
    await page.getByRole("button", { name: "기한 지남", exact: true }).click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".reservation-row").count(), 1);
    await page.getByText(/기한이 지났습니다/).waitFor();
    console.log("PASS admin overdue filter");
    await context.close();
  }

  // 12-2) 관리자는 대여 중 건의 반납 예정일을 변경한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    const kstToday = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const addDays = (iso, days) => {
      const [year, month, day] = iso.split("-").map(Number);
      return new Date(Date.UTC(year, month - 1, day + days))
        .toISOString()
        .slice(0, 10);
    };
    const tomorrow = addDays(kstToday, 1);
    const threeDays = addDays(kstToday, 3);
    const tenDays = addDays(kstToday, 10);
    let dueBody = null;
    let failNext = true;
    await page.route("**/api/admin/reservations/*/due-date", async (route) => {
      dueBody = route.request().postDataJSON();
      if (failNext) {
        failNext = false;
        await route.fulfill({ status: 409, json: { error: "bad_status" } });
        return;
      }
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("admin/reservations", base).href);
    const overdueRow = page.locator(".reservation-row", { hasText: "선풍기" });
    await overdueRow.getByRole("button", { name: "반납일 변경", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const text = (await dialog.innerText()).replace(/\s+/g, " ");
    assert.ok(text.includes("현재 기한"), text);
    assert.ok(text.includes("2026-10-10"), text);
    assert.ok(text.includes("기한 지남"), text);
    const dueInput = dialog.getByLabel("반납 예정일 *");
    assert.equal(await dueInput.inputValue(), tomorrow);
    await dialog.getByRole("button", { name: "3일", exact: true }).click();
    assert.equal(await dueInput.inputValue(), threeDays);
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await dialog.getByText("이미 처리된 대여입니다", { exact: false }).waitFor();
    const reloadRequest = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        new URL(request.url()).pathname === "/api/admin/reservations",
    );
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByText("반납 예정일을 변경했습니다", { exact: true }).waitFor();
    await reloadRequest;
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(dueBody, { due_date: threeDays });
    await context.close();
  }

  // 12-3) 범위 안의 기한을 가진 대여 중 건은 현재 기한으로 모달이 시작한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    const kstToday = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const addDays = (iso, days) => {
      const [year, month, day] = iso.split("-").map(Number);
      return new Date(Date.UTC(year, month - 1, day + days))
        .toISOString()
        .slice(0, 10);
    };
    const tenDays = addDays(kstToday, 10);
    const tenDaysDueAt = `${tenDays}T14:59:59.999Z`;
    await page.route("**/api/admin/reservations", (route) =>
      route.fulfill({
        json: {
          reservations: ADMIN_RESERVATIONS.map((row) =>
            row.id === 1
              ? { ...row, due_at: tenDaysDueAt, is_overdue: false }
              : row,
          ),
          truncated: false,
        },
      }),
    );
    await page.goto(new URL("admin/reservations", base).href);
    const row = page
      .locator(".reservation-row", { hasText: "10/30 청년 모임" })
      .first();
    await row.getByRole("button", { name: "반납일 변경", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(
      await dialog.getByLabel("반납 예정일 *").inputValue(),
      tenDays,
    );
    console.log("PASS admin change due date");
    await context.close();
  }

  // 13) 관리자는 승인 대기 신청을 승인하거나 사유를 남겨 거절한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    let rejectBody = null;
    let approved = false;
    await page.route("**/api/admin/reservations/*/reject", async (route) => {
      rejectBody = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    });
    await page.route("**/api/admin/reservations/*/approve", async (route) => {
      approved = true;
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("admin/reservations", base).href);
    const pending = page.locator(".reservation-row", { hasText: "주말 캠핑" });
    await pending.getByRole("button", { name: "거절", exact: true }).click();
    const rejectDialog = page.getByRole("dialog");
    await rejectDialog.getByLabel("거절 사유 *").fill("재고 부족");
    await rejectDialog.getByRole("button", { name: "거절", exact: true }).click();
    await page.getByText("신청을 거절했습니다", { exact: true }).waitFor();
    assert.deepEqual(rejectBody, { reason: "재고 부족" });

    await pending.getByRole("button", { name: "승인", exact: true }).click();
    const confirm = page.getByRole("dialog");
    await confirm.getByRole("button", { name: "승인", exact: true }).click();
    await page.getByText("신청을 승인했습니다", { exact: true }).waitFor();
    assert.equal(approved, true);
    console.log("PASS admin approve and reject flows");
    await context.close();
  }

  // 13-2) 관리자는 여러 건을 선택해 한 번에 승인하거나 거절한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    let approveBody = null;
    let rejectBody = null;
    await page.route("**/api/admin/reservations/approve", async (route) => {
      approveBody = route.request().postDataJSON();
      await route.fulfill({ json: { approved: [4, 6], failed: [] } });
    });
    await page.route("**/api/admin/reservations/reject", async (route) => {
      rejectBody = route.request().postDataJSON();
      await route.fulfill({ json: { rejected: [4, 6], failed: [] } });
    });
    await page.goto(new URL("admin/reservations", base).href);
    const pending = page.locator(".reservation-row", { hasText: "주말 캠핑" });
    const reserved = page.locator(".reservation-row", { hasText: "무선 마이크" });
    await pending.getByRole("checkbox").check();
    await reserved.getByRole("checkbox").check();
    await page.getByText("2건 선택", { exact: true }).waitFor();

    await page.getByRole("button", { name: "선택 승인 (2)", exact: true }).click();
    const approveDialog = page.getByRole("dialog");
    await approveDialog.getByRole("button", { name: "2건 승인", exact: true }).click();
    await page.getByText("2건을 승인했습니다", { exact: true }).waitFor();
    assert.deepEqual(approveBody?.ids, [4, 6]);
    assert.ok(approveBody?.due_date, "일괄 승인에도 반납 예정일이 담겨야 한다");

    await pending.getByRole("checkbox").check();
    await reserved.getByRole("checkbox").check();
    await page.getByRole("button", { name: "선택 거절 (2)", exact: true }).click();
    const rejectDialog = page.getByRole("dialog");
    await rejectDialog.getByLabel("거절 사유 *").fill("행사 취소");
    await rejectDialog.getByRole("button", { name: "2건 거절", exact: true }).click();
    await page.getByText("2건을 거절했습니다", { exact: true }).waitFor();
    assert.deepEqual(rejectBody, { ids: [4, 6], reason: "행사 취소" });
    console.log("PASS admin bulk approve and reject flows");
    await context.close();
  }

  // 14) 회원이 관리자 화면을 열면 권한 안내가 있는 홈으로 보낸다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("admin/members", base).href);
    await page.getByText(/관리자 권한이 필요합니다/).waitFor();
    assert.equal(page.url(), base);
    console.log("PASS member admin route redirects with denied notice");
    await context.close();
  }

  // 15) 반납 모달은 사진 없이도 반납을 완료하고, 대여 반납 API 를 호출한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    let returned = false;
    await page.route("**/api/reservations/*/return", async (route) => {
      returned = true;
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("my/rentals", base).href);
    const row = page.locator(".reservation-row", {
      hasText: "10/30 청년 모임",
    });
    await row.getByRole("button", { name: "반납하기", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "반납하기", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "반납 완료", exact: true }).click();
    await page.getByText(/반납을 완료했습니다/).waitFor();
    assert.equal(returned, true);
    console.log("PASS return dialog completes without photos");
    await context.close();
  }

  // 16-1) 승인 대기와 예약 대기는 '진행 중' 한 섹션에 모이고 배지로 구분된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const activeSection = page.locator("section", {
      has: page.getByRole("heading", { name: "진행 중", exact: true }),
    });
    await activeSection.waitFor();
    assert.equal(await activeSection.locator(".reservation-row").count(), 2);
    await activeSection.getByText("무선 마이크 · 2개", { exact: true }).waitFor();
    await activeSection.getByText(/앞에 2개 대기 중/).waitFor();
    console.log("PASS my rentals active section");
    await context.close();
  }

  // 16-1-1) 예약 건은 '예약 대기', 물품 목록은 '예약 가능'을 유지한다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const reserved = page.locator(".reservation-row").filter({ hasText: "무선 마이크" });
    await reserved.waitFor();
    assert.ok((await reserved.innerText()).includes("예약 대기"));
    assert.ok(!(await reserved.innerText()).includes("예약 가능"));
    await page.goto(base);
    await page.getByRole("button", { name: "예약 가능", exact: true }).click();
    await page.waitForTimeout(400);
    assert.ok((await page.locator(".item-card").first().innerText()).includes("예약 가능"));
    console.log("PASS reserved badge differs from item availability");
    await context.close();
  }

  // 16-1-2) 기한 지난 대여가 현재 대여 중 첫 행이고, 모바일 첫 화면에서 반납할 수 있다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    const baseRow = RESERVATIONS[0];
    const rented = [
      { ...baseRow, id: 70, item_name: "빔프로젝터", is_overdue: false, due_at: "2026-12-20T14:59:59.999Z", created_at: "2026-11-20T03:00:00.000Z" },
      { ...baseRow, id: 71, item_name: "선풍기", is_overdue: true, due_at: "2024-01-10T14:59:59.999Z", created_at: "2024-01-01T03:00:00.000Z" },
      { ...baseRow, id: 72, item_name: "4인용 텐트", is_overdue: true, due_at: "2026-12-10T14:59:59.999Z", created_at: "2026-10-28T03:00:00.000Z" },
    ];
    await page.route("**/api/reservations/mine**", (route) => {
      const scope = new URL(route.request().url()).searchParams.get("scope");
      return route.fulfill({
        json: { reservations: scope === "active" ? rented : [], hasMore: false },
      });
    });
    await page.goto(new URL("my/rentals", base).href);
    const section = page.locator("section", {
      has: page.getByRole("heading", { name: "현재 대여 중", exact: true }),
    });
    const first = section.locator(".reservation-row").first();
    await first.waitFor();
    const firstText = await first.innerText();
    assert.ok(firstText.includes("선풍기"), `가장 오래 지난 건이 먼저 와야 한다: ${firstText.replace(/\s+/g, " ")}`);
    assert.ok(firstText.includes("기한 지남"));
    const lastText = await section.locator(".reservation-row").last().innerText();
    assert.ok(lastText.includes("빔프로젝터"), "정상 대여는 기한 지난 건 뒤에 와야 한다");
    const button = first.getByRole("button", { name: "반납하기" });
    const box = await button.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 844, JSON.stringify(box));
    console.log("PASS overdue rentals sort first");
    await context.close();
  }

  // 16-1-3) '그대로 두기'는 API 없이 닫고, '신청 취소'만 취소를 호출한다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    let cancels = 0;
    await page.route("**/api/reservations/*/cancel", (route) => {
      cancels += 1;
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("my/rentals", base).href);
    const row = page.locator(".reservation-row").filter({ hasText: "주말 캠핑" });
    await row.getByRole("button", { name: "신청 취소", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "그대로 두기", exact: true }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(cancels, 0);
    await row.getByRole("button", { name: "신청 취소", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "신청 취소", exact: true }).click();
    await page.getByText(/신청을 취소했습니다/).waitFor();
    assert.equal(cancels, 1);
    console.log("PASS cancel dialog separates dismiss and destructive action");
    await context.close();
  }

  // 16-1-4) 반납 모달은 대상·반납 예정일·기한 지남·되돌릴 수 없음을 보여 준다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const overdue = page.locator(".reservation-row").filter({ hasText: "사무실 사용" });
    await overdue.getByRole("button", { name: "반납하기" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const overdueText = (await dialog.innerText()).replace(/\s+/g, " ");
    assert.ok(overdueText.includes("선풍기"));
    assert.ok(overdueText.includes("반납 예정"));
    assert.ok(overdueText.includes("2026-10-10"), overdueText);
    assert.ok(overdueText.includes("기한이 지났습니다"));
    assert.ok(overdueText.includes("반납을 완료하면 되돌릴 수 없습니다"));
    await page.keyboard.press("Escape");
    const normal = page.locator(".reservation-row").filter({ hasText: "10/30 청년 모임" });
    await normal.getByRole("button", { name: "반납하기" }).click();
    const normalDialog = page.getByRole("dialog");
    await normalDialog.waitFor();
    const normalText = (await normalDialog.innerText()).replace(/\s+/g, " ");
    assert.ok(normalText.includes("반납 예정"));
    assert.ok(!normalText.includes("기한이 지났습니다"));
    console.log("PASS return dialog shows deadline and finality");
    await context.close();
  }

  // 16-1-5) 행 반납은 secondary·모바일 44px, 모달 확인만 primary다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const row = page.locator(".reservation-row").filter({ hasText: "10/30 청년 모임" });
    await row.waitFor();
    const button = row.getByRole("button", { name: "반납하기" });
    const box = await button.boundingBox();
    assert.ok(box && box.height >= 44, `반납 버튼 높이: ${box?.height}`);
    const bg = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, "rgb(255, 255, 255)", "행 반납은 secondary여야 한다");
    const pending = page.locator(".reservation-row").filter({ hasText: "주말 캠핑" });
    const cancelBox = await pending.getByRole("button", { name: "신청 취소" }).boundingBox();
    assert.ok(cancelBox && cancelBox.height >= 44, `취소 버튼 높이: ${cancelBox?.height}`);
    await button.tap();
    const confirm = page.getByRole("dialog").getByRole("button", { name: "반납 완료" });
    assert.equal(
      await confirm.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(194, 65, 12)",
      "모달 확인만 primary여야 한다",
    );
    console.log("PASS return row is secondary and 44px on mobile");
    await context.close();
  }

  // 16-1-6) 취소 날짜·이력 건수·단일 빈 상태.
  {
    const historyRows = [
      {
        ...RESERVATIONS[1],
        id: 90,
        item_name: "돗자리",
        status: "cancelled",
        member_memo: null,
        return_note: null,
        created_at: "2026-11-04T03:00:00.000Z",
        updated_at: "2026-11-05T03:00:00.000Z",
        decided_at: null,
        rejected_reason: null,
      },
      { ...RESERVATIONS[1], id: 91, item_name: "주차콘", status: "returned" },
    ];
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.route("**/api/reservations/mine**", (route) => {
      const scope = new URL(route.request().url()).searchParams.get("scope");
      return route.fulfill({
        json: { reservations: scope === "active" ? [] : historyRows, hasMore: false },
      });
    });
    await page.goto(new URL("my/rentals", base).href);
    await page.locator(".reservation-row").first().waitFor();
    const summary = page.locator("summary", { hasText: "이전 대여 내역" });
    assert.ok((await summary.innerText()).includes("2건"));
    const cancelled = page.locator(".reservation-row").filter({ hasText: "돗자리" });
    const cancelledText = (await cancelled.innerText()).replace(/\s+/g, " ");
    assert.ok(cancelledText.includes("2026-11-05"), cancelledText);
    assert.ok(cancelledText.includes("취소"));
    assert.equal(
      await page.getByText("진행 중이거나 대여 중인 물품이 없습니다", { exact: true }).count(),
      1,
    );
    assert.equal(await page.getByRole("heading", { name: "진행 중", exact: true }).count(), 0);

    await page.route("**/api/reservations/mine**", (route) =>
      route.fulfill({ json: { reservations: [], hasMore: false } }),
    );
    await page.reload();
    await page.getByText("아직 대여 내역이 없습니다", { exact: true }).waitFor();
    assert.equal(await page.getByText("진행 중인 신청이 없습니다", { exact: true }).count(), 0);
    assert.equal(await page.getByText("현재 대여 중인 물품이 없습니다", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("대여 안내").count(), 0);
    console.log("PASS history dates, count, and single empty state");
    await context.close();
  }

  // 16-1-7) 390×500 반납 모달은 스크롤 표시가 있고, 바닥에서 사라진다.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 500 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    await page.getByRole("button", { name: "반납하기" }).first().tap();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const cue = page.locator(".modal-scroll-cue");
    await cue.waitFor();
    assert.equal(await cue.isVisible(), true);
    assert.notEqual(
      await cue.evaluate((el) => getComputedStyle(el).backgroundImage),
      "none",
      "스크롤 표시에 그라데이션이 있어야 한다",
    );
    await dialog.locator(".modal-scroll-area").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(150);
    assert.equal(await cue.count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "신청 취소" }).first().click();
    const confirm = page.getByRole("dialog");
    await confirm.waitFor();
    assert.equal(await page.locator(".modal-scroll-cue").count(), 0);
    console.log("PASS modal scroll cue appears only for overflowing content");
    await context.close();
  }

  // 16-4) 활성 대여가 있으면 섹션 순서가 고정된다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    await page.locator(".reservation-row").first().waitFor();
    const top = async (title) =>
      (await page.getByRole("heading", { name: title, exact: true }).first().boundingBox()).y;
    assert.ok((await top("진행 중")) < (await top("현재 대여 중")));
    console.log("PASS my rentals section order");
    await context.close();
  }

  // 16-3) 대여 중에는 회원 취소가 없고, 신청 대기에는 파괴적 취소가 남는다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const rented = page.locator(".reservation-row", { hasText: "10/30 청년 모임" });
    assert.equal(
      await rented.getByRole("button", { name: /취소/ }).count(),
      0,
      "대여 중 건은 회원이 취소할 수 없다",
    );
    const pending = page
      .locator(".reservation-row")
      .filter({ hasText: "승인 대기" })
      .first();
    const cancel = pending.getByRole("button", { name: "신청 취소", exact: true });
    assert.match((await cancel.getAttribute("class")) ?? "", /border-danger/);
    console.log("PASS rented has no member cancel, pending does");
    await context.close();
  }

  // 16-2) 관리자는 예약 대기만 모아 보고, 반납일을 정해 승인할 수 있다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    let approveBody = null;
    await page.route("**/api/admin/reservations/*/approve", async (route) => {
      approveBody = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(new URL("admin/reservations", base).href);
    await page.getByRole("button", { name: "예약 대기", exact: true }).click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".reservation-row").count(), 1);
    await page.getByText(/앞에 2개 대기/).waitFor();
    await page
      .locator(".reservation-row")
      .first()
      .getByRole("button", { name: "승인", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("반납 예정일 *").waitFor();
    await dialog.getByRole("button", { name: "승인", exact: true }).click();
    await page.getByText("신청을 승인했습니다", { exact: true }).waitFor();
    assert.ok(approveBody?.due_date, "승인 요청에 반납일이 담겨야 한다");
    console.log("PASS admin reserved approve flow");
    await context.close();
  }

  // 16) 모바일 폭에서 가로 스크롤이 없다 — 긴 이름·이메일·소속 카드 포함.
  for (const [user, routes] of [
    [MEMBER, ["/", "/items/101", "/mypage", "/my/rentals", "/cart", "/policy/privacy", "/design"]],
    [ADMIN, ["/admin/members", "/admin/reservations"]],
  ]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, user);
    for (const route of routes) {
      await page.goto(new URL(route.replace(/^\//, ""), base).href, {
        waitUntil: "networkidle",
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 1, `${route} horizontal overflow ${overflow}px`);
    }
    await context.close();
  }
  console.log("PASS no horizontal overflow at 390px");

  // 16-5) 관리자 대여 행의 날짜와 처리자에 라벨이 붙어 스캔하기 쉽다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/reservations", base).href);
    const pending = page.locator(".reservation-row", { hasText: "주말 캠핑" });
    await pending.getByText("대여 신청 2026-11-02", { exact: true }).waitFor();
    await pending.getByText("반납 예정 2026-11-12", { exact: true }).waitFor();
    const reserved = page
      .locator(".reservation-row", { hasText: "행사용" })
      .filter({ hasText: "예약 가능" });
    await reserved.getByText("예약 신청 2026-11-03", { exact: true }).waitFor();
    const returned = page.locator(".reservation-row", { hasText: "반납 완료" });
    await returned.getByText("반납 2026-10-22", { exact: true }).waitFor();
    await returned.getByText("반납 처리 김운영", { exact: true }).waitFor();
    console.log("PASS admin reservation meta labels");
    await context.close();
  }

  // 17-1) 삭제된 문의(404)에는 재시도 대신 목록으로 보낸다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.route("**/api/inquiries/999", (route) =>
      route.fulfill({ status: 404, json: { error: "not_found" } }),
    );
    await page.goto(new URL("inquiries/999", base).href);
    await page.getByText("문의를 찾을 수 없습니다", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "다시 시도" }).isVisible(),
      false,
    );
    await page.getByRole("button", { name: "문의 내역으로" }).waitFor();
    console.log("PASS inquiry 404 has no retry");
    await context.close();
  }

  // 17-2) 긴 이메일은 말줄임으로 자르고, 모바일에서 역할/탈퇴가 폭을 나눈다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/members", base).href);
    const card = page.locator(".member", { hasText: "very.long.email.address" });
    const email = card.locator("span", {
      hasText: "very.long.email.address.for.testing.overflow@example.invalid",
    });
    const style = await email.evaluate((el) => {
      const computed = getComputedStyle(el);
      return { textOverflow: computed.textOverflow, whiteSpace: computed.whiteSpace };
    });
    assert.equal(style.textOverflow, "ellipsis");
    assert.equal(style.whiteSpace, "nowrap");
    assert.equal(
      await email.getAttribute("title"),
      "very.long.email.address.for.testing.overflow@example.invalid",
    );
    const selectBox = await card.locator("select").boundingBox();
    const buttonBox = await card.getByRole("button", { name: "탈퇴" }).boundingBox();
    assert.ok(
      selectBox && buttonBox && Math.abs(selectBox.width - buttonBox.width) <= 2,
      `select ${selectBox?.width} vs button ${buttonBox?.width}`,
    );
    console.log("PASS admin member long text and mobile actions");
    await context.close();
  }

  // 16-6) 물품 등록 폼은 모바일에서 하단 저장 바를 쓴다.
  {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await mobile.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("items/new", base).href);
    await page.locator("#item-form").waitFor();
    const bar = page.locator(".mobile-save-bar");
    await bar.waitFor();
    const save = bar.getByRole("button", { name: "저장", exact: true });
    const box = await save.boundingBox();
    assert.ok(
      box && box.y > 700 && box.y + box.height <= 844,
      `저장 바 위치: ${JSON.stringify(box)}`,
    );
    await mobile.close();

    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const deskPage = await desktop.newPage();
    await mockApi(deskPage, ADMIN);
    await deskPage.goto(new URL("items/new", base).href);
    await deskPage.locator("#item-form").waitFor();
    assert.equal(await deskPage.locator(".mobile-save-bar").isVisible(), false);
    await desktop.close();
    console.log("PASS mobile item form save bar");
  }

  // 17-3) 카드의 담기 칩이 상단 헤더보다 위 레이어에 있지 않다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    const chip = page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" });
    const headerZ = await page
      .locator("header")
      .evaluate((el) => Number(getComputedStyle(el).zIndex));
    const chipZ = await chip.evaluate((el) => Number(getComputedStyle(el).zIndex));
    assert.ok(headerZ > chipZ, `header z=${headerZ}, chip z=${chipZ}`);
    console.log("PASS header sits above cart chip");
    await context.close();
  }

  // 19) 모바일 관리자 메뉴는 상단 스크롤 대신 계정 메뉴에 모인다.
  {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await mobile.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    const nav = page.getByRole("navigation", { name: "주 메뉴" });
    assert.equal(await nav.getByRole("link", { name: "대여 관리" }).count(), 0);
    await page.getByRole("button", { name: /계정 메뉴/ }).click();
    await page.getByRole("group", { name: "계정 메뉴" }).getByRole("link", { name: "대여 관리" }).waitFor();
    await mobile.close();

    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const deskPage = await desktop.newPage();
    await mockApi(deskPage, ADMIN);
    await deskPage.goto(base);
    await deskPage
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "대여 관리" })
      .waitFor();
    await deskPage.getByRole("button", { name: /계정 메뉴/ }).click();
    assert.equal(
      await deskPage
        .getByRole("group", { name: "계정 메뉴" })
        .getByRole("link", { name: "대여 관리" })
        .count(),
      0,
    );
    await desktop.close();
    console.log("PASS admin nav uses account menu on mobile");
  }

  // 20) 모바일 관리자 화면에는 관리자 전용 안내를 두지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);

    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    // 홈은 역할과 무관하게 모바일 안내를 두지 않는다.
    assert.equal(await page.locator(".mobile-guide").count(), 0);

    await page.goto(new URL("admin/reservations", base).href);
    await page.locator(".reservation-row").first().waitFor();
    assert.equal(await page.locator(".mobile-guide").count(), 0);

    console.log("PASS no admin-only mobile guide");
    await context.close();
  }

  // 3-3-1) 모바일 장바구니: 담긴 물품이 있으면 하단 신청 바가 보인다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByRole("link", { name: "신청하기" }).click();
    await page.waitForURL(/\/cart$/);
    await page.locator(".cart-line").first().waitFor();
    assert.equal(await page.locator(".mobile-guide").count(), 0);
    assert.equal(await page.locator(".mobile-checkout-bar").count(), 1);
    assert.equal(
      await page.locator(".mobile-checkout-bar").isVisible(),
      true,
    );
    assert.equal(
      await page.getByLabel("메모 *").getAttribute("maxlength"),
      "500",
    );
    await page
      .locator(".mobile-checkout-bar")
      .getByRole("button", { name: "대여 신청" })
      .click();
    assert.equal(
      await page
        .getByLabel("메모 *")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByLabel("메모 *").fill("모바일 신청");
    await page
      .locator(".mobile-checkout-bar")
      .getByRole("button", { name: "대여 신청" })
      .click();
    await page.getByText("1종을 신청했습니다", { exact: true }).waitFor();
    console.log("PASS mobile cart checkout bar");
    await context.close();
  }

  // 3-3-2) 빈 장바구니에는 신청 안내와 하단 신청 바가 없다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("cart", base).href);
    await page.locator(".page-cart").waitFor();
    assert.equal(await page.locator(".mobile-guide").count(), 0);
    assert.equal(await page.locator(".mobile-checkout-bar").count(), 0);
    console.log("PASS empty cart has no guide or checkout bar");
    await context.close();
  }

  // 19-1) 스킵 링크와 화면 전환 포커스.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    const skip = page.getByRole("link", { name: "본문으로 건너뛰기" });
    assert.equal(await skip.count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await skip.isVisible(), true);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "main");
    await page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "대여 내역" })
      .click();
    await page.locator("h1", { hasText: "대여 내역" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "main");
    console.log("PASS skip link and route focus");
    await context.close();
  }

  // 19-2) 390px 개인정보 처리방침 표가 내부 가로 스크롤 없이 읽힌다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("policy/privacy", base).href);
    await page.locator("article").waitFor();
    const scroller = page.locator("article .overflow-x-auto").last();
    const overflow = await scroller.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    );
    assert.ok(overflow <= 1, `policy table overflow ${overflow}px`);
    console.log("PASS policy table fits mobile");
    await context.close();
  }

  // 19-3) 모바일 계정 메뉴: 화살표가 보이고 Esc로 닫으면 트리거로 포커스가 돌아온다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    const trigger = page.getByRole("button", { name: /계정 메뉴/ });
    assert.equal(await trigger.locator("svg").first().isVisible(), true);
    await trigger.click();
    await page
      .getByRole("group", { name: "계정 메뉴" })
      .getByRole("button", { name: "로그아웃" })
      .waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByRole("group", { name: "계정 메뉴" })
      .getByRole("button", { name: "로그아웃" })
      .waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() =>
        document.activeElement
          ?.getAttribute("aria-label")
          ?.startsWith("계정 메뉴"),
      ),
      true,
    );
    console.log("PASS mobile account menu");
    await context.close();
  }

  // 19-4) 390px 관리자 대여 행: 액션이 있어도 물품명이 잘리지 않는다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/reservations", base).href);
    await page.locator(".reservation-row").first().waitFor();
    const row = page
      .locator(".reservation-row")
      .filter({ hasText: "승인 대기" })
      .filter({ hasText: "4인용 텐트" })
      .first();
    const title = row.locator("span.truncate").first();
    const clipped = await title.evaluate(
      (el) => el.scrollWidth > el.clientWidth + 1,
    );
    assert.equal(clipped, false);
    console.log("PASS admin mobile row title");
    await context.close();
  }

  // 19-5) 1024px 홈: 사이드 패널과 함께 있어도 카드가 너무 작지 않다.
  {
    const context = await browser.newContext({ viewport: { width: 1024, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.locator(".item-card").first().waitFor();
    const width = await page
      .locator(".item-card")
      .first()
      .evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(width >= 190, `card width ${width}px`);
    console.log("PASS tablet card width");
    await context.close();
  }

  // 19-6) 취소 액션은 대여 중·신청·예약 모두 같은 위험 색을 쓴다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    await page.locator(".reservation-row").first().waitFor();
    const row = page
      .locator(".reservation-row")
      .filter({ hasText: "승인 대기" })
      .first();
    const cancel = row.getByRole("button", { name: "신청 취소", exact: true });
    assert.ok(
      (await cancel.getAttribute("class"))?.includes("text-danger"),
      "신청 취소는 danger 스타일이어야 한다",
    );
    console.log("PASS cancel action uses danger style");
    await context.close();
  }

  // 19-7) 문의 목록 제목은 모바일에서 두 줄까지 보인다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("inquiries", base).href);
    await page.locator(".inquiry-row").first().waitFor();
    const title = page.locator(".inquiry-row p").first();
    assert.ok(
      (await title.getAttribute("class"))?.includes("line-clamp-2"),
      "문의 제목은 line-clamp-2여야 한다",
    );
    console.log("PASS inquiry title clamps at two lines");
    await context.close();
  }

  // 20-1) 장바구니 전체 비우기는 묶음 신청 카드 밖에 있고, 확인 모달은 danger다.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByRole("link", { name: "신청하기" }).click();
    await page.waitForURL(/\/cart$/);
    await page.locator(".cart-line").first().waitFor();
    const clear = page.getByRole("button", { name: "담은 물품 모두 빼기" });
    await clear.waitFor();
    assert.equal(
      await page
        .locator('aside[aria-label="묶음 신청"]')
        .getByRole("button", { name: /모두 빼기/ })
        .count(),
      0,
    );
    await clear.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "취소", exact: true }).waitFor();
    assert.ok(
      (await dialog
        .getByRole("button", { name: "모두 빼기" })
        .getAttribute("class"))
        ?.includes("bg-danger"),
      "비우기 확인은 danger 버튼이어야 한다",
    );
    console.log("PASS cart clear scope and danger confirm");
    await context.close();
  }

  // 20-2) 장바구니 개별 빼기는 40px 터치 타깃을 갖는다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(base);
    await page.getByRole("button", { name: "4인용 텐트 장바구니에 담기" }).click();
    await page.getByRole("link", { name: "신청하기" }).click();
    await page.waitForURL(/\/cart$/);
    await page.locator(".cart-line").first().waitFor();
    const remove = page
      .getByRole("button", { name: /장바구니에서 빼기/ })
      .first();
    const box = await remove.boundingBox();
    assert.ok(box && box.height >= 40, `remove target ${box?.height}px`);
    console.log("PASS cart remove touch target");
    await context.close();
  }

  // 20-3) 신청 취소 확인 모달도 danger다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, MEMBER);
    await page.goto(new URL("my/rentals", base).href);
    const row = page
      .locator(".reservation-row")
      .filter({ hasText: "승인 대기" })
      .first();
    await row.waitFor();
    await row.getByRole("button", { name: "신청 취소", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "그대로 두기", exact: true }).waitFor();
    assert.ok(
      (await dialog
        .getByRole("button", { name: "신청 취소", exact: true })
        .getAttribute("class"))
        ?.includes("bg-danger"),
      "취소 확인은 danger 버튼이어야 한다",
    );
    console.log("PASS rental cancel danger confirm");
    await context.close();
  }

  // 20-4) 관리자 전체 선택 라벨이 현재 목록 범위임을 말한다.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await mockApi(page, ADMIN);
    await page.goto(new URL("admin/reservations", base).href);
    await page.locator(".reservation-row").first().waitFor();
    await page.getByText("현재 목록 전체 선택", { exact: true }).waitFor();
    console.log("PASS admin select-all label");
    await context.close();
  }

  // 18) 주요 화면에 axe critical/serious 접근성 위반이 없다.
  {
    for (const [label, path, user, ready] of [
      ["홈", "/", MEMBER, ".item-card"],
      ["물품 상세", "items/101", MEMBER, "h1"],
      ["대여 내역", "my/rentals", MEMBER, ".reservation-row"],
      ["장바구니", "cart", MEMBER, "h1"],
      ["로그인", "login", null, "text=Google로 계속하기"],
      ["대여 관리", "admin/reservations", ADMIN, ".reservation-row"],
    ]) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      await mockApi(page, user);
      await page.goto(new URL(path, base).href);
      await page.locator(ready).first().waitFor();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      const blocking = results.violations.filter(
        (violation) =>
          violation.impact === "critical" || violation.impact === "serious",
      );
      assert.deepEqual(
        blocking.map(
          (violation) =>
            `${violation.id} (${violation.impact}) ${violation.nodes.length}건 — ${violation.help} [${violation.nodes
              .map((node) => node.target.join(" "))
              .join(" | ")}]`,
        ),
        [],
        `${label} 접근성 위반`,
      );
      console.log(`PASS axe ${label}`);
      await context.close();
    }
  }

  await writeFile(path.join(screenshotDir, ".gitkeep"), "");
} finally {
  await browser?.close();
  await server.close();
}
