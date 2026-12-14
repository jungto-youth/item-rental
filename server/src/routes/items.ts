import { Hono } from "hono";
import type { Bindings, Variables } from "../types";
import { getDb, type Sql } from "../db";
import { requireAuth } from "../middleware/auth";
import {
  searchHybrid,
  listItems,
  type ItemState,
} from "../services/search.service";
import { getItemDetail } from "../services/items.service";
import { createRateLimiter } from "../services/rate-limit";
import { availabilityBadgeOf } from "../../../shared/stock";
import { MAX_SEARCH_QUERY_LENGTH } from "../../../shared/search";
import type { ItemListResponse, ItemSearchResponse } from "../../../shared/api-types";

// GET /api/items, /api/items/:id (활성 회원 전용)
export const itemsRoute = new Hono<{
  Bindings: Bindings;
  Variables: Variables;
}>();
itemsRoute.use("*", requireAuth);

// 쿼리 파라미터 클램프 — LIMIT/OFFSET 을 SQL 에 그대로 넣기 전에 정수로 한정한다
function clampInt(
  raw: string | undefined,
  dflt: number,
  min: number,
  max: number,
): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

// 상태 탭 파라미터 — 검색과 탐색이 같은 해석을 쓴다. 모르는 값은 전체(null)로 본다.
const ITEM_STATES: readonly string[] = ["rented", "available", "reserved", "repair"];
function parseState(raw: string | undefined): ItemState | null {
  return raw && ITEM_STATES.includes(raw) ? (raw as ItemState) : null;
}

// 검색 레이트 리밋 — 의미 검색은 Workers AI 를 부르므로 로테이션
// 쿼리로 무료 한도를 태우는 걸 막는다. 회원 한도(개인 남용)와 IP 한도(같은 네트워크의
// 전체 폭주)를 따로 센다 — IP 하나로만 세면 교실·동아리처럼 같은 회선을 쓰는 회원들이
// 서로의 한도를 잡아먹는다. 어느 한쪽이라도 넘으면 429 + Retry-After.
// 상태는 isolate 로컬이라 정확한 계정당 쿼터가 아니라 비용 상한이다(rate-limit.ts 참고).
const SEARCH_MEMBER_LIMIT = createRateLimiter({ limit: 30, windowMs: 60_000 });
const SEARCH_IP_LIMIT = createRateLimiter({ limit: 120, windowMs: 60_000 });

// 요청 하나를 두 한도로 확인하고, 먼저 걸린 쪽의 재시도 시간(초)을 돌려준다.
// 회원 한도에 걸린 요청은 비용이 들지 않으므로 IP 카운터에 넣지 않는다 — 넣으면
// 한 사람이 두들겨서 같은 네트워크의 다른 회원까지 함께 막힌다.
function searchThrottled(userId: string, ip: string): number | null {
  const member = SEARCH_MEMBER_LIMIT.hit(userId);
  if (!member.ok) return member.retryAfterSec;
  const network = SEARCH_IP_LIMIT.hit(ip);
  if (!network.ok) return network.retryAfterSec;
  return null;
}

// 목록 — 탐색(전체 목록 무한스크롤)과 검색(랭킹된 짧은 리스트)을 분리
// (`location` 컬럼이 실데이터로 채워졌다. 검색창 문구가 '이름·설명·위치'라고
//  안내하는데 서버가 위치를 안 봐서 안내가 거짓이었음)
itemsRoute.get("/", async (c) => {
  const db: Sql = getDb(c.env);
  const q = (c.req.query("q") ?? "").trim();
  if (q.length > MAX_SEARCH_QUERY_LENGTH) {
    return c.json({ error: "query_too_long" }, 400);
  }

  // 관리자 세션이면 행에 카테고리를 얹고 카테고리 필터를 허용한다 —
  // 일반 회원 응답은 관리 목록 통합 이전과 같은 모양을 유지한다
  const user = c.get("user")!;
  const isAdmin = user.role === "admin";

  // 상태 탭 — 검색과 탐색이 같은 축을 쓴다 (이슈 #12 §6.2)
  const state = parseState(c.req.query("state"));

  // 검색 — 키워드+의미를 RRF 로 융합한 상위 30개. 검색에는 페이지네이션이 없다:
  // 퍼지 매치의 꼬리는 노이즈라 "페이지 2"를 보여줘도 아무도 안 본다
  if (q) {
    // 회원 id + IP 이중 한도 — 먼저 걸린 쪽의 남은 창 시간을 Retry-After 로 알린다
    const retryAfter = searchThrottled(
      user.id,
      c.req.header("cf-connecting-ip") ?? "unknown",
    );
    if (retryAfter !== null) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ error: "too_many_requests" }, 429);
    }
    // 분류는 목록 행의 '분류' 칸이 쓰므로 회원 응답에도 얹는다 (이슈 #12 §6.1).
    // 태그는 민감 정보가 아니고, 행 렌더가 관리자/회원에 따라 갈리지 않게 한다.
    // state 는 후보 단계에서 적용한다 — 30개를 자른 뒤 거르면 탭 일치 물품이 사라진다.
    const { items, similar } = await searchHybrid(c.env, db, q, {
      withCategories: true,
      state,
    });
    const body: ItemSearchResponse = { items, similar };
    return c.json(body);
  }

  // 탐색 — 전체 목록을 OFFSET/LIMIT 으로 나눠 내린다 (홈 무한스크롤)
  const limit = clampInt(c.req.query("limit"), 24, 1, 60);
  const offset = clampInt(c.req.query("offset"), 0, 0, 100_000);
  // 카테고리 필터 — 관리자 전용. "none"(미지정) 또는 숫자 id 만 받고 이외는 무시
  const categoryRaw = c.req.query("category") ?? "";
  const category =
    isAdmin && (categoryRaw === "none" || /^\d+$/.test(categoryRaw)) ? categoryRaw : null;
  const { items, total, matched, summary } = await listItems(db, {
    limit,
    offset,
    state,
    category,
    // 분류 칸은 회원 목록에서도 보인다 — 행 모양을 관리자/회원이 공유한다
    withCategories: true,
  });
  const body: ItemListResponse = {
    items,
    total,
    matched,
    summary,
    // 종료 판정은 필터를 모두 적용한 수(matched)로 — total 은 state·category 와 무관하다
    hasMore: offset + items.length < matched,
  };
  return c.json(body);
});

// 상세 — 설명·수량 + 현재 대여 중 수량 (회원 정보 제외)
itemsRoute.get("/:id", async (c) => {
  const db: Sql = getDb(c.env);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "bad_id" }, 400);

  const item = await getItemDetail(db, id);
  if (!item) return c.json({ error: "not_found" }, 404);

  // 목록과 같은 기준의 가용 배지 — 상세도 같은 라벨을 쓴다. 판정은 shared/stock 단일 출처.
  // 소모품은 대여 대상이 아니라 null 을 내려 화면이 '대여 가능/대여 중' 배지를 아예 안 그리게 한다.
  const availability_badge = availabilityBadgeOf(item);

  return c.json({ item: { ...item, availability_badge } });
});
