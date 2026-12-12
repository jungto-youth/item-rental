import { Show, createEffect, createSignal, createUniqueId } from "solid-js";
import type { JSX } from "@solidjs/web";

type Props = {
  open: boolean;
  title: string;
  maxWidth?: string;
  onClose: () => void;
  children?: JSX.Element;
  footer?: JSX.Element;
};

const stack: string[] = [];
let bodyLocks = 0;
let previousOverflow = "";

export function Modal(props: Props) {
  const titleId = createUniqueId();
  let panel: HTMLDivElement | undefined;
  let scrollArea: HTMLDivElement | undefined;
  let resizeObserver: ResizeObserver | undefined;
  const [scrollable, setScrollable] = createSignal(false);
  const [atBottom, setAtBottom] = createSignal(true);

  // 내용이 실제로 넘칠 때만 하단 페이드를 보여 준다. 바닥에 닿으면 숨긴다.
  const updateScroll = () => {
    const area = scrollArea;
    if (!area) return;
    const overflowing = area.scrollHeight > area.clientHeight + 1;
    setScrollable(overflowing);
    setAtBottom(
      !overflowing ||
        area.scrollTop + area.clientHeight >= area.scrollHeight - 1,
    );
  };

  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      queueMicrotask(() => {
        updateScroll();
        if (!scrollArea) return;
        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(updateScroll);
        resizeObserver.observe(scrollArea);
        for (const child of Array.from(scrollArea.children)) {
          resizeObserver.observe(child);
        }
      });
      return () => {
        resizeObserver?.disconnect();
        resizeObserver = undefined;
        setScrollable(false);
        setAtBottom(true);
      };
    },
  );

  const focusables = () =>
    panel
      ? Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.offsetParent !== null)
      : [];

  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      stack.push(titleId);
      if (bodyLocks++ === 0) {
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
      }
      const previousFocus = document.activeElement as HTMLElement | null;
      queueMicrotask(() => {
        if (!props.open) return;
        (
          panel?.querySelector<HTMLElement>("[data-autofocus]") ??
          focusables()[0] ??
          panel
        )?.focus();
      });

      const onKeyDown = (event: KeyboardEvent) => {
        if (stack[stack.length - 1] !== titleId) return;
        if (event.key === "Escape") {
          event.preventDefault();
          props.onClose();
          return;
        }
        if (event.key !== "Tab") return;
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      };
      window.addEventListener("keydown", onKeyDown);

      return () => {
        window.removeEventListener("keydown", onKeyDown);
        const at = stack.indexOf(titleId);
        if (at >= 0) stack.splice(at, 1);
        if (--bodyLocks === 0) document.body.style.overflow = previousOverflow;
        previousFocus?.focus();
      };
    },
  );

  return (
    <Show when={props.open}>
      <div
        class="fixed inset-0 z-[100] flex items-center justify-center bg-overlay p-6 backdrop-blur-[3px] animate-[fadeIn_0.15s_ease-out]"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) props.onClose();
        }}
      >
        <div
          ref={panel}
          class="flex max-h-[90vh] w-full flex-col gap-4 overflow-hidden rounded-card border-0 bg-surface p-6 text-ink-1 shadow-modal"
          style={{ "max-width": props.maxWidth ?? "500px" }}
          role="dialog"
          tabindex="-1"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div class="mb-2 flex items-center justify-between p-0">
            <h3
              class="m-0 text-heading font-semibold tracking-tight"
              id={titleId}
            >
              {props.title}
            </h3>
          </div>
          <div
            ref={scrollArea}
            class="modal-scroll-area min-h-0 flex-1 overflow-y-auto p-0 leading-normal"
            onScroll={updateScroll}
          >
            {props.children}
            <Show when={scrollable() && !atBottom()}>
              <div
                class="modal-scroll-cue pointer-events-none sticky bottom-0 -mt-8 h-8 bg-linear-to-t from-surface to-transparent"
                aria-hidden="true"
              />
            </Show>
          </div>
          <Show when={props.footer}>
            <div class="flex items-center justify-end gap-2 p-0">
              {props.footer}
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
}
