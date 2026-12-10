// 공유 타입 — Hono 앱 전역 바인딩/변수
// API 응답 계약(Role·SessionUser 등)은 shared/api-types.ts 가 소유한다 — web 과 같은 정의.
import type { Role, SessionUser } from "../../shared/api-types";
import type { Context } from "hono";
export type { Role, SessionUser };

export type Bindings = {
  // D1 (SQLite) — PLAN_D1_이관.md (Neon 이관 완료, Phase 6.5)
  DB: D1Database;
  // Auth.js — 배포: `wrangler secret put` / 로컬: .dev.vars
  AUTH_SECRET: string;
  AUTH_GOOGLE_ID: string;
  AUTH_GOOGLE_SECRET: string;
  // @jungto.org 외 로그인을 허용하는 예외 이메일 (콤마 구분, 선택) — 운영진 개인 계정 등
  AUTH_ALLOWED_EMAILS?: string;
  PHOTOS: R2Bucket;
  // Workers AI — 물품 임베딩 생성 (의미 검색)
  AI: Ai;
  // 텔레그램 알림 (선택) — 관리자 단체방. 둘 중 하나라도 없으면 알림을 끈다.
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
};

// 미들웨어가 세팅하는 세션 사용자 — shared/api-types.ts 와 같은 정의.

export type Variables = {
  user: SessionUser | null;
  sessionUserResolver?: (c: Context<{ Bindings: Bindings; Variables: Variables }>) => Promise<SessionUser | null>;
};
