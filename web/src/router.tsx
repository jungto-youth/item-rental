import { createSignal, type Component } from "solid-js";
import { session, type SessionUser } from "./context/session";
import { isAffiliationValid } from "../../shared/affiliation";
import { APP_NAME } from "./brand";
import Home from "./pages/home";
import ItemDetail from "./pages/item-detail";
import Login from "./pages/login";
import MyPage from "./pages/mypage";
import MyRentals from "./pages/my-rentals";
import Cart from "./pages/cart";
import Inquiries from "./pages/inquiries";
import InquiryNew from "./pages/inquiry-new";
import InquiryDetail from "./pages/inquiry-detail";
import SignupProfile from "./pages/signup-profile";
import Policy from "./pages/policy";
import Design from "./pages/design";
import NotFound from "./pages/not-found";
import AdminItemForm from "./pages/admin/item-form";
import AdminReservations from "./pages/admin/reservations";
import AdminMembers from "./pages/admin/members";
import AdminInquiries from "./pages/admin/inquiries";

export type PageProps = { params: Record<string, string> };
export type Location = { pathname: string; search: string; hash: string };

type Guard = "session" | "admin";

type RouteDef = {
  pattern: string;
  component: Component<PageProps>;
  guard?: Guard;
  title: (params: Record<string, string>, search: string) => string;
};

export type Match = { route: RouteDef; params: Record<string, string> };

// 연락처가 없는 회원은 역할과 무관하게 이 화면에서 전화번호를 먼저 받는다.
const PROFILE_ROUTE = "/signup/profile";

const routes: RouteDef[] = [
  {
    pattern: "/",
    component: Home,
    guard: "session",
    title: () => `물품 현황 — ${APP_NAME}`,
  },
  {
    pattern: "/items/new",
    component: AdminItemForm,
    guard: "admin",
    title: () => `물품 등록 — ${APP_NAME}`,
  },
  {
    pattern: "/items/:id/edit",
    component: AdminItemForm,
    guard: "admin",
    title: () => `물품 수정 — ${APP_NAME}`,
  },
  {
    pattern: "/items/:id",
    component: ItemDetail,
    guard: "session",
    title: () => `물품 상세 — ${APP_NAME}`,
  },
  {
    pattern: "/login",
    component: Login,
    title: () => `로그인 — ${APP_NAME}`,
  },
  {
    pattern: "/mypage",
    component: MyPage,
    guard: "session",
    title: () => `내 정보 — ${APP_NAME}`,
  },
  {
    pattern: "/my/rentals",
    component: MyRentals,
    guard: "session",
    title: () => `대여 내역 — ${APP_NAME}`,
  },
  {
    pattern: "/cart",
    component: Cart,
    guard: "session",
    title: () => `장바구니 — ${APP_NAME}`,
  },
  {
    pattern: "/inquiries",
    component: Inquiries,
    guard: "session",
    title: () => `문의 내역 — ${APP_NAME}`,
  },
  {
    // :id 보다 먼저 등록 — "new"가 id로 해석되지 않게 한다.
    pattern: "/inquiries/new",
    component: InquiryNew,
    guard: "session",
    title: () => `문의하기 — ${APP_NAME}`,
  },
  {
    pattern: "/inquiries/:id",
    component: InquiryDetail,
    guard: "session",
    title: () => `문의 상세 — ${APP_NAME}`,
  },
  {
    pattern: "/signup/profile",
    component: SignupProfile,
    guard: "session",
    title: () => `프로필 등록 — ${APP_NAME}`,
  },
  {
    pattern: "/design",
    component: Design,
    title: () => `디자인 시스템 — ${APP_NAME}`,
  },
  {
    pattern: "/admin/reservations",
    component: AdminReservations,
    guard: "admin",
    title: () => `대여 관리 — ${APP_NAME}`,
  },
  {
    pattern: "/admin/members",
    component: AdminMembers,
    guard: "admin",
    title: () => `회원 관리 — ${APP_NAME}`,
  },
  {
    pattern: "/admin/inquiries",
    component: AdminInquiries,
    guard: "admin",
    title: () => `문의 관리 — ${APP_NAME}`,
  },
  {
    pattern: "/policy/:kind",
    component: Policy,
    title: (_params, search) =>
      new URLSearchParams(search).get("kind") === "terms" ||
      _params.kind === "terms"
        ? `이용약관 — ${APP_NAME}`
        : `개인정보 처리방침 — ${APP_NAME}`,
  },
];

