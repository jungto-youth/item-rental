import { For, Show, createUniqueId } from "solid-js";
import { ChevronDownIcon } from "../icons";

type Option = string;

type Props = {
  label?: string;
  value?: string;
  options: readonly Option[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** 입력 아래에 표시하고 aria-describedby 로 연결할 오류 문구 */
  error?: string;
  /** 이미 화면에 그린 오류 요소의 id — error 와 함께 쓰지 않는다 */
  describedBy?: string;
  class?: string;
  onChange?: (value: string) => void;
};

// Input 과 같은 모양의 공용 select — 지부·지회·모둠처럼 정해진 목록에서 고를 때 쓴다.
export function Select(props: Props) {
  const id = createUniqueId();
  const errorId = createUniqueId();
  const invalid = () => props.invalid || !!props.error;
  const describedBy = () => (props.error ? errorId : props.describedBy);
  const controlClass = () =>
    `h-10 w-full cursor-pointer appearance-none rounded-card border bg-surface px-4 pr-10 text-body text-ink-1 focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
      invalid() ? "border-danger" : "border-line"
    }`;

  return (
    <div class={`flex w-full flex-col gap-2 ${props.class ?? ""}`}>
      <Show when={props.label}>
        <label class="text-fine font-normal text-ink-2" for={id}>
          {props.label}
        </label>
      </Show>
      <Show when={props.options} keyed>
        {(options) => (
          <span class="relative block">
            <select
              id={id}
              class={controlClass()}
              required={props.required}
              disabled={props.disabled}
              value={props.value ?? ""}
              aria-invalid={invalid() ? "true" : undefined}
              aria-describedby={describedBy()}
              onChange={(event) => props.onChange?.(event.currentTarget.value)}
            >
              <Show when={props.placeholder}>
                <option value="" disabled>
                  {props.placeholder}
                </option>
              </Show>
              <For each={options}>
                {(option) => <option value={option}>{option}</option>}
              </For>
            </select>
            <span
              class="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-ink-3 [&_svg]:block [&_svg]:size-4"
              aria-hidden="true"
            >
              <ChevronDownIcon />
            </span>
          </span>
        )}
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
