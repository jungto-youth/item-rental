// 검색어 토큰 안내 — 서버는 상한을 넘는 단어를 조용히 무시하므로 화면이 알려야 한다.
// 상한과 분해 규칙은 서버(search.service.ts)와 같은 shared 모듈을 쓴다.
import { test, expect } from "vitest";
import {
  exceedsSearchTokenLimit,
  SEARCH_TOKEN_LIMIT_NOTICE,
  searchTokens,
} from "./search-query.ts";

test("공백으로 나눈 단어를 센다", () => {
  expect(searchTokens("텐트  대형")).toEqual(["텐트", "대형"]);
});

test("앞뒤 공백과 빈 문자열은 단어로 세지 않는다", () => {
  expect(searchTokens("   ")).toEqual([]);
  expect(searchTokens("  텐트  의자  ")).toEqual(["텐트", "의자"]);
});

test("상한(5개)까지는 안내하지 않고 6개째부터 안내한다", () => {
  expect(exceedsSearchTokenLimit("가 나 다 라 마")).toBe(false);
  expect(exceedsSearchTokenLimit("가 나 다 라 마 바")).toBe(true);
});

test("안내 문구는 상한 값을 그대로 담는다", () => {
  expect(SEARCH_TOKEN_LIMIT_NOTICE).toContain("최대 5개 단어");
});
