// 확인 모달 상태 — JSX 없이 두어 단위 테스트가 가능하다.
// 새 요청이 들어오면 이전 요청은 false 로 확정한다 — Promise 가 영원히 매달리지 않게.
import { createSignal } from "solid-js";

export type Options = {
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

export type ConfirmRequest = Options & {
  message: string;
  resolve: (value: boolean) => void;
};

const [request, setRequest] = createSignal<ConfirmRequest | null>(null);
let active: ConfirmRequest | null = null;

export function confirmRequest() {
  return request;
}

export function confirmDialog(
  message: string,
  opts: Options = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    // 겹친 요청 — 이전 호출자는 취소로 확정하고 새 요청만 화면에 띄운다.
    active?.resolve(false);
    const req: ConfirmRequest = { message, ...opts, resolve };
    active = req;
    setRequest(req);
  });
}

export function resolveConfirm(value: boolean) {
  const req = active;
  if (!req) return;
  active = null;
  setRequest(null);
  req.resolve(value);
}
