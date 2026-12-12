import { For, Show, createSignal, onSettled } from "solid-js";
import { api } from "../api/client";
import { errorText } from "../api/error-text";
import { session } from "../context/session";
import { navigate } from "../router";
import type { MyReservation, MyReservationListResponse } from "../types";
import { fmtKstDate } from "../utils/date";
import { confirmDialog } from "../utils/confirm";
import { createGeneration } from "../utils/generation";
import { Button } from "../components/ui/button";
import { Empty } from "../components/ui/empty";
import { PageHeader } from "../components/ui/page-header";
import { ChevronDownIcon, CheckIcon } from "../components/icons";
import {
  ReservationListSkeleton,
  ReservationRow,
} from "../components/common/reservation-row";
import { ReturnDialog, type ReturnDialogResult } from "../components/features/rental/return-dialog";
import { ReturnPhotoStrip } from "../components/features/rental/return-photo-strip";
import { Skeleton } from "../components/ui/skeleton";

export default function MyRentals() {
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [historyHasMore, setHistoryHasMore] = createSignal(false);
  const [active, setActive] = createSignal<MyReservation[]>([]);
  const [history, setHistory] = createSignal<MyReservation[]>([]);
  const [message, setMessage] = createSignal("");
  const [messageTone, setMessageTone] = createSignal<"info" | "success" | "error">(
    "info",
  );
  const [processing, setProcessing] = createSignal<{
    id: number;
    kind: "cancel";
  } | null>(null);
  const [returnTarget, setReturnTarget] = createSignal<MyReservation | null>(
    null,
  );

  const activeGen = createGeneration();
  const historyGen = createGeneration();

  // 활성(pending/reserved/rented)은 페이지와 무관하게 전부 — 오래된 대여 중 건이
  // 이력 페이지 밖으로 밀려 "현재 대여 중"이 비어 보이지 않게 한다.
  const loadActive = async () => {
    const gen = activeGen.next();
    try {
      const res = await api<MyReservationListResponse>(
        "/api/reservations/mine?scope=active",
      );
      if (!activeGen.isCurrent(gen)) return;

      setActive(res.reservations);
    } catch (err) {
      if (!activeGen.isCurrent(gen)) return;
      setMessage(
        errorText(err, "대여 내역을 불러오지 못했습니다"),
      );
      setMessageTone("error");
    }
  };

  const loadHistory = async (offset = 0, append = false) => {
    const gen = historyGen.next();
    if (append) setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        scope: "history",
        limit: "30",
        offset: String(offset),
      });
      const res = await api<MyReservationListResponse>(
        `/api/reservations/mine?${params.toString()}`,
      );
      if (!historyGen.isCurrent(gen)) return;

      setHistory(
        append ? [...history(), ...res.reservations] : res.reservations,
      );
      setHistoryHasMore(res.hasMore);
    } catch (err) {
      if (!historyGen.isCurrent(gen)) return;
      setMessage(
        errorText(err, "대여 내역을 불러오지 못했습니다"),
      );
      setMessageTone("error");
    } finally {
      if (historyGen.isCurrent(gen)) setLoadingMore(false);
    }
  };

  const reload = async () => {
    await Promise.all([loadActive(), loadHistory(0, false)]);
  };

  onSettled(() => {
    void (async () => {
      try {
        const user = await session.ensure();

        if (user) await reload();

      } finally {
        setLoading(false);
      }
    })();
  });

  const doCancel = async (reservation: MyReservation) => {
    if (processing()) return;
    setProcessing({ id: reservation.id, kind: "cancel" });
    try {
      await api(`/api/reservations/${reservation.id}/cancel`, { method: "POST" });
      setMessage(
        `${reservation.item_name} ${
          reservation.status === "reserved" ? "예약" : "신청"
        }을 취소했습니다`,
      );
      setMessageTone("success");
      await reload();
    } catch (err) {
      setMessage(errorText(err, "취소하지 못했습니다"));
      setMessageTone("error");
    } finally {
      setProcessing(null);
    }
  };

  const finishReturn = async (result: ReturnDialogResult) => {
    setReturnTarget(null);
    setMessage(result.message);
    setMessageTone(result.tone);
    await reload();
  };

  const onReturn = (reservation: MyReservation) => {
    if (processing()) return;
    // 사진 첨부·반납은 모달이 맡는다 — 사진이 없어도 그대로 진행할 수 있다.
    setReturnTarget(reservation);
  };

  const onCancel = async (reservation: MyReservation) => {
    if (processing()) return;
    const reserved = reservation.status === "reserved";
    if (
      !(await confirmDialog("", {
        title: `'${reservation.item_name}' ${
          reserved ? "예약" : "신청"
        }을 취소하시겠습니까?`,
        description: reserved
          ? "대기열에서 빠지며, 나중에 다시 신청할 수 있습니다."
          : "관리자 승인 전 신청을 취소합니다. 나중에 다시 신청할 수 있습니다.",
        confirmLabel: reserved ? "예약 취소" : "신청 취소",
        cancelLabel: "그대로 두기",
        danger: true,
      }))
    )
      return;
    await doCancel(reservation);
  };

  const renderSkeleton = () => (
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div class="min-w-0">
        <Skeleton class="h-6 w-28 rounded" />
        <div class="mt-4">
          <ReservationListSkeleton
            label="대여 내역을 불러오는 중"
            rows={3}
          />
        </div>
      </div>
      <aside
        class="flex flex-col gap-4 max-lg:hidden"
        aria-hidden="true"
      >
        <div class="rounded-card border border-line bg-surface p-4">
          <Skeleton class="h-4 w-20 rounded" />
          <Skeleton class="mt-2 h-3.5 w-full rounded" />
          <Skeleton class="mt-2 h-3.5 w-4/5 rounded" />
          <Skeleton tone="muted" class="mt-4 h-10 w-32 rounded-card" />
        </div>
        <div class="rounded-card border border-line bg-surface p-4">
          <Skeleton class="h-4 w-20 rounded" />
          <Skeleton class="mt-2 h-3.5 w-full rounded" />
          <Skeleton class="mt-2 h-3.5 w-3/4 rounded" />
        </div>
      </aside>
    </div>
  );

  return (
    <div class="block">
      <Show
        when={!loading()}
        fallback={
          <>
            <PageHeader
              title="대여 내역"
              subtitle="신청한 물품의 승인 상태와 지난 기록을 확인합니다."
            />
            {renderSkeleton()}
          </>
        }
      >
        <Show
          when={session.user()}
          fallback={
            <Empty state="empty" text="로그인이 필요합니다">
              <Button variant="primary" onClick={() => navigate("/login")}>
                로그인
              </Button>
            </Empty>
          }
        >
          {(_current) => {
            const pendingList = () =>
              active().filter(
                (reservation) => reservation.status === "pending",
              );
            const reservedList = () =>
              active().filter(
                (reservation) => reservation.status === "reserved",
              );
            const rentedList = () =>
              active()
                .filter((reservation) => reservation.status === "rented")
                // 기한 지난 건을 먼저, 그다음 반납 예정일이 빠른 순.
                // filter 가 만든 새 배열만 정렬하므로 active 원본은 그대로 둔다.
                .sort((a, b) => {
                  if (a.is_overdue !== b.is_overdue) return a.is_overdue ? -1 : 1;
                  if (!a.due_at && b.due_at) return 1;
                  if (a.due_at && !b.due_at) return -1;
                  if (a.due_at && b.due_at && a.due_at !== b.due_at) {
                    return a.due_at < b.due_at ? -1 : 1;
                  }
                  return b.created_at.localeCompare(a.created_at);
                });
            const historyList = () => history();
            const historyLabel = () =>
              `이전 대여 내역 (${history().length}${historyHasMore() ? "+" : ""}건)`;

            return (
              <>
                <PageHeader
                  title="대여 내역"
                  subtitle="신청한 물품의 승인 상태와 지난 기록을 확인합니다."
                />

                <Show when={message()}>
                  <p
                    class={`mb-6 flex min-h-[1.2em] items-center gap-1 text-fine [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-primary-strong ${messageTone() === "error" ? "text-danger" : "text-ink-1"}`}
                    role={messageTone() === "error" ? "alert" : "status"}
                  >
                    <Show when={messageTone() === "success"}>
                      <CheckIcon />
                    </Show>
                    <span>{message()}</span>
                  </p>
                </Show>

                <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                  <div class="min-w-0">
                    <Show
                      when={active().length > 0}
                      fallback={
                        <Show
                          when={historyList().length > 0}
                          fallback={
                            <div class="mt-6 box-border rounded-card border border-line bg-surface px-6 py-10 text-center">
                              <p class="m-0 text-body font-semibold text-ink-1">
                                아직 대여 내역이 없습니다
                              </p>
                              <p class="mt-2 text-fine text-ink-2">
                                필요한 물품을 찾아 대여를 신청할 수 있습니다.
                              </p>
                              <Button
                                class="mt-4"
                                variant="secondary"
                                onClick={() => navigate("/")}
                              >
                                물품 둘러보기
                              </Button>
                            </div>
                          }
                        >
                          <p class="mb-6 text-fine leading-normal text-ink-2">
                            진행 중이거나 대여 중인 물품이 없습니다
                          </p>
                        </Show>
                      }
                    >
                      <>
                    <section class="mb-8">
                      <h2 class="m-0 text-heading leading-normal font-semibold tracking-tight text-ink-1">
                        진행 중
                      </h2>
                      <p class="mt-2 text-fine leading-normal text-ink-2">
                        관리자 승인이나 반납을 기다리는 신청입니다.
                      </p>
                      <Show
                        when={pendingList().length + reservedList().length > 0}
                        fallback={
                          <p class="mt-6 text-fine leading-normal text-ink-2">
                            진행 중인 신청이 없습니다
                          </p>
                        }
                      >
                        <div class="mt-6 grid gap-2">
                          <For each={pendingList()}>
                            {(reservation) => {
                              const mine = () =>
                                processing()?.id === reservation.id;
                              const blocked = () =>
                                processing() !== null && !mine();
                              return (
                                <ReservationRow
                                  title={`${reservation.item_name} · ${reservation.qty}개`}
                                  badgeKind="pending"
                                  actions={
                                    <Button
                                      variant="danger"
                                      class="max-sm:[&>button]:min-h-11"
                                      loading={
                                        mine() &&
                                        processing()?.kind === "cancel"
                                      }
                                      disabled={blocked()}
                                      onClick={() => void onCancel(reservation)}
                                    >
                                      신청 취소
                                    </Button>
                                  }
                                >
                                  <span>
                                    {fmtKstDate(reservation.created_at)} 신청
                                  </span>
                                  <Show when={reservation.due_at}>
                                    <span>
                                      희망 반납일 {fmtKstDate(reservation.due_at!)}
                                    </span>
                                  </Show>
                                  <Show when={reservation.member_memo}>
                                    <span>메모: {reservation.member_memo}</span>
                                  </Show>
                                </ReservationRow>
                              );
                            }}
                          </For>
                          <For each={reservedList()}>
                            {(reservation) => {
                              const mine = () =>
                                processing()?.id === reservation.id;
                              const blocked = () =>
                                processing() !== null && !mine();
                              return (
                                <ReservationRow
                                  title={`${reservation.item_name} · ${reservation.qty}개`}
                                  badgeKind="reserved"
                                  badgeLabel="예약 대기"
                                  actions={
                                    <Button
                                      variant="danger"
                                      class="max-sm:[&>button]:min-h-11"
                                      loading={
                                        mine() &&
                                        processing()?.kind === "cancel"
                                      }
                                      disabled={blocked()}
                                      onClick={() => void onCancel(reservation)}
                                    >
                                      예약 취소
                                    </Button>
                                  }
                                >
                                  <span>
                                    {fmtKstDate(reservation.created_at)} 예약
                                  </span>
                                  <Show when={(reservation.queue_ahead_qty ?? 0) > 0}>
                                    <span>
                                      앞에 {reservation.queue_ahead_qty}개 대기 중
                                    </span>
                                  </Show>
                                  <Show when={!reservation.queue_ahead_qty}>
                                    <span>다음 순번입니다</span>
                                  </Show>
                                  <Show when={reservation.member_memo}>
                                    <span>메모: {reservation.member_memo}</span>
                                  </Show>
                                </ReservationRow>
                              );
                            }}
                          </For>
                        </div>
                      </Show>
                    </section>

                    <section>
                      <h2 class="m-0 text-heading leading-normal font-semibold tracking-tight text-ink-1">현재 대여 중</h2>
                      <Show
                        when={rentedList().length > 0}
                        fallback={
                          <div class="mt-6 box-border rounded-card border border-line bg-surface px-6 py-10 text-center">
                            <p class="m-0 text-body font-semibold text-ink-1">현재 대여 중인 물품이 없습니다</p>
                            <p class="mt-2 text-fine text-ink-2">
                              필요한 물품을 찾아 대여를 신청할 수 있습니다.
                            </p>
                            <Button
                              class="mt-4"
                              variant="secondary"
                              onClick={() => navigate("/")}
                            >
                              물품 둘러보기
                            </Button>
                          </div>
                        }
                      >
                        <div class="mt-6 grid gap-2">
                          <For each={rentedList()}>
                            {(reservation) => {
                              const mine = () =>
                                processing()?.id === reservation.id;
                              const blocked = () =>
                                processing() !== null && !mine();
                              return (
                                <ReservationRow
                                  active
                                  title={`${reservation.item_name} · ${reservation.qty}개`}
                                  badgeKind={
                                    reservation.is_overdue ? "overdue" : undefined
                                  }
                                  actions={
                                    <Button
                                      variant="secondary"
                                      class="max-sm:[&>button]:min-h-11"
                                      disabled={blocked()}
                                      onClick={() => onReturn(reservation)}
                                    >
                                      반납하기
                                    </Button>
                                  }
                                >
                                  <span>
                                    {fmtKstDate(reservation.created_at)} 대여 신청
                                  </span>
                                  <Show when={reservation.due_at}>
                                    <span
                                      class={
                                        reservation.is_overdue ? "text-danger" : ""
                                      }
                                    >
                                      반납 예정 {fmtKstDate(reservation.due_at!)}
                                      {reservation.is_overdue
                                        ? " · 기한이 지났습니다"
                                        : ""}
                                    </span>
                                  </Show>
                                  <Show when={reservation.member_memo}>
                                    <span>메모: {reservation.member_memo}</span>
                                  </Show>
                                  <Show when={reservation.return_photos.length > 0}>
                                    <ReturnPhotoStrip
                                      photos={reservation.return_photos}
                                    />
                                  </Show>
                                </ReservationRow>
                              );
                            }}
                          </For>
                        </div>
                      </Show>
                    </section>
                    </>
                    </Show>

                    <Show when={historyList().length > 0}>
                      <details class="mt-8 [&[open]_summary_svg]:rotate-180" open={rentedList().length === 0 && pendingList().length === 0 && reservedList().length === 0}>
                        <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-heading leading-normal font-semibold tracking-tight text-ink-1 select-none [&::-webkit-details-marker]:hidden [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-ink-2 [&_svg]:transition-transform [&:focus-visible]:outline-2 [&:focus-visible]:outline-offset-4 [&:focus-visible]:rounded-card">
                          <span>{historyLabel()}</span>
                          <ChevronDownIcon />
                        </summary>
                        <div class="mt-6 grid gap-2">
                          <For each={historyList()}>
                            {(reservation) => (
                              <ReservationRow
                                title={`${reservation.item_name} · ${reservation.qty}개`}
                                badgeKind={reservation.status}
                              >
                                <span>
                                  {fmtKstDate(reservation.created_at)} 대여
                                  {reservation.status === "returned"
                                    ? ` → ${fmtKstDate(reservation.updated_at)} 반납`
                                    : ""}
                                  {reservation.status === "rejected"
                                    ? ` → ${fmtKstDate(reservation.decided_at ?? reservation.updated_at)} 거절`
                                    : ""}
                                  {reservation.status === "cancelled"
                                    ? ` → ${fmtKstDate(reservation.updated_at)} 취소`
                                    : ""}
                                </span>
                                <Show when={reservation.rejected_reason}>
                                  <span class="text-danger">
                                    거절 사유: {reservation.rejected_reason}
                                  </span>
                                </Show>
                                <Show when={reservation.member_memo}>
                                  <span>메모: {reservation.member_memo}</span>
                                </Show>
                                <Show when={reservation.return_note}>
                                  <span>반납 특이사항: {reservation.return_note}</span>
                                </Show>
                                <Show when={reservation.return_photos.length > 0}>
                                  <ReturnPhotoStrip
                                    photos={reservation.return_photos}
                                  />
                                </Show>
                              </ReservationRow>
                            )}
                          </For>
                        </div>
                        <Show when={historyHasMore()}>
                          <div class="mt-4 flex justify-center">
                            <Button
                              variant="secondary"
                              loading={loadingMore()}
                              onClick={() =>
                                void loadHistory(history().length, true)
                              }
                            >
                              더 보기
                            </Button>
                          </div>
                        </Show>
                      </details>
                    </Show>
                  </div>

                  <Show when={active().length > 0 || historyList().length > 0}>
                    <aside class="flex flex-col gap-4 max-lg:hidden lg:sticky lg:top-24" aria-label="대여 안내">
                    <section class="rounded-card border border-line bg-surface p-4">
                      <h2 class="m-0 text-body leading-normal font-semibold tracking-tight text-ink-1">반납 안내</h2>
                      <p class="mt-2 text-fine leading-normal text-ink-2">
                        승인 대기·예약 대기 중인 신청은 <b class="font-semibold text-ink-1">취소</b>할
                        수 있습니다. 예약은 반납 순서대로 승인되며, 대여가 시작되면{" "}
                        <b class="font-semibold text-ink-1">반납하기</b>를 눌러 바로 반납합니다.
                        반납할 때 물품 상태 사진을 남길 수 있고, 반납 예정일이 지나면{" "}
                        <b class="font-semibold text-ink-1">기한 지남</b>으로 표시됩니다.
                      </p>
                      <a class="mt-4 inline-flex h-10 items-center rounded-card border border-line bg-surface px-3 text-fine font-medium text-ink-1 no-underline transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-1" href="/">물품 둘러보기</a>
                    </section>

                    <section class="rounded-card border border-line bg-surface p-4">
                      <h2 class="m-0 text-body leading-normal font-semibold tracking-tight text-ink-1">대여 이력</h2>
                      <p class="mt-2 text-fine leading-normal text-ink-2">
                        반납·취소한 물품은 아래 접이식 이력에서 다시 확인할 수
                        있습니다.
                      </p>
                    </section>
                    </aside>
                  </Show>
                </div>
              </>
            );
          }}
        </Show>
      </Show>

      <ReturnDialog
        open={returnTarget() !== null}
        reservation={returnTarget()}
        mode="member"
        onClose={() => setReturnTarget(null)}
        onFinished={(result) => void finishReturn(result)}
      />
    </div>
  );
}
