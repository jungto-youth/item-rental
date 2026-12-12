// 신청 폼의 임시 초안 — 세션(탭) 동안만 유지하고, 서버에 접수된 신청과는 분리한다.
//
// 사용자가 다른 물품을 잠깐 확인하거나 뒤로 가기를 눌러도 메모·수량·반납일을
// 다시 입력하지 않게 한다. 저장 값은 사용자가 고칠 수 있는 문자열이므로 읽을 때
// 모양을 다시 검증한다. 계정 id를 키에 넣어 계정이 바뀌면 섞이지 않는다.
export type DraftScope = "cart" | `item:${number}`;
export type RentalDraft = { memo: string; dueDate: string; qty?: number };

const PREFIX = "item-rental:draft:v1:";

const storageKey = (userId: string, scope: DraftScope) =>
  `${PREFIX}${userId}:${scope}`;

export function readDraft(
  userId: string,
  scope: DraftScope,
): RentalDraft | null {
  try {
    const raw = sessionStorage.getItem(storageKey(userId, scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as {
      memo?: unknown;
      dueDate?: unknown;
      qty?: unknown;
    };
    if (typeof value.dueDate !== "string") return null;
    const draft: RentalDraft = {
      memo: typeof value.memo === "string" ? value.memo.slice(0, 500) : "",
      dueDate: value.dueDate,
    };
    if (
      typeof value.qty === "number" &&
      Number.isInteger(value.qty) &&
      value.qty > 0
    ) {
      draft.qty = value.qty;
    }
    return draft;
  } catch {
    // 저장소를 못 읽어도 폼은 기본값으로 동작해야 한다.
    return null;
  }
}

export function writeDraft(
  userId: string,
  scope: DraftScope,
  draft: RentalDraft,
) {
  try {
    sessionStorage.setItem(
      storageKey(userId, scope),
      JSON.stringify({
        memo: draft.memo.slice(0, 500),
        dueDate: draft.dueDate,
        qty: draft.qty,
      }),
    );
  } catch {
    // 저장 공간이 없거나 막혀도 이번 세션의 입력은 유지한다.
  }
}

export function removeDraft(userId: string, scope: DraftScope) {
  try {
    sessionStorage.removeItem(storageKey(userId, scope));
  } catch {
    // 무시 — 남은 초안은 다음 복원 시 범위 검증을 거친다.
  }
}
