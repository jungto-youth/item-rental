import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";

export function PageHeader(props: {
  title: string;
  subtitle?: string;
  action?: JSX.Element;
  /** 액션 묶음에 붙일 클래스 — 모바일에서 하단 바로 대체할 때 숨긴다 */
  actionClass?: string;
}) {
  return (
    <div class="mb-6 block">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0">
          <h1 class="m-0 text-page-title font-bold tracking-tight text-ink-1">
            {props.title}
          </h1>
          <Show when={props.subtitle}>
            <p class="mt-2 text-fine leading-normal text-ink-2">
              {props.subtitle}
            </p>
          </Show>
        </div>
        <Show when={props.action}>
          <div class={`flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:min-w-0 max-sm:[&>*]:flex-1 ${props.actionClass ?? ""}`}>
            {props.action}
          </div>
        </Show>
      </div>
    </div>
  );
}
