import { Show, createSignal, onSettled } from "solid-js";
import { api } from "../api/client";
import { errorText } from "../api/error-text";
import { BrandLogo } from "../components/brand-logo";
import { Button } from "../components/ui/button";
import { APP_NAME } from "../brand";
import { nextPathFromSearch } from "../utils/next-path";

export default function Login() {
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const [localTestLogin, setLocalTestLogin] = createSignal(false);
  const [developmentConfigured, setDevelopmentConfigured] = createSignal(false);
  const [developmentCode, setDevelopmentCode] = createSignal("");
  // 보호 화면에서 넘어온 경우 로그인 뒤 그 화면으로 돌아간다.
  const nextPath = nextPathFromSearch(window.location.search, "/");

  // 오류 파라미터만 지우고 next 는 남긴다 — 다시 시도해도 목적지가 유지된다.
  const clearError = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  };

  onSettled(() => {
    void loadLocalTestLogin();
    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");
    if (error === "AccessDenied" || error === "denied") {
      setMessage("정토회 계정(@jungto.org) 또는 관리자가 허용한 계정으로 로그인해 주세요");
      clearError();
    } else if (error === "AccountDeactivated") {
      setMessage("등록 정보가 삭제된 계정입니다. 관리자에게 문의해 주세요");
      clearError();
    } else if (error === "SessionUnavailable") {
      setMessage("로그인 상태를 확인할 수 없습니다. 연결 상태를 확인하고 다시 시도해 주세요");
      clearError();
    }
  });

  const loadLocalTestLogin = async () => {
    try {
      const result = await api<{ enabled: boolean; configured?: boolean }>(
        "/api/dev/login",
      );
      setLocalTestLogin(result.enabled);
      setDevelopmentConfigured(result.configured === true);
    } catch {
      setLocalTestLogin(false);
    }
  };

  const signIn = async () => {
    setBusy(true);
    setMessage("");
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      const res = await fetch("/api/auth/signin/google", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Auth-Return-Redirect": "1",
        },
        body: new URLSearchParams({
          csrfToken,
          callbackUrl: window.location.origin + nextPath,
        }),
      });
      const { url } = (await res.json()) as { url?: string };
      if (!url) throw new Error("로그인 URL을 받지 못했습니다");
      window.location.assign(url);
    } catch (err) {
      setMessage(errorText(err, "로그인에 실패했습니다"));
      setBusy(false);
    }
  };

  const signInLocalTest = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy() || !developmentConfigured()) return;
    setBusy(true);
    setMessage("");
    try {
      await api("/api/dev/login", {
        method: "POST",
        body: JSON.stringify({ code: developmentCode() }),
      });
      setDevelopmentCode("");
      window.location.assign(nextPath);
    } catch (err) {
      setMessage(errorText(err, "테스트 로그인에 실패했습니다"));
      setBusy(false);
    }
  };

  return (
    <div class="page-login block">
      <div class="box-border flex min-h-dvh flex-col items-center justify-center p-4">
        <div class="flex w-full max-w-onboarding flex-col items-center text-center">
          <div class="flex flex-col items-center">
            <BrandLogo size="lg" />
            <h1 class="mt-2 text-page-title font-bold tracking-tight text-ink-1">{APP_NAME}</h1>
            <p class="mt-2 max-w-[280px] text-body leading-normal text-ink-2">
              필요한 물건을 빌리고,
              <br />
              다 쓰면 돌려주세요.
            </p>
          </div>

          <p class="mt-6 w-full rounded-card border border-line bg-surface px-4 py-2 text-fine leading-normal text-ink-2">
            정토회 계정(<span class="font-medium text-ink-1">@jungto.org</span>) 또는
            관리자가 허용한 계정만 로그인할 수 있습니다.
            <br />
            예외 계정은 관리자에게 문의해 주세요.
          </p>

          <button class="mt-4 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-card border border-line-strong bg-surface px-3 text-14 font-medium text-ink-1 transition-colors enabled:hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" type="button" disabled={busy()} onClick={() => void signIn()}>
            <svg class="size-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v2.98h3.88c2.27-2.09 3.54-5.17 3.54-8.8Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.96-1.07 7.95-2.93l-3.88-2.98c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.57.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
              />
            </svg>
            {busy() ? "이동 중…" : "Google로 계속하기"}
          </button>

          <p class="mt-2 text-fine leading-normal text-danger empty:hidden" role="alert" aria-live="polite">
            {message()}
          </p>

          <p class={`mt-4 text-fine leading-normal text-ink-2 ${message() ? "hidden" : ""}`}>
            처음 로그인하면 회원으로 시작합니다.
            <br />
            관리자 지정은 기존 관리자가 합니다.
          </p>

          <Show when={localTestLogin()}>
            <form class="mt-6 flex w-full flex-col gap-2 border-t border-dashed border-line-strong pt-6" onSubmit={signInLocalTest}>
              <label for="dev-code">
                테스트 접근 코드
                <input
                  id="dev-code"
                  type="password"
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  minlength="32"
                  maxlength="128"
                  required
                  placeholder="접근 코드 입력"
                  value={developmentCode()}
                  onInput={(event) => setDevelopmentCode(event.currentTarget.value)}
                />
              </label>
              <Show when={!developmentConfigured()}>
                <p class="mt-2 text-fine leading-normal text-danger empty:hidden" role="status">
                  .dev.vars에 무작위 DEV_LOGIN_CODE(32자 이상)를 설정하고 개발 서버를
                  다시 실행해 주세요
                </p>
              </Show>
              <Button
                variant="secondary"
                type="submit"
                loading={busy()}
                disabled={!developmentConfigured()}
              >
                로컬 테스트 관리자 로그인
              </Button>
            </form>
          </Show>
        </div>

        <footer class="mt-10 flex items-center gap-2 text-fine text-ink-2">
          <a class="text-ink-2 no-underline hover:text-ink-1 hover:underline" href="/policy/terms">이용약관</a>
          <span aria-hidden="true" class="text-line-strong">·</span>
          <a class="text-ink-2 no-underline hover:text-ink-1 hover:underline" href="/policy/privacy">개인정보 처리방침</a>
        </footer>
      </div>
    </div>
  );
}
