// 목록 라우트 공용 페이지 파라미터 — limit/offset 을 정수로 한정한다.
// 서비스는 limit+1 을 받아 hasMore 를 계산하고, 응답에는 limit 개만 내린다.
export function pageParams(
  limitRaw: string | undefined,
  offsetRaw: string | undefined,
  dflt = 20,
  max = 100,
): { limit: number; offset: number } {
  const limitNum = Number(limitRaw);
  const offsetNum = Number(offsetRaw);
  const limit = Number.isFinite(limitNum)
    ? Math.min(Math.max(Math.trunc(limitNum), 1), max)
    : dflt;
  const offset = Number.isFinite(offsetNum)
    ? Math.min(Math.max(Math.trunc(offsetNum), 0), 100_000)
    : 0;
  return { limit, offset };
}
