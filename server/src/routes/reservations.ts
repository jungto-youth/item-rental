import { Hono } from "hono";
import type { Bindings, Variables } from "../types";
import { runInBackground } from "../background";
import { getDb, type Sql } from "../db";
import { getItemName } from "../services/items.service";
import { pageParams } from "./page";
import { requireAuth } from "../middleware/auth";
import { validatePhotoFile } from "../photo-upload";
import { MAX_RETURN_PHOTOS } from "../../../shared/photo-limits";
import { isAffiliationValid } from "../../../shared/affiliation";
import {
  defaultDueDateKst,
  dueAtFromKstDate,
  isDueDateInRange,
  isIsoDate,
} from "../../../shared/rental-period";
import {
  createReservation,
  getMyReservations,
  getReservationNotice,
  cancelReservation,
  cancelReservationGroup,
  normalizeReturnNote,
  returnReservationByMember,
  type CreateReservationParams,
} from "../services/reservations.service";
import type {
  CartReservationItem,
  CartReservationResult,
  MyReservationListResponse,
} from "../../../shared/api-types";
import { MAX_CART_LINES } from "../../../shared/cart";
import {
  addReturnPhoto,
  deleteReservationPhotos,
  deleteReturnPhoto,
} from "../services/reservation-photos.service";
import {
  isTelegramConfigured,
  notifyReservationCreated,
  notifyReservationCreatedBatch,
  notifyReservationReturned,
  type ReservationCreatedNotice,
} from "../services/telegram.service";

// ===== 대여 라우트 =====
// 대여/내 대여/취소/반납 (로그인 회원 전용 — 승인 단계 없음)
// 관리자 전용 /api/admin/reservations 에는 반납만 있다 — 회원도 같은 일을 할 수 있으므로
// 여기에도 반납을 둔다. 두 경로의 차이는 admin_id 기록 여부뿐이다 (service 주석 참고)
export const reservationsRoute = new Hono<{
  Bindings: Bindings;
  Variables: Variables;
}>();

// 로그인 필수 — requireAuth가 세션 사용자를 조회해 c.set("user") ()
// 1e622e3이 requireApproved 삭제 시 함께 지워 /api/reservations/* 가 500 을 냈던 줄 복원
reservationsRoute.use("*", requireAuth);

// 알림에 필요한 물품 이름 — 응답 경로에서 읽지 않고 백그라운드에서 조회한다.
// SQL 은 items.service 가 소유한다.
async function loadItemName(db: Sql, itemId: number): Promise<string> {
  return (await getItemName(db, itemId)) ?? `물품 #${itemId}`;
}