const fallbackRoute: RouteDef = {
  pattern: "*",
  component: NotFound,
  title: () => `페이지를 찾을 수 없습니다 — ${APP_NAME}`,
};

function readLocation(): Location {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  };
}

function keyOf(loc: Location): string {
  return loc.pathname + loc.search;
}

function normalize(path: string): string {
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path;
}

function matchRoute(pathname: string): Match {
  const path = normalize(pathname);
  const segments = path.split("/").filter(Boolean);

  for (const route of routes) {
    const patternSegments = route.pattern.split("/").filter(Boolean);
    if (patternSegments.length !== segments.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < patternSegments.length; i++) {
      const pattern = patternSegments[i];
      if (pattern.startsWith(":")) {
        params[pattern.slice(1)] = decodeURIComponent(segments[i]);
      } else if (pattern !== segments[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route, params };
  }
  return { route: fallbackRoute, params: {} };
}

const [location, setLocation] = createSignal<Location>(readLocation());
const [match, setMatch] = createSignal<Match | null>(null);
const [pending, setPending] = createSignal(false);

export { location, match, pending };

// ===== 스크롤 위치 =====
const SCROLL_STORE_LIMIT = 50;
const scrollStore = new Map<string, number>();
let currentKey = keyOf(readLocation());
let popstateEntry = false;

function saveScroll(key: string, top: number) {
  if (scrollStore.size >= SCROLL_STORE_LIMIT && !scrollStore.has(key)) {
    const oldest = scrollStore.keys().next().value;
    if (oldest !== undefined) scrollStore.delete(oldest);
  }
  scrollStore.set(key, top);
}

function scrollToPreserving(top: number) {
  let tries = 0;
  const apply = () => {
    window.scrollTo(0, top);
    const maxTop = document.documentElement.scrollHeight - window.innerHeight;
    if (top > maxTop && tries++ < 20) {
      requestAnimationFrame(apply);
      return;
    }
    scrollStore.set(keyOf(readLocation()), window.scrollY);
  };
  apply();
}

export function syncScrollKey() {
  currentKey = keyOf(readLocation());
}

// ===== 내비게이션 =====
let seq = 0;

function redirectTo(path: string) {
  const u = new URL(path, window.location.origin);
  window.history.replaceState({}, "", u.pathname + u.search + u.hash);
  popstateEntry = false;
  void resolve();
}

// 로그인 화면 경로 — 보던 화면을 next 로 넘겨 로그인 뒤 돌아오게 한다.
// '/' 는 로그인 기본 목적지와 같으니 URL 을 불필요하게 늘리지 않는다.
function loginPath(target: Location): string {
  const params = new URLSearchParams();
  if (session.unreachable()) params.set("error", "SessionUnavailable");
  const nextPath = target.pathname + target.search + target.hash;
  if (nextPath !== "/") params.set("next", nextPath);
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

// 프로필 등록 경로 — '/mypage' 는 프로필 저장의 기본 목적지라 next 를 붙이지 않는다.
function profilePath(target: Location): string {
  const params = new URLSearchParams();
  const nextPath = target.pathname + target.search + target.hash;
  if (nextPath !== "/mypage") params.set("next", nextPath);
  const query = params.toString();
  return query ? `${PROFILE_ROUTE}?${query}` : PROFILE_ROUTE;
}

// 가드 판정 — 통과하면 null, 아니면 이동할 경로를 돌려준다.
// 프로필 화면 자체는 막지 않는다(입력 후 저장하면 다음 이동부터 통과).
function redirectFor(
  user: SessionUser | null,
  target: Location,
  next: Match,
): string | null {
  if (!user) return loginPath(target);
  if (next.route.guard === "admin" && user.role !== "admin") {
    return "/?role=denied";
  }
  if (
    (!user.phone || !isAffiliationValid(user.affiliation)) &&
    next.route.pattern !== PROFILE_ROUTE
  ) {
    return profilePath(target);
  }
  return null;
}

async function resolve() {
  const my = ++seq;
  const target = readLocation();
  const next = matchRoute(target.pathname);
  const guard = next.route.guard;

  let user: SessionUser | null = null;
  // 캐시로 그렸는지 — 캐시일 때만 백그라운드에서 최신 권한을 다시 확인한다.
  const cached = guard ? session.user() : null;
  let revalidated = false;

  if (guard) {
    user = cached;
    // 캐시가 없으면 첫 진입이거나 로그아웃 확정 — 이때만 네트워크를 기다린다.
    if (!user) {
      setPending(true);
      user = await session.ensure();
      if (my !== seq) return;
      setPending(false);
    }
    // 캐시상 관리자 권한이 없으면 한 번 새로 읽어 승격을 즉시 반영한다.
    // (서버는 어차피 매 요청 권한을 확인하므로, 여기서는 화면 진입만 막지 않는다)
    if (user && guard === "admin" && user.role !== "admin") {
      setPending(true);
      user = await session.refresh();
      revalidated = true;
      if (my !== seq) return;
      setPending(false);
    }
    const redirect = redirectFor(user, target, next);
    if (redirect) {
      redirectTo(redirect);
      return;
    }
  }

  if (my !== seq) return;
  setPending(false);

  const fromPopstate = popstateEntry;
  popstateEntry = false;
  const nextKey = keyOf(target);
  const saved = fromPopstate ? scrollStore.get(nextKey) : undefined;

  setLocation(target);
  setMatch(next);
  currentKey = nextKey;

  if (saved !== undefined) scrollToPreserving(saved);
  else window.scrollTo(0, 0);

  // 캐시로 그린 보호 화면은 최신 권한을 백그라운드에서 확인한다.
  // 강등·세션 만료로 가드가 깨지면 지금 화면에서 이탈시킨다 — 화면은 이미 떠 있다.
  if (guard && cached && !revalidated) {
    void session.refresh().then((fresh) => {
      if (my !== seq) return;
      const redirect = redirectFor(fresh, target, next);
      if (redirect) redirectTo(redirect);
    });
  }
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const u = new URL(path, window.location.origin);
  const target = u.pathname + u.search + u.hash;
  const here = window.location.pathname + window.location.search + window.location.hash;
  if (target === here) return;
  saveScroll(currentKey, window.scrollY);
  if (opts.replace) window.history.replaceState({}, "", target);
  else window.history.pushState({}, "", target);
  void resolve();
}

export function goBack() {
  if (window.history.length > 1) window.history.back();
  else navigate("/");
}

window.addEventListener("popstate", () => {
  popstateEntry = true;
  saveScroll(currentKey, window.scrollY);
  void resolve();
});

// 링크 클릭 가로채기 — 같은 출처의 일반 링크만 SPA 이동으로 바꾼다.
document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const anchor = (event.target as Element | null)?.closest?.(
    "a[href]",
  ) as HTMLAnchorElement | null;
  if (!anchor) return;
  if (anchor.target && anchor.target !== "_self") return;
  if (anchor.hasAttribute("download")) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  const same =
    url.pathname === window.location.pathname &&
    url.search === window.location.search;
  // 같은 화면의 목차 앵커는 브라우저 기본 스크롤을 쓴다.
  if (same && url.hash) return;
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});

export function titleFor(loc: Location): string {
  const next = matchRoute(loc.pathname);
  return next.route.title(next.params, loc.search);
}

void resolve();
