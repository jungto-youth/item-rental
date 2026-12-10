import { Show, createSignal, onSettled } from "solid-js";
import { session } from "../context/session";
import { location, navigate } from "../router";
import { APP_NAME, APP_NAME_SHORT } from "../brand";
import { BrandLogo } from "./brand-logo";
import { ChevronDownIcon } from "./icons";

type NavItem = { href: string; label: string };

export function AppHeader() {
  const [menuOpen, setMenuOpen] = createSignal(false);
  let root: HTMLDivElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;

  const user = () => session.user();
  const route = () => location().pathname;

  // 모든 역할이 쓰는 메뉴 — 모바일에서도 상단에 그대로 보인다.
  const primaryNavItems = (): NavItem[] => {
    if (!user()) return [];
    return [
      { href: "/", label: "물품 현황" },
      // 관리자도 회원과 같은 장바구니를 쓴다 — 대여는 역할과 무관하다.
      { href: "/cart", label: "장바구니" },
      // 관리자도 내가 빌린 물품을 확인할 수 있어야 한다. 관리자 메뉴(대여 관리)와
      // 별개로 '대여 내역'을 항상 둔다 — 예전에는 관리자에게서 이 진입점이 사라져
      // 대여 내역에 들어갈 방법이 없었다 (BACKLOG B-02).
      { href: "/my/rentals", label: "대여 내역" },
    ];
  };

  // 관리자 메뉴 — 데스크톱은 상단 내비, 모바일은 계정 메뉴에 모은다.
  // 모바일 상단에서 가로 스크롤에 숨어 발견되지 않던 문제를 없앤다.
  const adminNavItems = (): NavItem[] => {
    if (user()?.role !== "admin") return [];
    return [
      { href: "/admin/reservations", label: "대여 관리" },
      { href: "/admin/members", label: "회원 관리" },
      { href: "/admin/inquiries", label: "문의 관리" },
    ];
  };

  const isActive = (href: string) => {
    const path = route();
    if (href === "/") return path === "/" || path.startsWith("/items");
    return path === href || path.startsWith(`${href}/`);
  };

  const accountLabel = () => user()?.name || user()?.email || "";
  const accountInitial = () => accountLabel().trim().charAt(0).toUpperCase();

  // 공개 화면에서 직접 로그인해도 보던 화면으로 돌아오게 한다.
  const loginHref = () => {
    const { pathname, search, hash } = location();
    const here = pathname + search + hash;
    return here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`;
  };

  const signOut = async () => {
    setMenuOpen(false);
    try {
      const csrfRes = await fetch("/api/auth/csrf", {
        signal: AbortSignal.timeout(10_000),
      });
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      await fetch("/api/auth/signout", {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Auth-Return-Redirect": "1",
        },
        body: new URLSearchParams({ csrfToken }),
      });
    } catch {
      // 네트워크 오류 — 로컬 세션은 비운다
    }
    session.clear();
    await session.refresh();
    navigate("/");
  };

  onSettled(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menuOpen()) return;
      if (root && !event.composedPath().includes(root)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menuOpen()) return;
      setMenuOpen(false);
      trigger?.focus();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  const navLinkClass = (href: string) =>
    `flex h-full shrink-0 items-center border-b-2 text-14 whitespace-nowrap no-underline hover:text-ink-1 ${
      isActive(href)
        ? "border-primary font-semibold text-ink-1"
        : "border-transparent text-ink-2"
    }`;

  return (
    <header class="sticky top-0 z-40 h-14 border-b border-line bg-surface md:h-16">
      <div class="mx-auto flex h-full w-full max-w-layout items-center gap-4 px-4 md:gap-6">
        <a
          href="/"
          class="flex shrink-0 items-center no-underline"
          aria-label={`${APP_NAME} — 홈`}
        >
          <BrandLogo />
          {/* 모바일은 로고만 — 메뉴·계정 버튼과 겹치지 않게 데스크톱에서만 축약명을 보인다. */}
          <span class="ml-2 hidden text-body font-semibold tracking-tight text-ink-1 lg:inline">
            {APP_NAME_SHORT}
          </span>
        </a>

        <Show
          when={user()}
          fallback={
            <a
              class="ml-auto flex h-10 items-center rounded-card border border-primary-strong bg-primary-strong px-3 text-14 font-semibold tracking-tight text-white no-underline hover:border-primary-deep hover:bg-primary-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-1"
              href={loginHref()}
            >
              로그인
            </a>
          }
        >
          <nav
            class="flex min-w-0 items-stretch gap-4 self-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="주 메뉴"
          >
            <Show when={user()}>
              {primaryNavItems().map((item) => (
                <a
                  href={item.href}
                  class={navLinkClass(item.href)}
                  aria-current={isActive(item.href) ? "page" : undefined}
                >
                  {item.label}
                </a>
              ))}
              {adminNavItems().map((item) => (
                <a
                  href={item.href}
                  class={`${navLinkClass(item.href)} max-lg:hidden`}
                  aria-current={isActive(item.href) ? "page" : undefined}
                >
                  {item.label}
                </a>
              ))}
            </Show>
          </nav>

          <div class="relative ml-auto shrink-0" ref={root}>
            <button
              type="button"
              ref={trigger}
              class="flex h-10 cursor-pointer items-center gap-2 rounded-pill text-body text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-1"
              aria-expanded={menuOpen() ? "true" : "false"}
              aria-controls="account-menu"
              aria-label={`계정 메뉴 — ${accountLabel()}`}
              title="계정 메뉴"
              onClick={() => setMenuOpen((open) => !open)}
              onKeyDown={(event) => {
                // 팝오버는 menu 역할이 아니므로 화살표 이동을 약속하지 않는다.
                // 다만 ArrowDown 으로 열어 첫 항목으로 포커스를 옮기면 키보드 진입이 빠르다.
                if (event.key !== "ArrowDown") return;
                event.preventDefault();
                setMenuOpen(true);
                queueMicrotask(() => {
                  panel?.querySelector<HTMLElement>("a, button")?.focus();
                });
              }}
            >
              <span
                class="flex size-8 items-center justify-center rounded-pill bg-primary-soft text-fine font-semibold text-primary-strong"
                aria-hidden="true"
              >
                {accountInitial()}
              </span>
              <span class="max-w-[140px] truncate text-body text-ink-2 max-md:hidden">
                {accountLabel()}
              </span>
              <ChevronDownIcon class="size-4 shrink-0 text-ink-2" />
            </button>
            <Show when={menuOpen()}>
              <div
                id="account-menu"
                ref={panel}
                class="absolute top-[calc(100%+8px)] right-0 z-20 min-w-[176px] overflow-hidden rounded-card border border-line bg-surface shadow-menu"
                role="group"
                aria-label="계정 메뉴"
              >
                <a
                  href="/mypage"
                  class="block w-full p-4 text-left text-14 text-ink-1 no-underline hover:bg-surface-muted"
                  onClick={() => setMenuOpen(false)}
                >
                  내 정보
                </a>
                <a
                  href="/my/rentals"
                  class="block w-full p-4 text-left text-14 text-ink-1 no-underline hover:bg-surface-muted"
                  onClick={() => setMenuOpen(false)}
                >
                  대여 내역
                </a>
                <a
                  href="/inquiries"
                  class="block w-full p-4 text-left text-14 text-ink-1 no-underline hover:bg-surface-muted"
                  onClick={() => setMenuOpen(false)}
                >
                  문의 내역
                </a>
                <Show when={adminNavItems().length > 0}>
                  {/* 모바일 상단 내비에서 숨긴 관리자 메뉴를 여기서 노출한다. */}
                  <div class="border-t border-line lg:hidden">
                    <p class="m-0 px-4 pt-3 pb-1 text-12 font-semibold text-ink-2">
                      관리
                    </p>
                    {adminNavItems().map((item) => (
                      <a
                        href={item.href}
                        class="block w-full p-4 text-left text-14 text-ink-1 no-underline hover:bg-surface-muted"
                        onClick={() => setMenuOpen(false)}
                      >
                        {item.label}
                      </a>
                    ))}
                  </div>
                </Show>
                <button
                  type="button"
                  class="block w-full cursor-pointer border-0 bg-transparent p-4 text-left text-14 text-danger hover:bg-surface-muted"
                  onClick={() => void signOut()}
                >
                  로그아웃
                </button>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </header>
  );
}