// 신청 — 가용 검사는 reservations.service.createReservation에 위임
// 동시 신청에도 이중 대여 불가 (D1 batch 원자 가드 + 대여 중 수량 검사)
reservationsRoute.post("/", async (c) => {
  const user = c.get("user")!;

  // 수령·반납 연락용 — 미등록 회원은 프로필 입력으로 유도 ()
  if (!user.phone) return c.json({ error: "phone_required" }, 400);
  // 지부·지회·모둠도 필수 — 화면 가드를 우회한 직접 호출을 서버에서 막는다.
  if (!isAffiliationValid(user.affiliation))
    return c.json({ error: "affiliation_required" }, 400);

  const body = (await c.req.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  const itemId = Number(body.item_id);
  if (!Number.isInteger(itemId)) return c.json({ error: "bad_id" }, 400);

  // 메모는 필수다 (B-07). 공백만 있는 값은 빈 값으로 본다. 기존 이력은 소급하지 않는다.
  const memoRaw = typeof body.memo === "string" ? body.memo.trim() : "";
  if (!memoRaw) return c.json({ error: "memo_required" }, 400);
  const memo = memoRaw.slice(0, 500);

  // 반납 예정일 (B-06) — KST 달력 날짜. 생략하면 기본 1일 뒤, 내일~30일만 허용.
  const dueDateRaw = typeof body.due_date === "string" ? body.due_date.trim() : "";
  const dueDate = dueDateRaw || defaultDueDateKst();
  if (!isIsoDate(dueDate)) return c.json({ error: "bad_due_date" }, 400);
  if (!isDueDateInRange(dueDate)) {
    return c.json({ error: "due_date_out_of_range" }, 400);
  }
  const dueAt = dueAtFromKstDate(dueDate);
  if (!dueAt) return c.json({ error: "bad_due_date" }, 400);

  // 부분 대여 수량 — 한 대여가 여러 개를 점유한다. 미지정은 1개.
  const qty = body.qty === undefined ? 1 : Number(body.qty);
  if (!Number.isInteger(qty) || qty < 1)
    return c.json({ error: "bad_qty" }, 400);

  const db: Sql = getDb(c.env);
  const params: CreateReservationParams = {
    itemId,
    memberId: user.id,
    memo,
    qty,
    dueAt,
  };

  // 가용성 검사 + 대여 생성 (가드 INSERT 원자 검사 포함)
  const result = await createReservation(db, params);

  if ("ok" in result) {
    // 관리자 알림 — 실패해도 응답에는 영향이 없다 (B-09 1단계)
    if (isTelegramConfigured(c.env)) {
      const pendingQty = result.segments
        .filter((segment) => segment.status === "pending")
        .reduce((sum, segment) => sum + segment.qty, 0);
      const reservedQty = result.segments
        .filter((segment) => segment.status === "reserved")
        .reduce((sum, segment) => sum + segment.qty, 0);
      runInBackground(c, async () => {
        const itemName = await loadItemName(db, itemId);
        await notifyReservationCreated(c.env, {
          itemName,
          qty,
          pendingQty,
          reservedQty,
          dueAt,
          memberName: user.name,
          memberPhone: user.phone,
        });
      });
    }
    return c.json(
      { group_id: result.group_id, segments: result.segments },
      201,
    );
  }

  // 에러 처리
  if (result.error === "item_not_active")
    return c.json({ error: "item_not_active" }, 409);
  if (result.error === "too_many")
    return c.json({ error: "too_many", rentable: result.rentable }, 400);
  if (result.error === "queue_full")
    return c.json(
      { error: "queue_full", max_request: result.max_request },
      409,
    );
  if (result.error === "no_availability")
    return c.json({ error: "no_availability" }, 409);
  if (result.error === "not_found") return c.json({ error: "not_found" }, 404);

  return c.json({ error: "internal" }, 500);
});

// ===== 장바구니 묶음 신청 =====
// 여러 물품을 한 번에 신청한다. 물품별 신청은 위 단건 경로와 같은 createReservation 을
// 쓰므로 재고·원자 가드·pending/reserved 분해 규칙이 그대로 적용된다. 항목마다 결과를
// 나눠 돌려주고, 한 물품이 실패해도 이미 성공한 물품은 유지한다 — 재고는 물품별로
// 독립이고, 장바구니는 '신청 전체'가 아니라 '물품별 신청의 묶음'이기 때문이다.
reservationsRoute.post("/batch", async (c) => {
  const user = c.get("user")!;

  // 단건과 같은 프로필 가드 — 화면을 우회한 직접 호출도 서버에서 막는다.
  if (!user.phone) return c.json({ error: "phone_required" }, 400);
  if (!isAffiliationValid(user.affiliation))
    return c.json({ error: "affiliation_required" }, 400);

  const body = (await c.req.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  // 물품 목록 검증 — 화면이 보내는 모양을 그대로 믿지 않는다.
  const rawItems = body.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return c.json({ error: "empty_cart" }, 400);
  }
  if (rawItems.length > MAX_CART_LINES) {
    return c.json({ error: "too_many_items", max_items: MAX_CART_LINES }, 400);
  }

  const items: CartReservationItem[] = [];
  const seen = new Set<number>();
  for (const raw of rawItems) {
    const entry = (raw ?? {}) as Record<string, unknown>;
    const itemId = Number(entry.item_id);
    if (!Number.isInteger(itemId) || itemId < 1) {
      return c.json({ error: "bad_id" }, 400);
    }
    const qty = entry.qty === undefined ? 1 : Number(entry.qty);
    if (!Number.isInteger(qty) || qty < 1) {
      return c.json({ error: "bad_qty" }, 400);
    }
    // 같은 물품을 두 줄로 담으면 한 줄로 합칠지 화면마다 달라진다 — 서버는 거절한다.
    if (seen.has(itemId)) return c.json({ error: "duplicate_item" }, 400);
    seen.add(itemId);
    items.push({ item_id: itemId, qty });
  }

  // 메모·반납 예정일은 묶음 전체에 하나 — 단건과 같은 규칙이다.
  const memoRaw = typeof body.memo === "string" ? body.memo.trim() : "";
  if (!memoRaw) return c.json({ error: "memo_required" }, 400);
  const memo = memoRaw.slice(0, 500);

  const dueDateRaw =
    typeof body.due_date === "string" ? body.due_date.trim() : "";
  const dueDate = dueDateRaw || defaultDueDateKst();
  if (!isIsoDate(dueDate)) return c.json({ error: "bad_due_date" }, 400);
  if (!isDueDateInRange(dueDate)) {
    return c.json({ error: "due_date_out_of_range" }, 400);
  }
  const dueAt = dueAtFromKstDate(dueDate);
  if (!dueAt) return c.json({ error: "bad_due_date" }, 400);

  const db: Sql = getDb(c.env);
  const results: CartReservationResult[] = [];

  // 순차 처리 — D1 은 한 연결에서 직렬화되고, 항목 순서대로 결과를 돌려주면
  // 화면이 실패 줄을 그대로 매칭할 수 있다.
  for (const line of items) {
    const result = await createReservation(db, {
      itemId: line.item_id,
      memberId: user.id,
      memo,
      qty: line.qty,
      dueAt,
    });

    if ("ok" in result) {
      results.push({
        item_id: line.item_id,
        ok: true,
        group_id: result.group_id,
        segments: result.segments,
      });
    } else if (result.error === "too_many") {
      results.push({
        item_id: line.item_id,
        ok: false,
        error: result.error,
        rentable: result.rentable,
      });
    } else if (result.error === "queue_full") {
      results.push({
        item_id: line.item_id,
        ok: false,
        error: result.error,
        rentable: result.rentable,
        max_request: result.max_request,
      });
    } else {
      results.push({
        item_id: line.item_id,
        ok: false,
        error: result.error,
      });
    }
  }

  const succeeded = results.filter((result) => result.ok);

  // 관리자 알림 — 건별 메시지 대신 묶음 1건. 실패해도 응답에는 영향이 없다.
  if (succeeded.length > 0 && isTelegramConfigured(c.env)) {
    const qtyById = new Map(items.map((line) => [line.item_id, line.qty]));
    runInBackground(c, async () => {
      const notices: ReservationCreatedNotice[] = [];
      for (const result of succeeded) {
        if (!result.ok) continue;
        const itemName = await loadItemName(db, result.item_id);
        notices.push({
          itemName,
          qty: qtyById.get(result.item_id) ?? 1,
          pendingQty: result.segments
            .filter((segment) => segment.status === "pending")
            .reduce((sum, segment) => sum + segment.qty, 0),
          reservedQty: result.segments
            .filter((segment) => segment.status === "reserved")
            .reduce((sum, segment) => sum + segment.qty, 0),
          dueAt,
          memberName: user.name,
          memberPhone: user.phone,
        });
      }
      await notifyReservationCreatedBatch(c.env, notices);
    });
  }

  // 하나라도 접수됐으면 201, 전부 실패면 200 — 본문의 항목별 결과가 실제 계약이다.
  return c.json({ results }, succeeded.length > 0 ? 201 : 200);
});

// 내 대여 현황·이력  — member_id = 세션 사용자 필수
reservationsRoute.get("/mine", async (c) => {
  const user = c.get("user")!;
  const db: Sql = getDb(c.env);
  const scopeRaw = c.req.query("scope");
  if (scopeRaw && !["all", "active", "history"].includes(scopeRaw)) {
    return c.json({ error: "bad_scope" }, 400);
  }
  const scope = (scopeRaw ?? "all") as "all" | "active" | "history";
  const { limit, offset } = pageParams(c.req.query("limit"), c.req.query("offset"), 30);
  const rows = await getMyReservations(db, user.id, {
    scope,
    limit: scope === "active" ? undefined : limit + 1,
    offset,
  });
  const hasMore = scope === "active" ? false : rows.length > limit;
  const body: MyReservationListResponse = {
    reservations: scope === "active" ? rows : rows.slice(0, limit),
    hasMore,
  };
  return c.json(body);
});

// 대여 취소 — 회원은 pending/reserved 만. rented 는 관리자 취소 경로를 쓴다.
reservationsRoute.post("/:id/cancel", async (c) => {
  const user = c.get("user")!;
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "bad_id" }, 400);

  const db: Sql = getDb(c.env);
  const result = await cancelReservation(db, id, user.id);

  if ("ok" in result) {
    // 반납 확인 모달에서 올린 사진이 남아 있을 수 있다 — 취소는 이미 성공했으므로
    // 정리 실패가 응답을 바꾸지 않게 여기서 삼킨다.
    try {
      await deleteReservationPhotos(db, c.env, id);
    } catch (err) {
      console.error(`반납 사진 정리 실패 (reservation ${id})`, err);
    }
    return c.json({ ok: true });
  }
  // 없음/타인 건 → not_found, 종료 상태 → bad_status
  if (result.error === "bad_status")
    return c.json({ error: "bad_status" }, 409);
  return c.json({ error: "not_found" }, 404);
});

