import { Show, createUniqueId } from "solid-js";

type Props = {
  label?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** 입력 아래에 표시하고 aria-describedby 로 연결할 오류 문구 */
  error?: string;
  /** 이미 화면에 그린 오류 요소의 id — error 와 함께 쓰지 않는다 */
  describedBy?: string;
  rows?: number;
  min?: string;
  max?: string;
  maxlength?: number;
  inputmode?: "text" | "numeric" | "tel" | "email" | "url" | "search" | "none" | "decimal";
  autocomplete?: string;
  /** 입력 요소 자체를 잡아야 할 때 — 제출 검증에서 포커스를 옮기는 용도 */
  ref?: (el: HTMLInputElement | HTMLTextAreaElement) => void;
  onInput?: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  class?: string;
};

export function Input(props: Props) {
  const id = createUniqueId();
  const errorId = createUniqueId();
  const type = () => props.type ?? "text";
  const invalid = () => props.invalid || !!props.error;
  const describedBy = () => (props.error ? errorId : props.describedBy);
  const controlClass = () =>
    `w-full rounded-card border bg-surface text-body text-ink-1 placeholder:text-ink-2 focus:border-primary focus:bg-surface focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
      invalid() ? "border-danger" : "border-line"
    }`;

  return (
    <div class={`flex w-full flex-col gap-2 ${props.class ?? ""}`}>
      <Show when={props.label}>
        <label class="text-fine font-normal text-ink-2" for={id}>
          {props.label}
        </label>
      </Show>
      <Show
        when={type() === "textarea"}
        fallback={
          <input
            id={id}
            class={`${controlClass()} h-10 px-4`}
            type={type()}
            min={props.min || undefined}
            max={props.max || undefined}
            maxlength={props.maxlength}
            inputmode={props.inputmode || undefined}
            autocomplete={props.autocomplete}
            placeholder={props.placeholder}
            required={props.required}
            disabled={props.disabled}
            value={props.value ?? ""}
            aria-invalid={invalid() ? "true" : undefined}
            aria-describedby={describedBy()}
            ref={props.ref}
            onInput={(event) => props.onInput?.(event.currentTarget.value)}
            onKeyDown={(event) => props.onKeyDown?.(event)}
          />
        }
      >
        <textarea
          id={id}
          class={`${controlClass()} min-h-[72px] resize-y px-4 py-4 leading-normal`}
          rows={props.rows ?? 2}
          maxlength={props.maxlength}
          placeholder={props.placeholder}
          required={props.required}
          disabled={props.disabled}
          value={props.value ?? ""}
          aria-invalid={invalid() ? "true" : undefined}
          aria-describedby={describedBy()}
          ref={props.ref}
          onInput={(event) => props.onInput?.(event.currentTarget.value)}
          onKeyDown={(event) => props.onKeyDown?.(event)}
        />
      </Show>
      <Show when={props.error}>
        <p
          id={errorId}
          class="m-0 text-fine leading-normal text-danger"
          role="alert"
        >
          {props.error}
        </p>
      </Show>
    </div>
  );
}
