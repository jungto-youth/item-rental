// 사용자 문구 매핑 — 기계용 코드가 화면에 새지 않는지 검증한다.
import { test, expect } from "vitest";
import { ApiError } from "./client.ts";
import { errorText } from "./error-text.ts";

test("네트워크 오류는 연결 상태를 안내한다", () => {
  expect(errorText(new ApiError(0, "API 0"))).toContain("네트워크");
});

test("5xx 는 서버 오류로 안내하고 원본 코드를 노출하지 않는다", () => {
  const text = errorText(new ApiError(500, "API 500 — internal", "internal"), "목록을 불러오지 못했습니다");
  expect(text).toContain("서버");
  expect(text).not.toContain("500");
  expect(text).not.toContain("internal");
});

test("알려진 코드는 한국어 문구로 바꾼다", () => {
  expect(errorText(new ApiError(409, "API 409 — bad_status", "bad_status"))).toContain(
    "이미 처리된",
  );
  expect(errorText(new ApiError(409, "API 409 — last_admin", "last_admin"))).toContain(
    "마지막 관리자",
  );
});

test("한국어로 내려온 서버 오류는 그대로 쓴다", () => {
  expect(errorText(new ApiError(409, "사진은 최대 3장", "사진은 최대 3장"))).toBe(
    "사진은 최대 3장",
  );
});

test("알 수 없는 코드는 화면이 준 기본 문구로 대체한다", () => {
  expect(
    errorText(new ApiError(400, "API 400 — something_new", "something_new"), "대여 목록을 불러오지 못했습니다"),
  ).toBe("대여 목록을 불러오지 못했습니다");
});

test("API 오류가 아닌 예외 메시지는 유지한다", () => {
  expect(errorText(new Error("이미지 처리에 실패했습니다"), "실패")).toBe(
    "이미지 처리에 실패했습니다",
  );
});
