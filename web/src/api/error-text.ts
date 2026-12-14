// API 오류 → 사용자 문구 단일 매핑.
//
// 원칙:
// - 알려진 기계용 코드는 한국어 문구로 바꾼다.
// - 알 수 없는 코드는 화면이 준 기본 문구로 대체한다 (API 500 — internal 같은 문자열 금지).
// - 서버가 이미 한국어 문구를 code 로 내려준 경우(사진 한도 등)는 그대로 쓴다.
// - 개발 중에는 원본 status/code 를 콘솔에 남겨 디버깅 정보를 보존한다.
import { ApiError } from "./client";
import { MAX_CART_LINES } from "../../../shared/cart";
import { MAX_SEARCH_QUERY_LENGTH } from "../../../shared/search";

const CODE_TEXT: Record<string, string> = {
  phone_required: "내 정보에서 연락처를 먼저 등록해 주세요.",
  affiliation_required: "내 정보에서 지부·지회·모둠을 먼저 등록해 주세요.",
  memo_required: "메모를 입력해 주세요.",
  bad_due_date: "반납 예정일을 내일부터 30일 이내로 선택해 주세요.",
  due_date_out_of_range:
    "반납 예정일을 내일부터 30일 이내로 선택해 주세요.",
  due_date_required: "반납 예정일을 다시 선택해 주세요.",
  bad_qty: "수량을 다시 확인해 주세요.",
  bad_id: "요청한 항목을 찾을 수 없습니다.",
  item_not_active: "더 이상 대여하지 않는 물품입니다.",
  too_many: "요청 수량이 보유 수량보다 많습니다.",
  queue_full: "대기열이 가득 찼습니다 — 반납 후 다시 시도해 주세요.",
  no_availability: "방금 마감되었습니다 — 반납 후 다시 시도해 주세요.",
  duplicate_item:
    "같은 물품이 두 번 담겨 있습니다 — 새로고침 후 다시 시도해 주세요.",
  empty_cart: "장바구니가 비어 있습니다.",
  too_many_items: `한 번에 최대 ${MAX_CART_LINES}종까지 신청할 수 있습니다.`,
  bad_status: "이미 처리된 상태입니다 — 새로고침 후 다시 시도해 주세요.",
  last_admin: "마지막 관리자는 해임하거나 탈퇴시킬 수 없습니다.",
  reason_required: "사유를 입력해 주세요.",
  bad_role: "역할 값이 올바르지 않습니다.",
  bad_email: "이메일 형식을 확인해 주세요.",
  duplicate: "이미 등록된 값입니다.",
  request_too_large: "업로드할 수 있는 크기를 넘었습니다.",
  query_too_long: `검색어가 너무 깁니다 — ${MAX_SEARCH_QUERY_LENGTH}자 이내로 입력해 주세요.`,
  too_many_requests: "요청이 너무 많습니다 — 잠시 후 다시 시도해 주세요.",
};

const KOREAN_TEXT = /[^\x00-\x7F]/;

export function errorText(
  error: unknown,
  fallback = "요청을 처리하지 못했습니다.",
): string {
  if (!(error instanceof ApiError)) {
    // 화면이 직접 만든 오류(이미지 처리 등)는 이미 사용자 문구다.
    return error instanceof Error && error.message ? error.message : fallback;
  }

  if (import.meta.env.DEV) {
    console.debug("[api]", error.status, error.code ?? "-", error.message);
  }

  // 서버가 한국어 문구를 code 로 내려준 경우는 그 문구가 곧 사용자 안내다.
  if (error.code && KOREAN_TEXT.test(error.code)) return error.code;

  if (error.code && CODE_TEXT[error.code]) return CODE_TEXT[error.code];

  if (error.status === 0) {
    return "네트워크에 연결할 수 없습니다 — 연결 상태를 확인해 주세요.";
  }
  if (error.status === 401) {
    return "로그인이 만료되었습니다 — 다시 로그인해 주세요.";
  }
  if (error.status === 403) return "이 작업을 할 권한이 없습니다.";
  if (error.status === 413) return "업로드할 수 있는 크기를 넘었습니다.";
  if (error.status === 429) {
    return "요청이 너무 많습니다 — 잠시 후 다시 시도해 주세요.";
  }
  if (error.status >= 500) {
    return "서버에 문제가 생겼습니다 — 잠시 후 다시 시도해 주세요.";
  }
  return fallback;
}
