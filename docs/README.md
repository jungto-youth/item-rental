# item-rental 문서

정토회 청년 물품 대여 서비스의 문서 지도. 루트 [`README.md`](../README.md)는 프로젝트 소개와
빠른 시작을, 이 문서는 **무엇을 어디서 읽을지**를 맡는다.

## 처음 읽는 순서

1. [프로젝트 개요](overview/project.md) — 목적·역할·현재 범위
2. [대여 규칙](requirements/rental-rules.md) — 재고와 상태 전이의 계약
3. [시스템 개요](architecture/overview.md) — Worker·D1·R2·검색 구조
4. [개발 환경](development/setup.md) — 로컬 실행과 타입 검사

## 문서 지도

| 영역 | 문서 | 답하는 질문 |
| --- | --- | --- |
| 개요 | [프로젝트 개요](overview/project.md) | 무엇을, 누구를 위해, 어디까지 만드는가 |
| 요구사항 | [가입과 로그인](requirements/signup-and-login.md) | 누가 들어올 수 있고 무엇을 등록하는가 |
| 요구사항 | [회원 관리](requirements/member-management.md) | 탈퇴·삭제·역할·허용 목록은 어떻게 동작하는가 |
| 요구사항 | [대여 규칙](requirements/rental-rules.md) | 깨지면 안 되는 재고·승인·반납 계약은 무엇인가 |
| 참조 | [화면과 경로](reference/routes.md) | 어떤 경로가 있고 누가 들어갈 수 있는가 |
| 아키텍처 | [시스템 개요](architecture/overview.md) | 요청이 어디로 흐르고 무엇이 함께 배포되는가 |
| 아키텍처 | [서버와 클라이언트](architecture/server-and-client.md) | 디렉터리와 레이어 규칙은 무엇인가 |
| 아키텍처 | [데이터 모델](architecture/data-model.md) | 테이블·상태·재고 계산식은 무엇인가 |
| 아키텍처 | [검색](architecture/search.md) | 키워드·부분 일치·의미 검색을 어떻게 합치는가 |
| 디자인 | [디자인 시스템](design/design-system.md) | 토큰과 레이아웃 기준은 무엇인가 |
| 디자인 | [컴포넌트](design/components.md) | 컴포넌트 계약과 규격은 무엇인가 |
| 디자인 | [검증](design/validation.md) | 디자인·접근성을 어떻게 검증하는가 |
| 개발 | [개발 환경](development/setup.md) | 로컬에서 어떻게 실행하고 검사하는가 |
| 개발 | [테스트](development/testing.md) | 무엇을 몇 계층으로 검증하는가 |
| 운영 | [배포와 설정](operations/deployment.md) | 어떻게 배포하고 어떤 시크릿이 필요한가 |
| 운영 | [데이터베이스](operations/database.md) | 마이그레이션·시드·백업·모니터링은 어떻게 하는가 |

## 문서 운영 원칙

- `docs/`에는 **확정된 결정과 현재 구현 상태**만 둔다. 제안·TODO·작업 중 메모는 커밋 메시지,
  PR 설명, 저장소 밖 메모에 둔다.
- 같은 사실은 한 문서에만 둔다. 다른 문서는 링크로 가리킨다.
- 값과 문서가 어긋나면 **코드가 맞다**. 특히 디자인 토큰은
  `web/src/styles/tokens.css`, API 계약은 `shared/api-types.ts`, 스키마는
  `migrations-d1/`, 재고 계산은 `shared/stock.ts`가 단일 출처다.
- 동작·인터페이스·스키마·설정이 바뀌면 해당 문서를 같은 변경에서 고친다. 문서에 적힌 계약을
  바꾸지 않는 로컬 리팩터링은 문서를 건드리지 않는다.
