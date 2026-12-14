// 검색어 토큰 분해 — 서버(search.service.ts)와 같은 규칙이다: 공백으로 나누고 빈 토큰은 버린다.
// 서버는 MAX_SEARCH_TOKENS 를 넘는 토큰을 조용히 무시하므로, 넘겼다는 사실을 화면이 알린다.
import { MAX_SEARCH_TOKENS } from "../../../shared/search";

export function searchTokens(q: string): string[] {
  return q.trim().split(/\s+/).filter(Boolean);
}

export function exceedsSearchTokenLimit(q: string): boolean {
  return searchTokens(q).length > MAX_SEARCH_TOKENS;
}

// 상한을 넘겼을 때 화면에 띄우는 문구 — 어디서나 같은 문장을 쓰도록 여기서 만든다
export const SEARCH_TOKEN_LIMIT_NOTICE =
  `검색어는 최대 ${MAX_SEARCH_TOKENS}개 단어까지 반영됩니다 — 뒤쪽 단어는 무시됩니다.`;