// 그룹 취소 — 한 신청이 pending/reserved 두 행으로 나뉜 경우 함께 취소한다.
// 이미 rented 가 된 행은 건드리지 않는다(개별 취소·반납으로 처리).
reservationsRoute.post("/groups/:groupId/cancel", async (c) => {
  const user = c.get("user")!;
  const groupId = c.req.param("groupId");
  if (!groupId) return c.json({ error: "bad_id" }, 400);

  const db: Sql = getDb(c.env);
  const result = await cancelReservationGroup(db, groupId, user.id);

  if ("ok" in result) return c.json({ ok: true });
  if (result.error === "bad_status")
    return c.json({ error: "bad_status" }, 409);
  return c.json({ error: "not_found" }, 404);
});

// 반납 — 회원이 물품을 돌려주고 직접 처리한다 (). 본인 + 대여 중(rented)만.
// 관리자에게 물어보지 않아도 되게 하되, admin_id 는 비워 두어 관리자 목록이
// '회원이 직접 반납'을 구분해 볼 수 있게 한다
reservationsRoute.post("/:id/return", async (c) => {
  const user = c.get("user")!;
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "bad_id" }, 400);

  const db: Sql = getDb(c.env);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const note = normalizeReturnNote(body.note);
  const result = await returnReservationByMember(db, id, user.id, note);

  if ("ok" in result) {
    // 관리자 알림 — 회원이 직접 반납했음을 알린다 (B-09 1단계)
    if (isTelegramConfigured(c.env)) {
      runInBackground(c, async () => {
        const notice = await getReservationNotice(db, id);
        if (!notice) return;
        await notifyReservationReturned(c.env, {
          itemName: notice.itemName,
          qty: notice.qty,
          memberName: notice.memberName,
          memberPhone: notice.memberPhone,
          note: notice.returnNote ?? note,
          byMember: true,
        });
      });
    }
    return c.json({ ok: true });
  }
  if (result.error === "bad_status")
    return c.json({ error: "bad_status" }, 409);
  return c.json({ error: "not_found" }, 404);
});

