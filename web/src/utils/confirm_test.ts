// 확인 모달 동시 호출 — 새 요청이 오면 이전 Promise 가 영원히 매달리지 않아야 한다.
import { test, expect } from "vitest";
import { confirmDialog } from "./confirm.ts";

test("a second confirmation cancels the pending one", async () => {
  const first = confirmDialog("첫 번째 확인");
  const second = confirmDialog("두 번째 확인");

  // 이전 요청은 취소(false)로 확정된다 — 호출자가 계속 기다리지 않는다.
  await expect(first).resolves.toBe(false);

  // 새 요청은 사용자가 답할 때까지 살아 있다. 다음 요청이 오면 그것도 false 로 정리된다.
  const third = confirmDialog("세 번째 확인");
  await expect(second).resolves.toBe(false);
  void third;
});
