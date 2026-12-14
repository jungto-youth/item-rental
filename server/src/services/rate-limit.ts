// 고정 창(fixed window) 레이트 리밋 — 검색처럼 비용이 드는 엔드포인트의 1차 방어.
//
// 상태는 isolate 메모리에 둔다. Worker isolate 는 무상태로 재활용되므로 이 카운터는
// 정확한 계정당 쿼터가 아니라 **비용 폭주를 잡는 상한**이다(재활용되면 한도가 풀릴 뿐,
// 요청이 더 막히지는 않는다 — fail-open). 정확한 전역 제한이 필요해지면 이 인터페이스
// 뒤를 D1·Durable Object 같은 공유 저장소로 바꾼다(호출부는 그대로).
//
// 창은 시각을 windowMs 로 나눈 경계에 맞춘다(60초 창이면 매 분 00초에 초기화).
// 남은 시간을 retryAfterSec 로 돌려주므로 막힌 쪽은 언제 다시 시도할지 알 수 있다.
export type RateLimitDecision =
  | { ok: true }
  | { ok: false; retryAfterSec: number };

export type RateLimiter = {
  hit(key: string): RateLimitDecision;
  // 현재 추적 중인 키 수 — 메모리 상한이 지켜지는지 확인하는 진단용
  size(): number;
};

type Options = {
  // 창 하나에서 허용할 요청 수
  limit: number;
  windowMs: number;
  // 추적할 키 상한. 넘으면 창이 지난 키부터 정리하고, 그래도 넘으면 오래된 키를 버린다.
  maxKeys?: number;
  // 테스트에서 시간을 주입하기 위한 훅
  now?: () => number;
};

export function createRateLimiter(opts: Options): RateLimiter {
  const { limit, windowMs, maxKeys = 1000, now = Date.now } = opts;
  const hits = new Map<string, { win: number; n: number }>();

  const prune = (win: number) => {
    for (const [key, hit] of hits) if (hit.win !== win) hits.delete(key);
    // 그래도 가득 차면 삽입 순서(Map 은 삽입 순서 유지)가 가장 오래된 키부터 버린다.
    // 제한은 fail-open 이므로 버려진 키는 다음 요청부터 새 창으로 다시 센다.
    while (hits.size >= maxKeys) {
      const oldest = hits.keys().next();
      if (oldest.done) break;
      hits.delete(oldest.value);
    }
  };

  return {
    hit(key) {
      const t = now();
      const win = Math.floor(t / windowMs) * windowMs;
      const hit = hits.get(key);
      if (!hit || hit.win !== win) {
        if (hits.size >= maxKeys) prune(win);
        hits.set(key, { win, n: 1 });
        return { ok: true };
      }
      hit.n += 1;
      if (hit.n <= limit) return { ok: true };
      return {
        ok: false,
        retryAfterSec: Math.max(1, Math.ceil((win + windowMs - t) / 1000)),
      };
    },
    size: () => hits.size,
  };
}
