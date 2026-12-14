// 검색어 한도 — 서버와 화면이 같은 값을 쓴다.
// 토큰 상한을 넘긴 단어는 조용히 무시되므로 화면이 그 사실을 안내한다.
export const MAX_SEARCH_TOKENS = 5;
// 길이 상한을 넘으면 라우트가 400(query_too_long)으로 거절한다.
export const MAX_SEARCH_QUERY_LENGTH = 512;