// ===== 반납 상태 사진 =====
// 반납 확인 모달에서 올린다 — 본인 + 대여 중(rented)인 건만. 반납은 사진이 없어도
// 가능하며, 사진은 상태·재고 전이에 영향을 주지 않는다. 최대 장수·중복 업로드 가드는
// reservation-photos.service 가 맡는다.
reservationsRoute.post("/:id/photos", async (c) => {
  const user = c.get("user")!;
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "bad_id" }, 400);

  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "multipart_required" }, 400);
  const file = form.get("file") as unknown;
  if (!(file instanceof File)) return c.json({ error: "file 필드 필요" }, 400);
  const checked = await validatePhotoFile(file);
  if (!checked.ok) return c.json({ error: checked.error }, checked.status);

  const db: Sql = getDb(c.env);
  const result = await addReturnPhoto(db, c.env, {
    reservationId: id,
    actor: { id: user.id, role: "member" },
    file,
    ext: checked.ext,
  });

  if ("ok" in result) return c.json({ id: result.id, url: result.url }, 201);
  if (result.error === "too_many") {
    return c.json({ error: `사진은 최대 ${MAX_RETURN_PHOTOS}장` }, 409);
  }
  if (result.error === "bad_status") {
    return c.json({ error: "bad_status" }, 409);
  }
  return c.json({ error: "not_found" }, 404);
});

// 반납 사진 삭제 — 반납 전(대여 중)에만. 반납 후에는 이력의 증빙이라 회원이 지우지 않는다.
reservationsRoute.delete("/:id/photos/:photoId", async (c) => {
  const user = c.get("user")!;
  const id = Number(c.req.param("id"));
  const photoId = Number(c.req.param("photoId"));
  if (!Number.isInteger(id) || !Number.isInteger(photoId)) {
    return c.json({ error: "bad_id" }, 400);
  }

  const db: Sql = getDb(c.env);
  const ok = await deleteReturnPhoto(db, c.env, {
    reservationId: id,
    photoId,
    actor: { id: user.id, role: "member" },
  });
  if (!ok) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});
