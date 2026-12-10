import { Hono } from "hono";
import type { Bindings, Variables } from "../../types";
import type { AdminInquiryListResponse } from "../../../../shared/api-types";
import { getDb, type Sql } from "../../db";
import { requireAdmin } from "../../middleware/auth";
import { pageParams } from "../page";
import {
  answerInquiry,
  listInquiriesForAdmin,
  countInquiriesByStatus,
} from "../../services/inquiries.service";

const ANSWER_MAX = 2_000;

// 문의 관리 — 관리자 전용. 목록·답변 등록/수정.
export const adminInquiriesRoute = new Hono<{
  Bindings: Bindings;
  Variables: Variables;
}>();

adminInquiriesRoute.use("*", requireAdmin);

adminInquiriesRoute.get("/", async (c) => {
  const db: Sql = getDb(c.env);
  const statusRaw = c.req.query("status");
  const status =
    statusRaw === "open" || statusRaw === "answered" ? statusRaw : null;
  const q = (c.req.query("q") ?? "").trim();
  if (q.length > 100) return c.json({ error: "query_too_long" }, 400);
  const { limit, offset } = pageParams(c.req.query("limit"), c.req.query("offset"), 30);
  const rows = await listInquiriesForAdmin(db, {
    status,
    q,
    limit: limit + 1,
    offset,
  });
  const hasMore = rows.length > limit;
  const counts = await countInquiriesByStatus(db, q);
  const body: AdminInquiryListResponse = {
    inquiries: rows.slice(0, limit),
    hasMore,
    counts,
  };
  return c.json(body);
});

adminInquiriesRoute.put("/:id/answer", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: "bad_id" }, 400);
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const answer = typeof body.answer === "string" ? body.answer.trim() : "";
  if (!answer || answer.length > ANSWER_MAX) {
    return c.json({ error: "bad_answer" }, 400);
  }

  const db: Sql = getDb(c.env);
  const result = await answerInquiry(db, id, answer, c.get("user")!.id);
  if ("error" in result) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});
