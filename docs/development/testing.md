# 테스트

단위·통합·브라우저 3계층 테스트와 CI.

## 계층

| 층 | 무엇을 검증하나 | 명령 |
| --- | --- | --- |
| 단위 | "어떤 SQL을 날리는가" — 가짜 DB 스텁 · 웹 순수 로직(오류 문구 등) | `npm test` |
| 통합 | "그 SQL이 실제로 무슨 행동을 하는가" — 메모리 SQLite에 `migrations-d1/` 적용 | `npm test` |
| 브라우저 | 실제 렌더링·multipart·코덱·접근성 | `npm run test:web` · `npm run test:photos` |

```bash
npm test              # 단위 + 통합 (DB 불필요)
npm run test:web      # Vite dev 서버로 SPA 스모크 + axe
npm run test:photos   # 사진 파이프라인 (Chromium 필요)
```

- 테스트는 `server/tests/*_test.ts`(서버·SQL)와 `web/src/**/*_test.ts`(웹 순수 로직)에
  있고 `vitest.config.ts`가 두 경로를 포함한다.
- 통합 테스트는 메모리 SQLite에 마이그레이션을 적용해 실제 SQL 동작을 확인한다.
- 브라우저 테스트는 `chromium`을 설치해야 한다.

```bash
npx playwright install chromium
```

## 브라우저 테스트

`npm run test:web`은 고정 fixture API로 SPA를 열고 화면 진입·핵심 상호작용·콘솔 오류·
접근성을 확인한다.

- 390 / 768 / 1024 / 1280px 폭에서 스크린샷을 `web/tests/visual/current/`에 남긴다.
  이 파일은 커밋하지 않는다.
- `ko-KR` 로케일로 찍는다. 네이티브 date input 같은 브라우저 UI가 로케일을 따르기 때문이다.
- axe로 WCAG 2.2 AA를 스캔하고 critical·serious 위반이 있으면 실패한다.
- 기준선 비교는 브라우저/OS에 민감해 자동화하지 않았다. 같은 환경의 로컬에서 비교한다.

## CI

`.github/workflows/ci.yml`이 `main` 푸시와 PR에서 다음을 실행한다.

1. `npm ci`
2. `npm run check`
3. `npm test`
4. Playwright Chromium 설치
5. `npm run test:web` (브라우저 스모크 + axe)
6. `npm run test:photos` (사진 리사이즈·썸네일·회전)
7. 스크린샷을 `visual-current` artifact로 7일 보관
8. `npm run build`
9. `npm run check:production`

## 관련 문서

- [개발 환경](setup.md)
- [디자인 검증](../design/validation.md)
- [배포와 설정](../operations/deployment.md)
