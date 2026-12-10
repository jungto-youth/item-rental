import { For, Show, createEffect, createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import { api, ApiError } from "../../api/client";
import { errorText } from "../../api/error-text";
import type { AdminInquiry, AdminInquiryListResponse, InquiryCounts } from "../../types";
import { fmtKstDate } from "../../utils/date";
import { AdminPage } from "../../components/admin/admin-page";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Chip } from "../../components/ui/chip";
import { Empty } from "../../components/ui/empty";
import { Input } from "../../components/ui/input";
import { SearchField } from "../../components/ui/search-field";
import { Skeleton } from "../../components/ui/skeleton";
import { ChevronDownIcon } from "../../components/icons";

const ANSWER_MAX = 2_000;

type Filter = "all" | "open" | "answered";
const TABS: { key: Filter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "open", label: "답변 대기" },
  { key: "answered", label: "답변 완료" },
];

export default function AdminInquiries() {
  const [inquiries, setInquiries] = createSignal<AdminInquiry[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [hasMore, setHasMore] = createSignal(false);
  const [counts, setCounts] = createSignal<InquiryCounts>({
    all: 0,
    open: 0,
    answered: 0,
  });
  const [error, setError] = createSignal("");
  const [message, setMessage] = createSignal("");
  const [messageTone, setMessageTone] = createSignal<"info" | "success" | "error">(
    "info",
  );
  const [filter, setFilter] = createSignal<Filter>("all");
  const [q, setQ] = createSignal("");
  const [openId, setOpenId] = createSignal<number | null>(null);
  const [draft, setDraft] = createSignal("");
  const [answering, setAnswering] = createSignal<number | null>(null);

  let loadGen = 0;
  const load = async (offset = 0, append = false) => {
    const gen = ++loadGen;
    if (!append) setError("");
    if (append) setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        limit: "30",
        offset: String(offset),
      });
      if (filter() !== "all") params.set("status", filter());
      const query = q().trim();
      if (query) params.set("q", query);
      const res = await api<AdminInquiryListResponse>(
        `/api/admin/inquiries?${params.toString()}`,
      );
      if (gen !== loadGen) return;
      setInquiries(append ? [...inquiries(), ...res.inquiries] : res.inquiries);
      setHasMore(res.hasMore);
      setCounts(res.counts);
    } catch (err) {
      if (gen !== loadGen) return;
      setError(
        errorText(err, "문의 목록을 불러오지 못했습니다"),
      );
    } finally {
      if (gen === loadGen) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };
  const reload = () => load(0, false);

  // 검색어는 서버로 보내고 입력이 멈춘 뒤 첫 페이지부터 다시 읽는다.
  let qTimer = 0;
  let firstQ = true;
  createEffect(
    () => q(),
    () => {
      if (firstQ) {
        firstQ = false;
        return;
      }
      window.clearTimeout(qTimer);
      qTimer = window.setTimeout(() => void load(0, false), 250);
    },
  );
  onCleanup(() => window.clearTimeout(qTimer));

  const retry = () => {
    setLoading(true);
    void reload();
  };

  onSettled(() => {
    void reload();
  });

  // 필터 탭의 개수는 서버가 q 를 적용해 센다.
  const tabOptions = createMemo(() =>
    TABS.map((tab) => ({
      value: tab.key,
      label: `${tab.label} ${counts()[tab.key]}`,
    })),
  );

  const changeFilter = (value: Filter) => {
    setFilter(value);
    setOpenId(null);
    void load(0, false);
  };

  const toggle = (inquiry: AdminInquiry) => {
    if (openId() === inquiry.id) {
      setOpenId(null);
      return;
    }
    setOpenId(inquiry.id);
    setDraft(inquiry.answer ?? "");
    setMessage("");
  };

  const phoneHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, "")}`;

  const submitAnswer = async (inquiry: AdminInquiry) => {
    if (answering()) return;
    const answer = draft().trim();
    if (!answer) {
      setMessage("답변을 입력해 주세요");
      setMessageTone("error");
      return;
    }
    if (answer.length > ANSWER_MAX) {
      setMessage(`답변은 ${ANSWER_MAX.toLocaleString()}자 이내로 입력해 주세요`);
      setMessageTone("error");
      return;
    }

    setAnswering(inquiry.id);
    setMessage("");
    try {
      await api(`/api/admin/inquiries/${inquiry.id}/answer`, {
        method: "PUT",
        body: JSON.stringify({ answer }),
      });
      setMessage("답변을 등록했습니다");
      setMessageTone("success");
      await reload();
      const updated = inquiries().find((row) => row.id === inquiry.id);
      setDraft(updated?.answer ?? answer);
    } catch (err) {
      setMessage(
        errorText(err, "답변을 저장하지 못했습니다"),
      );
      setMessageTone("error");
      await reload();
    } finally {
      setAnswering(null);
    }
  };

  const renderSkeleton = () => (
    <div class="grid gap-2" role="status" aria-label="문의 목록을 불러오는 중">
      <For each={Array.from({ length: 4 })}>
        {() => (
          <div class="rounded-card border border-line bg-surface p-4" aria-hidden="true">
            <Skeleton class="h-5 w-2/3 rounded" />
            <Skeleton class="mt-3 h-3.5 w-1/2 rounded" />
          </div>
        )}
      </For>
    </div>
  );

  const renderCard = (inquiry: AdminInquiry) => {
    const open = () => openId() === inquiry.id;
    const saved = () => inquiry.status === "answered";

    return (
      <article class="admin-inquiry rounded-card border border-line bg-surface">
        <button
          type="button"
          class="flex w-full cursor-pointer items-start gap-3 rounded-card border-0 bg-transparent p-4 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-expanded={open() ? "true" : "false"}
          onClick={() => toggle(inquiry)}
        >
          <div class="min-w-0 flex-1">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <Badge
                kind={saved() ? "answered" : "open"}
              />
              <p
                class="m-0 min-w-0 flex-1 truncate text-body font-semibold text-ink-1"
                title={inquiry.title}
              >
                {inquiry.title}
              </p>
            </div>
            <p class="mt-2 m-0 truncate text-fine text-ink-2">
              {[
                inquiry.member_name || inquiry.member_email,
                inquiry.item_name,
                `작성 ${fmtKstDate(inquiry.created_at)}`,
                inquiry.answered_at
                  ? `답변 ${fmtKstDate(inquiry.answered_at)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <ChevronDownIcon
            class={`mt-1 size-5 shrink-0 text-ink-2 transition-transform ${
              open() ? "rotate-180" : ""
            }`}
          />
        </button>

        <Show when={open()}>
          <div class="border-t border-line p-4">
            <p class="m-0 whitespace-pre-wrap text-body leading-normal text-ink-1 [overflow-wrap:anywhere]">
              {inquiry.body}
            </p>

            <div class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-fine text-ink-2">
              <span>{inquiry.member_name || "이름 없음"}</span>
              <span>{inquiry.member_email}</span>
              <Show when={inquiry.member_phone}>
                {(phone) => (
                  <a
                    class="text-ink-2 underline underline-offset-2 hover:text-ink-1"
                    href={phoneHref(phone())}
                  >
                    {phone()}
                  </a>
                )}
              </Show>
            </div>

            <Show when={saved()}>
              <p class="mt-4 m-0 text-fine text-ink-2">
                {[
                  inquiry.answered_by_name
                    ? `${inquiry.answered_by_name} 답변`
                    : "관리자 답변",
                  inquiry.answered_at
                    ? fmtKstDate(inquiry.answered_at)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </Show>

            <div class="mt-4 flex flex-col gap-2">
              <Input
                type="textarea"
                rows={5}
                label="답변 *"
                maxlength={ANSWER_MAX}
                value={draft()}
                onInput={setDraft}
              />
              <div class="flex items-start justify-between gap-2">
                <p class="m-0 text-fine text-ink-2">
                  답변은 회원의 문의 상세에 바로 표시됩니다.
                </p>
                <span class="shrink-0 text-fine text-ink-2 tabular-nums">
                  {draft().length}/{ANSWER_MAX.toLocaleString()}
                </span>
              </div>
            </div>

            <div class="mt-4 flex justify-end">
              <Button
                variant="primary"
                loading={answering() === inquiry.id}
                disabled={answering() !== null}
                onClick={() => void submitAnswer(inquiry)}
              >
                {saved() ? "답변 수정" : "답변 등록"}
              </Button>
            </div>
          </div>
        </Show>
      </article>
    );
  };

  return (
    <AdminPage
      title="문의 관리"
      subtitle="답변 대기 문의를 확인하고 답변합니다."
      loading={loading()}
      loadingContent={renderSkeleton()}
      error={error()}
      message={message()}
      messageTone={messageTone()}
      onRetry={retry}
      side
      sideContent={
        <section class="rounded-card border border-line bg-surface p-4">
          <h2 class="m-0 text-body leading-normal font-semibold tracking-tight text-ink-1">답변 안내</h2>
          <p class="mt-2 text-fine leading-normal text-ink-2">
            답변을 등록하면 회원의 문의 상세에 바로 표시되고 상태가{" "}
            <b class="font-semibold text-ink-1">답변 완료</b>로 바뀝니다. 등록한
            답변은 나중에 다시 수정할 수 있습니다.
          </p>
        </section>
      }
    >
      <div class="flex flex-col gap-4">
        <SearchField
          class="w-full max-w-[560px] lg:max-w-[400px]"
          value={q()}
          onInput={setQ}
          label="문의 검색"
          placeholder="제목, 회원, 물품 검색…"
        />

        <Chip
          ariaLabel="답변 상태 필터"
          value={filter()}
          options={tabOptions()}
          onChange={(value) => changeFilter(value as Filter)}
        />

        <Show
          when={inquiries().length > 0}
          fallback={
            <Empty
              state="empty"
              text={q() ? "검색 결과가 없습니다" : "문의가 없습니다"}
              subtitle={
                q() ? "다른 제목이나 회원 이름으로 검색해 보세요." : undefined
              }
            />
          }
        >
          <div class="grid gap-2">
            <For each={inquiries()}>{renderCard}</For>
          </div>
          <Show when={hasMore()}>
            <div class="mt-4 flex justify-center">
              <Button
                variant="secondary"
                loading={loadingMore()}
                onClick={() => void load(inquiries().length, true)}
              >
                더 보기
              </Button>
            </div>
          </Show>
        </Show>
      </div>
    </AdminPage>
  );
}
