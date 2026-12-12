import { Show, createEffect, createSignal } from "solid-js";
import { api, ApiError } from "../../../api/client";
import { errorText } from "../../../api/error-text";
import type { SessionUser } from "../../../context/session";
import type { Item } from "../../../types";
import { availableQty, maxRequestQty } from "../../../utils/stock";
import {
  defaultDueDateKst,
  isDueDateInRange,
} from "../../../../../shared/rental-period";
import { navigate } from "../../../router";
import { readDraft, removeDraft, writeDraft } from "../../../utils/draft";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Notice } from "../../ui/notice";
import { QuantityStepper } from "../../ui/quantity-stepper";
import { RentalPeriodPicker } from "../rental/rental-period-picker";

export function ItemRentalForm(props: {
  item: Item;
  user: SessionUser | null;
  userReady: boolean;
  onRented?: () => void;
}) {
  const [qty, setQty] = createSignal(1);
  const [memo, setMemo] = createSignal("");
  const [memoError, setMemoError] = createSignal("");
  const [dueDate, setDueDate] = createSignal(defaultDueDateKst());
  const [submittedDueDate, setSubmittedDueDate] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const [isSuccess, setIsSuccess] = createSignal(false);
  const [result, setResult] = createSignal<{ now: number; wait: number } | null>(
    null,
  );
  let memoEl: HTMLInputElement | HTMLTextAreaElement | undefined;
  let draftOwner: string | null = null;
  let draftRestored = false;

  const availableNow = () => availableQty(props.item);
  const maxRequest = () => maxRequestQty(props.item);
  // 한 신청 안에서 지금 배정되는 몫과 반납을 기다리는 몫
  const nowQty = () => Math.min(qty(), availableNow());
  const waitQty = () => Math.max(0, qty() - availableNow());
  const needsDueDate = () => nowQty() > 0;
  const submitLabel = () =>
    nowQty() > 0 && waitQty() > 0
      ? "대여 신청 + 예약"
      : waitQty() > 0
        ? "예약하기"
        : "대여하기";

  // 로그인한 회원과 물품이 정해지면 초안을 한 번 복원한다. 수량은 현재 상한,
  // 날짜는 유효 범위로 다시 검증한다 — 저장 뒤 재고·날짜가 바뀌었을 수 있다.
  createEffect(
    () => `${props.user?.id ?? ""}:${props.item.id}`,
    () => {
      const userId = props.user?.id;
      if (!userId) return;
      if (draftOwner === userId && draftRestored) return;
      draftOwner = userId;
      const saved = readDraft(userId, `item:${props.item.id}`);
      const max = Math.max(1, maxRequest());
      setMemo(saved?.memo ?? "");
      setQty(Math.min(Math.max(1, saved?.qty ?? 1), max));
      setDueDate(
        saved?.dueDate && isDueDateInRange(saved.dueDate)
          ? saved.dueDate
          : defaultDueDateKst(),
      );
      draftRestored = true;
    },
  );

  // 복원이 끝난 뒤의 입력만 저장한다. 기본값 그대로면 빈 초안을 남기지 않는다.
  createEffect(
    () => ({
      userId: props.user?.id,
      memo: memo(),
      qty: qty(),
      due: dueDate(),
      success: isSuccess(),
    }),
    (value) => {
      if (!value.userId || !draftRestored || value.success) return;
      if (
        !value.memo.trim() &&
        value.qty === 1 &&
        value.due === defaultDueDateKst()
      ) {
        removeDraft(value.userId, `item:${props.item.id}`);
        return;
      }
      writeDraft(value.userId, `item:${props.item.id}`, {
        memo: value.memo,
        qty: value.qty,
        dueDate: value.due,
      });
    },
  );

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (saving() || !props.item) return;
    setMemoError("");

    if (qty() > maxRequest()) {
      setMessage(`지금은 최대 ${maxRequest()}개까지 신청할 수 있습니다`);
      setIsSuccess(false);
      return;
    }

    if (!memo().trim()) {
      setMessage("");
      setMemoError("메모를 입력해 주세요.");
      memoEl?.focus();
      return;
    }

    // 예약만 하는 신청은 반납일이 없다 — 승인 시 관리자가 정한다.
    if (needsDueDate() && !isDueDateInRange(dueDate())) {
      setMessage("반납 예정일을 내일부터 30일 이내로 선택해 주세요.");
      setIsSuccess(false);
      return;
    }

    setSaving(true);
    setMessage("");
    try {
      const res = await api<{
        group_id: string;
        segments: { id: number; status: "pending" | "reserved"; qty: number }[];
      }>("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          item_id: props.item.id,
          qty: qty(),
          memo: memo().trim(),
          due_date: dueDate(),
        }),
      });
      const now = res.segments
        .filter((segment) => segment.status === "pending")
        .reduce((sum, segment) => sum + segment.qty, 0);
      const wait = res.segments
        .filter((segment) => segment.status === "reserved")
        .reduce((sum, segment) => sum + segment.qty, 0);
      setResult({ now, wait });
      setSubmittedDueDate(dueDate());
      setIsSuccess(true);
      if (props.user) removeDraft(props.user.id, `item:${props.item.id}`);
      setMessage("");
      setMemoError("");
      setMemo("");
      setQty(1);
      props.onRented?.();
    } catch (err) {
      setIsSuccess(false);
      const code = err instanceof ApiError ? err.code : undefined;
      if (code === "queue_full") {
        setMessage(
          `대기열이 가득 찼습니다. 지금은 최대 ${maxRequest()}개까지 신청할 수 있습니다.`,
        );
      } else if (code === "no_availability") {
        setMessage("방금 신청이 마감되었습니다. 반납 후 다시 시도해 주세요.");
      } else if (code === "too_many") {
        setMessage("요청 수량이 보유 수량보다 많습니다.");
      } else if (code === "phone_required") {
        setMessage("내 정보에서 연락처를 먼저 등록해 주세요.");
      } else if (code === "affiliation_required") {
        setMessage("내 정보에서 지부·지회·모둠을 먼저 등록해 주세요.");
      } else if (code === "memo_required") {
        setMemoError("메모를 입력해 주세요.");
        memoEl?.focus();
      } else if (code === "bad_due_date" || code === "due_date_out_of_range") {
        setMessage("반납 예정일을 내일부터 30일 이내로 선택해 주세요.");
      } else {
        setMessage(errorText(err, "신청에 실패했습니다."));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="item-rental-form block">
      <Show
        when={!isSuccess()}
        fallback={
          <div class="flex flex-col items-center rounded-card border border-line bg-surface p-6 text-center">
            <span
              class="flex size-12 items-center justify-center rounded-pill bg-primary-soft text-primary-strong [&_svg]:size-6"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <p class="mt-4 text-body font-semibold leading-normal text-ink-1">
              {result()?.now && result()?.wait
                ? "대여 신청과 예약을 접수했습니다"
                : result()?.wait
                  ? "예약을 접수했습니다"
                  : "대여를 신청했습니다"}
            </p>
            <p class="mt-2 text-fine leading-normal text-ink-2">
              '{props.item.name}'{" "}
              {[
                result()?.now ? `지금 대여 ${result()!.now}개` : "",
                result()?.wait ? `예약 대기 ${result()!.wait}개` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              를 접수했습니다.
              <br />
              {result()?.wait
                ? "예약분은 반납 순서대로 승인되며, 반납 예정일은 승인할 때 정해집니다."
                : "관리자가 승인하면 대여가 시작됩니다."}
              {result()?.now ? ` 희망 반납일은 ${submittedDueDate()}입니다.` : ""}
              <br />
              진행 상황은 대여 내역에서 확인해 주세요.
            </p>
            <div class="mt-4 flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={() => navigate("/my/rentals")}>
                대여 내역
              </Button>
              <Button variant="secondary" onClick={() => navigate("/")}>
                계속 둘러보기
              </Button>
            </div>
          </div>
        }
      >
        <Show
          when={props.userReady}
          fallback={<Notice>사용자 확인 중…</Notice>}
        >
          <Show
            when={props.user}
            fallback={
              <Notice
                action={
                  <Button variant="secondary" onClick={() => navigate("/login")}>
                    로그인
                  </Button>
                }
              >
                대여하려면 로그인이 필요합니다.
              </Notice>
            }
          >
            <Show
              when={props.item.lifecycle === "active"}
              fallback={
                <Notice tone="danger">더 이상 대여하지 않는 물품입니다.</Notice>
              }
            >
              <Show
                when={maxRequest() > 0}
                fallback={
                  <Notice tone="danger">
                    지금은 대여도 예약도 마감되었습니다 — 반납 후 다시 확인해 주세요.
                  </Notice>
                }
              >
                <form
                  class="box-border flex flex-col rounded-card border border-line bg-surface p-6 max-sm:p-4"
                  novalidate
                  onSubmit={handleSubmit}
                >
                  <h3 class="m-0 text-heading leading-normal font-semibold tracking-tight text-ink-1">
                    {availableNow() > 0 ? "대여 신청" : "예약 신청"}
                  </h3>

                  <Show when={availableNow() === 0}>
                    <p class="mt-2 text-fine leading-normal text-ink-2">
                      지금은 대여 가능한 재고가 없어 예약으로 접수됩니다.
                      관리자가 반납 순서대로 승인합니다.
                    </p>
                  </Show>

                  <div class="mt-6 flex items-center justify-between gap-4">
                    <span class="text-fine font-medium text-ink-2">
                      신청 수량
                    </span>
                    <QuantityStepper
                      value={qty()}
                      max={maxRequest()}
                      label="신청"
                      onChange={setQty}
                    />
                  </div>

                  <div class="rental-summary mt-4 grid gap-1 rounded-card bg-surface-muted px-4 py-3 text-fine leading-normal text-ink-2 max-lg:hidden">
                    <span>
                      지금 대여 신청{" "}
                      <b class="font-semibold text-ink-1">{nowQty()}개</b>
                    </span>
                    <Show when={waitQty() > 0}>
                      <span>
                        예약 대기{" "}
                        <b class="font-semibold text-ink-1">{waitQty()}개</b>
                      </span>
                    </Show>
                  </div>

                  <Show when={needsDueDate()}>
                    <RentalPeriodPicker
                      class="mt-4"
                      value={dueDate()}
                      onChange={setDueDate}
                    />
                  </Show>
                  <Show when={waitQty() > 0}>
                    <p class="mt-2 text-fine leading-normal text-ink-2">
                      예약분의 반납 예정일은 관리자가 승인할 때 정합니다.
                    </p>
                  </Show>

                  <Input
                    class="mt-4"
                    label="메모 *"
                    placeholder="용도, 수령처 등"
                    value={memo()}
                    invalid={!!memoError()}
                    error={memoError()}
                    ref={(el) => (memoEl = el)}
                    onInput={(value) => {
                      setMemo(value);
                      setMemoError("");
                    }}
                    required
                    maxlength={500}
                  />
                  <p class="mt-1 m-0 text-right text-fine leading-normal text-ink-2 tabular-nums">
                    {memo().length}/500
                  </p>

                  <Show when={message()}>
                    <p
                      class="mt-2 text-fine leading-normal text-danger"
                      aria-live="polite"
                    >
                      {message()}
                    </p>
                  </Show>

                  <Button
                    class="mt-6 w-full max-lg:hidden"
                    variant="primary"
                    type="submit"
                    loading={saving()}
                  >
                    {submitLabel()}
                  </Button>
                  <p class="mt-2 text-fine leading-normal text-ink-2">
                    {waitQty() > 0
                      ? "예약분은 반납 순서대로 승인됩니다. 반납 예정일은 승인할 때 정해집니다."
                      : "신청 후 관리자가 승인하면 대여가 시작됩니다."}
                  </p>

                  {/* 모바일에서는 폼 위 정보를 다 지나야 버튼이 나온다 — 하단에 고정해
                      스크롤 위치와 무관하게 신청할 수 있게 한다. 제출은 같은 폼을 쓴다. */}
                  <div class="mobile-rental-bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] lg:hidden">
                    <div class="mx-auto flex w-full max-w-layout items-center gap-3">
                      <p class="m-0 min-w-0 flex-1 text-fine leading-normal text-ink-2">
                        지금 대여{" "}
                        <b class="font-semibold text-ink-1 tabular-nums">{nowQty()}개</b>
                        <Show when={waitQty() > 0}>
                          {" · 예약 대기 "}
                          <b class="font-semibold text-ink-1 tabular-nums">{waitQty()}개</b>
                        </Show>
                      </p>
                      <Button
                        class="w-36 shrink-0"
                        variant="primary"
                        type="submit"
                        loading={saving()}
                      >
                        {submitLabel()}
                      </Button>
                    </div>
                  </div>
                </form>
              </Show>
            </Show>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
