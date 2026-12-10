import Google from '@auth/core/providers/google'
import type { AuthConfig } from '@auth/core'
import type { Bindings } from './types'
import { getDb, type Sql } from './db'

// 로그인 허용 도메인 — 정토회 계정은 허용 목록 없이 들어온다
export const ALLOWED_DOMAIN = '@jungto.org'

// env AUTH_ALLOWED_EMAILS (콤마 구분) → 정규화된 목록. 로그인(signIn)과 세션 확인
// (middleware/auth)이 같은 기준을 쓰도록 여기서만 해석한다.
export function envAllowedEmails(env: Bindings): string[] {
  return (env.AUTH_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

// Auth.js (@auth/core) 구글 OAuth + JWT 세션
// Workers에서 process.env가 없으므로 바인딩 값을 직접 주입한다.
export function authConfig(env: Bindings, req?: Request): AuthConfig {
  const db = () => getDb(env)

  // 127.0.0.1 → localhost 정규화 — Google OAuth redirect_uri 등록 문제.
  // Auth.js는 trustHost:true 일 때 Host 헤더를 그대로 redirect_uri로 쓰는데,
  // Google Cloud Console에는 http://localhost:8787/... 만 등록되어 있고
  // http://127.0.0.1:8787/... 은 등록되어 있지 않아 redirect_uri_mismatch 가 난다.
  // (localhost 와 127.0.0.1 은 다른 origin) — redirectProxyUrl 로 Google에 보낼
  // redirect_uri 를 강제한다. 로컬 개발에서만 치환되고 운영은 영향 없음.
  let redirectProxyUrl: string | undefined
  if (req) {
    const url = new URL(req.url)
    if (url.hostname === '127.0.0.1') {
      redirectProxyUrl = `http://localhost:${url.port || '80'}/api/auth`
    }
  }

  // 로그인 허용 범위 — 정토회 계정(@jungto.org) + 예외 이메일.
  // 예외는 두 곳에서 온다: 어드민 화면에서 관리하는 DB 테이블 allowed_emails (정식 경로),
  // env AUTH_ALLOWED_EMAILS (콤마 구분 — 예외 목록 조회의 폴백; 로그인 자체는 DB 필요).
  const allowedEmails = envAllowedEmails(env)
  // env 만으로 판정 — DB 조회 없이 통과시켜도 되는 경우 걸러내는 1차 관문
  const isEnvAllowed = (email: string) =>
    email.toLowerCase().endsWith(ALLOWED_DOMAIN) || allowedEmails.includes(email.toLowerCase())

  return {
    secret: env.AUTH_SECRET,
    trustHost: true,
    basePath: '/api/auth',
    ...(redirectProxyUrl ? { redirectProxyUrl } : {}), // 127.0.0.1 → localhost 정규화 (로컬 개발 전용)
    session: { strategy: 'jwt' },
    pages: { error: '/login' }, // 로그인 거부 시 SPA 로그인 화면으로 ?error=와 함께 복귀
    providers: [
      Google({
        clientId: env.AUTH_GOOGLE_ID,
        clientSecret: env.AUTH_GOOGLE_SECRET,
        // 브라우저에 로그인된 개인 계정이 자동 선택되는 것을 막음 — 항상 계정 선택부터
        authorization: { params: { prompt: 'select_account' } },
      }),
    ],
    callbacks: {
      // 최초 로그인 시 members 자동 가입 (로그인이 곧 가입, 대기/승인 단계 없음)
      // 정토회 계정이 아니면 허용목록(DB → 없으면 env 폴백)을 확인한다
      async signIn({ user, profile }) {
        // Domain/allow-list checks alone do not prove ownership of an email address.
        if (profile?.email_verified !== true) return false;
        if (!user.email) {
          console.log('로그인 거부 — 이메일 없음')
          return false
        }
        if (!isEnvAllowed(user.email)) {
          const allowed = await db()
            .query('SELECT 1 FROM allowed_emails WHERE email = ?1', [
              user.email.trim().toLowerCase(),
            ])
            .then((rows) => (rows as unknown[]).length > 0)
            .catch((err) => {
              // 여기서 throw 하지 않는다 — members upsert·jwt 콜백이 어차피 DB를 요구하므로
              // DB 장애 시 예외 이메일 로그인은 불가하다. throw 는 같은 결과에 로그만 두 겹으로
              // 남길 뿐. @jungto.org·env 계정은 이 조회를 생략하지만 이후 회원/JWT 쿼리는 DB가 필요하다.
              console.error('allowed_emails 조회 실패 — 폴백 목록만 적용:', err)
              return false
            })
          if (!allowed) {
            // 이메일은 PII라 로그에 남기지 않는다 — 거부 원인 파악에 도메인 여부만으로 충분
            console.log('로그인 거부 — 허용되지 않는 계정 (email 로깅 생략)')
            return false
          }
        }
        try {
          const sql: Sql = db()
          const [existing] = await sql.query<{ id: string; deactivated_at: string | null; registration_deleted_at: string | null }>(
            'SELECT id, deactivated_at, registration_deleted_at FROM members WHERE lower(email) = lower(?1)', [user.email],
          )
          // 등록 정보가 삭제된 행은 이메일이 이미 익명화되어 여기서 조회되지 않는다. 그래도
          // 남아 있는 경우에는 새 가입으로 취급하지 않고 거부한다.
          if (existing?.registration_deleted_at) return '/login?error=AccountDeactivated'
          // 탈퇴는 소프트 삭제다 — 탈퇴 회원이 다시 로그인하면 같은 행을 복구하되,
          // 역할은 일반 회원으로 초기화한다. 대여·관리 이력은 그대로 남고, 기존 세션은
          // 로그인 전까지 계속 무효다.
          if (existing?.deactivated_at) {
            await sql.query(
              `UPDATE members SET deactivated_at = NULL, role = 'user'
                WHERE id = ?1 AND registration_deleted_at IS NULL`,
              [existing.id],
            )
          }
          await sql.query(
            `INSERT INTO members (email, name) VALUES (lower(?1), ?2) ON CONFLICT DO NOTHING`,
            [user.email, user.name ?? ''],
          )
        } catch (err) {
          // DB 실패도 AccessDenied로 포장되어 같은 화면이 뜨므로 로그로 반드시 구분
          console.error('members 생성 실패 (DB 오류 — 허용 계정이 맞음):', err)
          throw err
        }
        return true
      },
      // JWT sub를 members.id로 교체 — 이후 모든 쿼리가 이 값으로 권한 판단 ()
      async jwt({ token, user }) {
        if (user?.email) {
          const rows = (await db().query('SELECT id FROM members WHERE lower(email) = lower(?1)', [
            user.email,
          ])) as { id: string }[]
          if (rows[0]) token.sub = rows[0].id
        }
        return token
      },
    },
  }
}
