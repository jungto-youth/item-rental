import { Show } from "solid-js";

// 1024px 미만에서는 우측 안내 패널이 통째로 사라진다. 그 정보가 유실되지 않게
// 본문 상단에 한 줄 요약을 남기고, 자세한 내용은 접어서 보여 준다.
export function MobileGuide(props: {
  title: string;
  summary: string;
  children?: string;
}) {
  return (
    <details class="mobile-guide group mb-4 rounded-card border border-line bg-surface px-4 py-3 lg:hidden">
      <summary class="flex cursor-pointer list-none items-center gap-2 text-fine font-semibold text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        {props.title}
        <span class="min-w-0 flex-1 truncate font-normal text-ink-2">
          {props.summary}
        </span>
        <span
          aria-hidden="true"
          class="text-fine text-ink-2 transition-transform group-open:rotate-180"
        >
          ▾
        </span>
      </summary>
      <Show when={props.children}>
        <p class="mt-2 text-fine leading-normal text-ink-2">{props.children}</p>
      </Show>
    </details>
  );
}
