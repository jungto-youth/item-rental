# 디자인 검증

디자인 토큰과 접근성을 어떤 명령으로 검증하는지. 테스트 계층 전체는
[테스트](../development/testing.md)를 본다.

## 명령

```bash
npm run check              # tsc(web·server·tests·scripts) + 디자인 토큰 검사
npm test                   # 단위·통합 (DB 불필요)
npm run test:web           # 390/768/1024/1280 브라우저 스모크 + axe
npm run build && npm run check:production
```

`npm run check`의 마지막 단계인 `node web/scripts/check-design.mjs`가 디자인 토큰 검사다.
`web/src`의 클래스에서 다음을 찾으면 실패한다.

- 간격 눈금 밖의 `p-*`·`m-*`·`gap-*`·`space-*` 값과 `p-[13px]` 같은 임의 px
- 글자 크기 눈금 밖의 `text-*` 값, `text-[13px]` 같은 임의 px, 기본 행간이 아닌 `leading-*`
- 기본 Tailwind 팔레트 색 클래스(`bg-gray-100` 같은 값)와 임의 hex·`rgba()` 색 클래스

## 브라우저 검증

`npm run test:web`은 고정 fixture API로 실제 SPA를 Chromium에서 열고, 주요 화면을
390 / 768 / 1024 / 1280px 폭으로 확인한다. 1024px는 2열 셸이 갈라지는 경계다.

- 스크린샷은 `web/tests/visual/current/`에 남고 커밋하지 않는다.
- 스크린샷은 `ko-KR` 로케일(`--lang=ko-KR`)로 찍는다. 네이티브 date input 같은 브라우저
  UI가 로케일을 따르기 때문이다.
- 기준선은 **같은 브라우저/OS에서만** 일치한다. 다른 환경에서 갱신하면 전부 어긋난다.
- 접근성 기준은 WCAG 2.2 AA다. 주요 화면을 axe로 스캔하고 critical·serious 위반이 있으면
  실패한다.
- CI는 이 스크린샷을 `visual-current` artifact로 7일 보관한다. 픽셀 비교는 하지 않는다.

## 현재 한계

- 시각 회귀 비교는 자동화되어 있지 않다. 같은 브라우저/OS의 로컬에서 눈으로 비교한다.
- 사용성 테스트는 아직 하지 않았다.
- 상세 화면의 사진 없음 상태는 밀도 조정 여지가 있다.

## 참고

- [NN/g — Design Systems 101](https://www.nngroup.com/articles/design-systems-101/)
- [NN/g — Aesthetic and Minimalist Design](https://www.nngroup.com/articles/aesthetic-minimalist-design/)
- [Martin Fowler — Design Token-Based UI Architecture](https://martinfowler.com/articles/design-token-based-ui-architecture.html)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- 참고 시스템: Web Awesome(Lit), Nord, GOV.UK, Open Props
