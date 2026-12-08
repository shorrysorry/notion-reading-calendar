# 노션 독서 캘린더 위젯 · 구현 명세 v2.1

## 0. 진행 현황 (2026-12-08 기준)

> 다시 시작할 때 이 절부터 읽는다. 아래 §1~§12는 명세 원문이고, 구현하면서 명세와 달라진 점은 0-3에 모았다.

### 0-1. 어디까지 됐나

| §10 순서 | 작업 | 상태 | 커밋 | 검수 |
|---|---|---|---|---|
| 1 | 날짜 유틸, 정규화·중복 정리, 구간 배치 | ✅ 완료 | `30b5dea` | U01~U09 단위 테스트 16개 통과 |
| 2 | 데모 어댑터, API, 월간 UI | ✅ 완료 | `b308a53` | W01~W04 + 추가 3개, 브라우저 테스트 13개 통과 |
| — | Vercel 데모 배포 + 노션 임베드 시험 | ⏳ **사용자 진행 예정** | — | 0-2의 1번 |
| 3 | 로컬 실데이터 연결 (노션 어댑터) | ⬜ 시작 전 | — | N01, N02 |
| 4 | 테스트 복제본에서 시작·완독 입력 검증 | ⬜ 시작 전 | — | N04 |
| 5 | Vercel 실데이터 배포와 Book 페이지 임베드 | ⬜ 시작 전 | — | M01, N03 |

**단계 A(로컬 데모)는 완료**됐다. 작업 1·2는 모두 별도 에이전트의 독립 리뷰를 거쳐 지적 사항(작업 1: 7건, 작업 2: 7건)을 반영한 뒤 push했다. `tsc --noEmit`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`가 모두 통과한다.

### 0-2. 다시 시작할 때 순서

1. **Vercel 데모 배포 (사용자)**
   1. vercel.com → Add New → Project → 이 레포를 Import한다. 환경 변수 없이 Deploy한다 (`CALENDAR_SOURCE` 기본값이 `demo`).
   2. 배포 주소의 `/widget`을 노션 Book 페이지에 `/embed`로 넣고, 노션 웹·데스크톱·안드로이드 앱에서 열린다는 것을 확인한다.
   3. 배포 주소를 Claude에 주고 아래 확인을 요청한다:
      - `curl -sI <주소>/api/calendar`의 `cache-control`과 `x-vercel-cache`(두 번째 요청이 HIT인지)
      - `/widget`에 `X-Frame-Options`가 없는지
      - 임베드 높이 실측
2. **작업 3 사전 준비 (사용자, 약 30분)**
   1. 노션 integration(내부 연결)을 만들고 토큰을 받는다.
   2. 세 원본 DB(`Book - List`, `Book - done`, `Book - ongoing`)를 테스트용으로 복제하고, 복제본에 integration을 읽기 권한으로 연결한다 (§5-1).
   3. 복제본의 데이터 소스 ID 3개를 확인한다 (§5-1의 `GET /v1/databases/{id}` → `data_sources[]`).
   4. 레포 루트에 `.env.local`을 만들어 값을 넣는다 (§4의 형식, `CALENDAR_SOURCE=notion`). 이 파일은 커밋되지 않는다.
3. **작업 3 구현 (Claude)**: `lib/calendar/notion.ts`를 만들고, `lib/calendar/repository.ts`의 notion 분기에 연결한다. 이때 0-4의 이월 항목을 함께 처리한다.
4. 작업 4 → 작업 5 순서는 §10 그대로다.

### 0-3. 구현하면서 명세와 달라졌거나 구체화된 점

| 항목 | 내용 |
|---|---|
| Next.js 버전 | 16.5.1, React 19.3.1. `create-next-app`이 `cacheComponents: true`를 기본으로 켠다. `GET` 라우트는 요청 URL을 읽어서 요청마다 실행된다 (빌드 결과 `ƒ /api/calendar`). |
| `@types/node` | 20 → 22. vitest 5가 22 이상을 요구한다. 로컬 Node는 22.23.4. |
| `/` 경로 | `/widget`으로 리다이렉트한다. |
| 너비 기준 | 480px 경계는 위젯 루트의 border-box 너비(여백 포함)로 잰다. JS 한도(`layoutLimits`)와 CSS 좁은 화면 스타일(`.narrow`)이 같은 측정값을 쓴다. |
| 월 이동 URL | `history.replaceState(history.state, …)`로 `?month=`만 바꾼다. 다른 파라미터·해시와 Next 라우터 상태는 유지한다. |
| 표지 재시도 | 조회에 성공하면(새로고침 포함) 깨진 표지 표시를 초기화하고 새 URL로 다시 시도한다. |
| 서버 전용 | `lib/calendar/repository.ts`는 `import 'server-only'`로 클라이언트 번들에 들어가지 않게 막았다. |
| API 판정 순서 | 반복·잘못된 `month`(400)를 설정 확인(500)보다 먼저 판단한다. |
| 정규화 로그 | 숨긴 중복·미래 시작·버린 시작일 개수를 `[calendar] 정규화:` 로그로 남긴다 (데모는 매 요청 중복 2건). |
| 날짜 파싱 | 오프셋은 `Z`, `±HH:MM`, `±HHMM`을 받는다. 시간 부분 형식이 틀리면 null이다. |
| 테스트 서버 | Playwright는 `npm run build && npm run start`로 `127.0.0.1:3000`에 띄운다. 이미 떠 있으면 재사용한다. |

### 0-4. 작업 3으로 넘긴 항목

- §7의 날짜 **범위** 값 처리: 완독 `날짜`는 범위의 끝, `독서 시작일`은 범위의 첫날. 둘 다 어댑터에서 `start`/`end`를 골라 `normalizeNotionDate`에 넘긴다.
- §5-7 연결된 도서 누락: 그 관계만 건너뛰고, 사유별 개수를 로그에 남긴다.
- 노션 오류는 `SourceUnavailableError`, 설정 문제(속성 유형 불일치 등)는 `SourceConfigurationError`로 던진다. 로그에는 HTTP 상태와 오류 코드만 남긴다.
- N01 모의 API 테스트(페이지네이션, incomplete, 일부 소스 실패)는 `tests/` 아래 `*.test.ts`로 작성한다.

### 0-5. 아직 검증하지 않은 것

- Vercel CDN이 `s-maxage=60`을 실제로 지키는지 → 0-2의 1-3에서 `x-vercel-cache`로 확인한다.
- 노션 데스크톱·안드로이드 앱 임베드 → 0-2의 1-2에서 확인한다.
- W03의 "늦게 도착한 응답 무시": 테스트는 이전 요청이 취소되는 것까지만 확인한다. 취소가 안 된 채 응답이 도착하는 경우는 코드에서 `signal.aborted` 확인으로 막아 두었다.
- §11 열린 결정 2건은 기본값으로 구현했다 (오래된 진행 중 책은 계속 표시, 제목·표지·날짜 공개).

### 0-6. 로컬 작업 환경

- 경로: `~/dev/notion-reading-calendar`. 원격은 `https://shorrysorry@github.com/shorrysorry/notion-reading-calendar.git`이다. 원격 주소에 계정명을 넣어야 keychain이 개인 계정(`shorrysorry`)의 인증을 쓴다.
- 이 레포의 로컬 git 작성자는 `shorrysorry` / GitHub noreply 이메일로 설정돼 있다. 공개 레포라 회사 계정이 커밋에 남지 않게 하기 위해서다.
- `docs/plan-v1.md`는 참고용 v1 원본이다. 노션 ID와 링크는 가려져 있다.

## 1. 만들 제품과 완료 조건

노션 Book 페이지 안에 이번 달에 읽은 책을 보여 주는 달력을 임베드한다. **완독일에는 책 표지, 읽은 기간에는 색 막대**를 표시한다. 표지나 막대를 누르면 상세와 노션 원본 링크가 열린다. 책 추가·수정은 기존 노션 흐름으로 하고, 위젯은 읽기 전용이다.

**공개 원칙**: 독서 기록(제목·표지·날짜)은 공개해도 되는 정보로 본다. 위젯은 로그인 없는 공개 주소에 배포하고 노션 웹·데스크톱 앱·모바일 앱에서 같은 주소를 임베드한다. 비공개로 지키는 것은 **노션 토큰과 데이터 소스 ID** 두 가지뿐이며, 이 값은 서버 환경 변수에만 둔다.

| 단계 | 결과물 | 완료 조건 |
|---|---|---|
| A. 로컬 데모 | 샘플 데이터로 동작하는 월간 달력 | U01~U09, W01~W04 통과 |
| B. 로컬 실데이터 | 같은 화면을 실제 노션 DB에 연결 | N01, N02, N04 통과. 기존 완독 기록 재현 |
| C. 배포·임베드 | 공개 HTTPS 주소와 Book 페이지 임베드 | M01, N03 통과. 노션 웹·데스크톱·안드로이드 앱에서 실데이터 확인 |

첫 구현 범위는 월 이동, 기간 막대, 완독 표지, 책 상세, 원본 열기, 새로고침이다. 대표색 추출, 통계, 위젯 내 편집, 여러 사용자 계정은 후속 기능이다. 시작일 기록을 위해 별도 Reading Log DB를 만들지 않는다.

## 2. 시작 명령과 파일 구조

Next.js App Router, TypeScript, CSS Modules, npm을 쓴다. 초기 설치 후 잠금 파일을 커밋한다. 테스트는 순수 로직용 Vitest와 브라우저용 Playwright를 쓴다. 배포는 Vercel이다.

```bash
npx create-next-app@latest reading-calendar --ts --eslint --app --no-tailwind --no-src-dir --import-alias "@/*" --use-npm
# 플래그로 정하지 않은 나머지 질문(React Compiler 등)은 기본값으로 답한다
cd reading-calendar
npm install -D vitest @playwright/test
npx playwright install chromium
npm run dev -- --hostname 127.0.0.1
```

| 파일 | 책임 |
|---|---|
| `app/widget/page.tsx` | 정적 화면 골격. 데이터는 클라이언트가 API로 받는다. `?month=`를 읽는 클라이언트 컴포넌트(`useSearchParams`)는 `<Suspense>`로 감싼다 (감싸지 않으면 `npm run build` 실패) |
| `app/api/calendar/route.ts` | 월 파라미터 검증, 달력 데이터 GET, 캐시 헤더 |
| `components/reading-calendar.tsx` | 월 이동, 상세, 더보기, 불러오기·오류 상태 |
| `lib/calendar/date.ts`, `lib/calendar/layout.ts` | 날짜 정규화, 월·주 교차 계산, 막대 자리 배정 |
| `lib/calendar/normalize.ts` | 두 어댑터 공통 후처리 (진행 중·완독 중복 정리, 월 필터) |
| `lib/calendar/repository.ts` | `CALENDAR_SOURCE`에 따라 데모 또는 Notion 어댑터 선택. 서버 전용 |
| `lib/calendar/fixture.ts`, `lib/calendar/notion.ts` | 같은 계약을 반환하는 샘플 데이터와 Notion API 매핑 |
| `tests/calendar.test.ts`, `tests/widget.spec.ts` | 정규화·배치 단위 테스트, 화면·라우트 통합 검수 |

로컬 주소는 `http://127.0.0.1:3000/widget`이고, `?month=2026-09`를 붙이면 그 달로 시작한다. `package.json`에 `test: vitest run`, `test:e2e: playwright test`를 추가하고, `lint: eslint .`가 없으면 추가한다. Vitest는 `*.test.ts`, Playwright는 `*.spec.ts`만 수집한다. Playwright 로컬 서버 주소는 위 주소로 고정한다. 검수 명령은 `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`다.

[Next.js 프로젝트 초기화 공식 문서](https://nextjs.org/docs/app/api-reference/cli/create-next-app)

## 3. 기존 노션 스키마와 신규 입력

| 데이터 소스 | 기존 속성 | 용도 |
|---|---|---|
| `Book - List` | `이름` title, `이미지` files, `날짜` date | 제목, 표지, 책 원본 URL. `날짜`는 기간 계산에 쓰지 않음 |
| `Book - done` | `북 리스트` relation, `날짜` date | 도서 관계와 회차별 완독일 |
| `Book - ongoing` | `북 리스트` relation, `완독` button | 진행 중인 책. 현재 시작일 속성 없음 |

데이터 소스 ID와 노션 페이지 주소는 이 문서와 레포에 적지 않는다. 로컬은 `.env.local`, 배포는 Vercel 환경 변수에만 둔다. 운영 DB를 복제해 테스트할 때는 복제본 ID를 따로 쓴다.

최근 완독 기록은 단일 날짜였고, 과거 기록에는 완독 한 행에 책 여러 권이 연결된 사례가 있었다. 두 형태를 모두 지원한다. `Book Dashboard v2`에 연결된 `Reading Log v2`는 소스에서 제외한다.

**시작일 저장**: 두 목록(`Book - done`, `Book - ongoing`)에 선택적 Date 속성 `독서 시작일`을 추가한다. 진행 중 목록에는 책을 시작할 때 입력하고, 완독 목록에는 그 회차의 시작일을 저장한다. 완독 목록의 기존 `날짜`는 계속 완독일로 쓴다. 속성 추가와 첫 검증은 테스트 복제본에서 먼저 한다. 실제 DB에 속성이 없으면 어댑터는 null로 읽고 과거 완독 표지를 그대로 표시한다. 속성은 있는데 Date 유형이 아니면 설정 오류다.

### 첫 실데이터 입력 검수

1. 테스트 DB의 진행 중 목록에 책 한 권을 연결하고 `독서 시작일`을 입력한다. 새로고침 후 오늘까지 막대가 나오는지 확인한다.
2. 완독 버튼을 쓴다면, 테스트 복제본에서 버튼이 어떤 행을 만드는지와 관계 대상이 모두 사본인지 확인한다. 원본을 가리키거나 대상이 불명확하면 버튼은 건너뛰고 수동으로 검증한다. 버튼이 시작일을 복사하면 생성된 행의 값을 확인하고, 복사하지 않으면 완독 행에 시작일을 수동으로 입력한다.
3. 완독 행에 책 관계, 완독일, 같은 회차의 시작일이 있는지 확인한다. 새로고침하면 완독 막대와 표지가 하나씩 나타나고 진행 중 막대는 사라져야 한다. **진행 중 행을 지우지 않아도 막대가 중복되지 않아야 한다** (§7의 중복 정리 규칙). 재독을 시작하면 완독일 이후 날짜로 새 진행 중 행을 만든다.

기존 `완독` 버튼 설정과 과거 날짜 범위의 의미는 실제 DB에 적용하기 전에 확인한다. 첫 구현은 수동 입력만으로도 완료할 수 있다.

## 4. 설정과 배포

```dotenv
# .env.example  (.env* 파일은 커밋하지 않는다)
CALENDAR_SOURCE=demo
# notion 모드에서만 필요
NOTION_TOKEN=
NOTION_BOOKS_DATA_SOURCE_ID=
NOTION_DONE_DATA_SOURCE_ID=
NOTION_ONGOING_DATA_SOURCE_ID=
```

- `CALENDAR_SOURCE`는 `demo`(기본값)와 `notion` 두 값이다. 모드는 URL·쿠키·요청 헤더로 바꿀 수 없다. `notion` 모드에서 필수 값이 없거나 모드 값이 잘못되면 설정 오류를 반환한다.
- 로컬 개발·테스트는 `demo`, 실데이터 확인은 `.env.local`에 `notion`과 토큰을 넣어 실행한다.
- **Vercel 배포**: GitHub 레포를 Vercel에 연결한다. `CALENDAR_SOURCE=notion`과 노션 값 4개는 **Production 환경에만** 등록한다. Preview 환경은 `demo`로 둔다.
- 토큰과 데이터 소스 ID는 브라우저 번들, URL, API 응답, 오류 로그 어디에도 넣지 않는다. API 응답에는 화면에 필요한 필드(§6)만 담는다.
- **캐시**: 공개 주소라 방문할 때마다 노션을 조회하지 않도록, 성공 응답에 `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`을 붙인다. 노션에서 고친 내용은 최대 약 1분 뒤 새로고침에 반영된다. 오류 응답은 `no-store`다.
- **임베드**: 배포 주소의 `/widget`을 Book 페이지의 `/embed` 블록에 넣는다. 로그인이 없으므로 노션 데스크톱·모바일 앱에서도 동작해야 한다. 프레임을 거부하는 헤더(`X-Frame-Options: DENY`, `frame-ancestors 'none'`)를 붙이지 않는다. 임베드 높이는 실측해 맞춘다.
- 상세의 "원본 열기" 링크는 노션 도서 페이지로 간다. 그 페이지는 비공개라 본인 계정에서만 열린다.

[Notion 임베드 도움말](https://www.notion.com/help/embed-and-connect-other-apps)

## 5. Notion 어댑터

1. Notion 내부 연결(integration)을 만들고 세 데이터 소스가 속한 원본 DB에 읽기 권한으로 연결한다. 링크드 뷰 ID가 아니라 원본 데이터 소스 ID를 쓴다. 원본 DB만 알면 `GET /v1/databases/{database_id}` 응답의 `data_sources[]`에서 이름과 ID를 확인한다.
2. 서버의 `fetch`로 호출한다. 헤더는 `Authorization: Bearer …`, `Notion-Version: 2026-12-01`, JSON 요청에는 `Content-Type: application/json`이다.
3. 세 데이터 소스를 `POST /v1/data_sources/{id}/query`로 전부 읽고 서버에서 정규화한 뒤 월을 자른다. `page_size: 100`, `has_more`가 true인 동안 `next_cursor`를 `start_cursor`로 넘긴다. `request_status.type`이 `incomplete`이거나 커서가 빠지거나 반복되면 실패로 처리한다. 세 소스 중 하나라도 못 읽으면 오류다. 부분 달력을 성공으로 보여 주지 않는다.
4. 완독·진행 중 목록의 `북 리스트`를 도서 페이지 ID로 조인한다. 관계가 여러 권이면 도서별로 펼치고, 같은 행 안의 중복 관계 ID만 제거한다. 관계 속성에 `has_more`가 있으면 `GET /v1/pages/{page_id}/properties/{property_id}`로 더 읽는다. property ID는 API가 준 값을 다시 인코딩하지 않는다.
5. 제목은 `이름.title[].plain_text`를 이어 붙이고, 비어 있으면 `제목 미기록`이다. 표지는 `이미지.files`의 첫 HTTPS 항목에서 `external.url` 또는 `file.url`을 쓰고, 없으면 null이다. 노션에 올린 파일 URL은 1시간 뒤 만료되므로 저장하지 않는다. 열린 화면에서 표지가 깨지면 제목으로 대체하고, 새로고침으로 새 URL을 받는다. 표지는 프록시나 Next Image 최적화를 거치지 않고 `<img referrerPolicy="no-referrer">`로 표시한다.
6. 노션 오류는 재시도하지 않고 그대로 503으로 돌려준다(429·529 포함). 화면은 재시도 버튼을 보여 준다. 로그에는 HTTP 상태와 오류 코드만 남기고 응답 원문은 기록하지 않는다.
7. 이름이 바뀌었거나 관계가 끊긴 행은 건너뛰고, 원인 파악용으로 사유별 개수만 서버 로그에 남긴다.

[데이터베이스 조회](https://developers.notion.com/reference/retrieve-a-database) · [데이터 소스 조회](https://developers.notion.com/reference/query-a-data-source) · [API 버전](https://developers.notion.com/reference/versioning) · [관계 속성 조회](https://developers.notion.com/reference/retrieve-a-page-property) · [파일 URL](https://developers.notion.com/reference/file-object) · [상태 코드](https://developers.notion.com/reference/status-codes)

## 6. 데이터 계약

```ts
type LocalDate = string // 검증한 YYYY-MM-DD
type Month = string // 검증한 YYYY-MM, 1900-01~2099-12
type Entry = {
  id: string // done:<rowId>:<bookId> 또는 ongoing:<rowId>:<bookId>
  bookId: string
  title: string
  coverUrl: string | null
  pageUrl: string | null // 도서 원본의 HTTPS 주소, 샘플에서는 null
} & (
  | { status: 'done'; start: LocalDate | null; end: LocalDate }
  | { status: 'ongoing'; start: LocalDate | null; end: null }
)
type CalendarResponse = {
  month: Month
  today: LocalDate
  entries: Entry[] // 선택 월에 표시할 항목
  undatedOngoing: Array<Extract<Entry, { status: 'ongoing' }> & { start: null }>
}
type ErrorResponse = {
  error: {
    code: 'INVALID_MONTH' | 'SOURCE_CONFIGURATION' | 'SOURCE_UNAVAILABLE'
    message: string
  }
}
```

- `GET /api/calendar?month=YYYY-MM`. 파라미터가 없으면 오늘(한국 시간, 데모는 고정일)이 속한 월이다. 반복 파라미터나 잘못된 값은 400이다. `/widget?month=`의 잘못된 값은 월 선택 오류와 이번 달 링크를 보여 준다.
- 성공 200, 입력 오류 400, 설정 오류 500, 노션 조회 실패 503.
- 시작일 없는 진행 중 항목은 월과 관계없이 `undatedOngoing`으로 따로 반환하고 `entries`에 넣지 않는다. `entries`는 막대가 선택 월과 겹치거나 완독일이 선택 월인 항목이다. 진행 중·완독 행이 여러 개면 회차별 ID로 유지한다.
- 정규화는 서버, 달력 배치는 순수 함수다. 데모와 실데이터가 같은 정규화 결과와 배치 경로를 쓴다. `pageUrl`이 없으면 원본 링크를 표시하지 않는다.

## 7. 날짜 정규화와 화면 배치

| 입력 | 정규화 및 표시 |
|---|---|
| 완독 목록의 단일 `날짜` | 그 날짜가 완독일. `독서 시작일`이 있으면 막대도 표시 |
| 완독 목록의 `날짜` 범위 | 범위의 끝을 완독일로 쓴다. 시작일은 `독서 시작일`에서만 가져온다 |
| 완독일 누락·파싱 불가 | 그 회차 제외 |
| 완독 시작일이 완독일보다 늦음 | 시작일만 버리고 완독 표지는 유지 |
| 진행 중이며 유효한 시작일 있음 | 한국 시간 기준 오늘까지 막대. 시작일이 미래면 표시하지 않음 |
| 진행 중이며 시작일 없음·파싱 불가 | 시작일 미기록 목록에 표시 |
| **같은 책의 완독 행 완독일 ≥ 진행 중 시작일** | 진행 중 항목을 숨긴다 (완독 처리 후 진행 중 행이 남은 경우). 숨긴 개수는 서버 로그에 남긴다 |
| **시작일 없는 진행 중 행 + 같은 책의 완독 기록 있음** | 진행 중 항목을 숨긴다 (시작일 미기록 목록에도 넣지 않음). 재독은 시작일을 입력해야 표시된다 |
| 연결된 도서 누락 | 그 관계만 건너뜀. 같은 행의 나머지 도서는 표시 |

- **날짜 해석**: 신규 입력은 시간 없는 단일 날짜(`YYYY-MM-DD`)를 쓰며 그대로 보존한다. 시간과 오프셋이 있는 값은 `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })`로 서울 날짜로 바꾼다. 오프셋 없이 시간만 있는 값은 앞 10자(날짜 부분)를 쓴다. 범위로 입력된 `독서 시작일`은 범위의 첫날을 쓴다. 날짜 덧셈은 UTC 정수 일자로 계산해 로컬 시간대 영향을 받지 않게 한다. 오늘은 요청 시 계산한다.
- 월요일 시작 7열, 마지막 일요일까지 필요한 행만 그린다. 인접 월 날짜는 빈 칸만 그린다. 오늘 표시는 선택 월 안에서만 한다.
- 구간은 끝 날짜를 포함한다. 책의 기간을 선택 월의 첫날~마지막 날로 자르고, 다시 각 주의 월요일~일요일로 자른다. 열 인덱스는 월요일 0~일요일 6이다. CSS Grid 시작선은 인덱스+1, 끝선은 끝 인덱스+2다.
- 같은 주의 구간은 시작 열 오름차순, 끝 열 내림차순, ID 오름차순으로 정렬한다. 직전 구간의 끝 열이 현재 시작 열보다 작은 첫 줄을 재사용하고, 같은 열을 공유하면 다른 줄을 쓴다. 책 색은 고정 팔레트에서 `bookId`의 안정적인 해시로 고른다.
- 너비 480px 이상에서 기간 막대 앞 3줄, 날짜당 표지 앞 2권을 표시한다. 480px 미만에서는 앞 2줄과 앞 1권이다. 넘치는 막대는 그 주의 `기간 더보기 N`, 넘치는 표지는 그 날짜의 `+N권`으로 보여 준다. 날짜별 표지는 제목을 `Intl.Collator('ko')`로 정렬하고, 같으면 ID 오름차순이다. 더보기에는 숨겨진 항목만 나온다.

## 8. 화면 상호작용과 상태

레이아웃 기준은 위젯의 가용 너비다. 7열은 `repeat(7, minmax(0, 1fr))`로 유지한다. 데스크톱 최대 폭 960px, 표지 폭 44px로 시작한다. 480px 미만에서는 외곽 여백 8px, 표지 폭 최대 28px이며 더보기 레이블이 칸을 넘지 않게 한다. 표지 비율은 2:3이다. 저채도 파스텔 막대는 색만으로 책을 구분하지 않도록 제목을 가진 버튼으로 만든다.

- 헤더는 `YYYY년 M월`, 이전 달, 다음 달, 이번 달, 새로고침으로 구성한다. 데모의 이번 달은 2026년 9월, 실데이터는 한국 시간 기준이다. 지원 범위를 넘는 이동 버튼은 비활성화한다.
- **월 이동**: 버튼을 누르면 이전 요청을 `AbortController`로 취소하고 새 월을 요청한다. 화면에는 마지막 요청의 결과만 반영한다. 요청 중에는 기존 월을 유지하고 불러오는 월을 표시한다. 성공하면 `history.replaceState`로 `?month=`만 갱신한다(이력은 쌓지 않는다). 실패하면 기존 월을 유지하고 재시도 버튼을 보여 준다. 첫 조회 실패는 오류 화면과 재시도 버튼이다. 새로고침은 현재 월을 다시 요청한다.
- 표지와 기간 막대는 버튼이며, 접근 가능한 이름에 책 제목과 상태를 넣는다. 표지가 깨지면 같은 버튼의 보이는 레이블을 책 제목으로 바꾼다. 막대는 색 띠와 터치 영역을 분리한다.
- 상세와 더보기는 선택한 주 바로 아래에 인라인으로 한 곳만 열린다. 시작일 미기록 목록에서 연 상세는 그 목록 아래에 둔다. 열면 패널 제목에 포커스를 두고, Escape나 닫기 버튼은 호출한 버튼으로 포커스를 돌린다. 더보기에서 상세로 갔다 닫으면 더보기로 돌아온다. 원본 링크는 새 탭으로 연다. 월 이동에 성공하면 열린 패널을 닫는다.
- 조회는 성공했는데 표지와 막대가 하나도 없으면 `이번 달에 표시할 독서 기록이 없어요`를 표시하고, 시작일 미기록 목록이 있으면 그 아래에 둔다. 320px 화면에서 가로 스크롤이 없어야 하고, 길어지면 세로 스크롤을 허용한다.

## 9. 데모 데이터

아래 JSON의 `entries`는 공통 후처리(§7 중복 정리, 월 필터) 전 입력이다. `today`는 2026-09-18로 고정한다. 표지 이미지는 `public/fixtures/cover-a.webp`, `cover-b.webp`에 샘플로 둔다. 깨진 표지는 a의 요청만 실패시키는 브라우저 테스트로 검증한다.

```json
{
  "today": "2026-09-18",
  "entries": [
    {"id":"done:r1:a","bookId":"a","title":"가을 편지","coverUrl":"/fixtures/cover-a.webp","pageUrl":null,"status":"done","start":"2026-09-03","end":"2026-09-10"},
    {"id":"done:r2:b","bookId":"b","title":"바다의 기록","coverUrl":"/fixtures/cover-b.webp","pageUrl":null,"status":"done","start":"2026-08-29","end":"2026-09-04"},
    {"id":"done:r3:c","bookId":"c","title":"오래된 지도","coverUrl":null,"pageUrl":null,"status":"done","start":null,"end":"2026-09-10"},
    {"id":"done:r3:d","bookId":"d","title":"저녁의 이름","coverUrl":null,"pageUrl":null,"status":"done","start":null,"end":"2026-09-10"},
    {"id":"ongoing:r4:e","bookId":"e","title":"작은 창문","coverUrl":null,"pageUrl":null,"status":"ongoing","start":"2026-09-15","end":null},
    {"id":"ongoing:r5:f","bookId":"f","title":"낮은 목소리","coverUrl":null,"pageUrl":null,"status":"ongoing","start":null,"end":null},
    {"id":"done:r6:a","bookId":"a","title":"가을 편지","coverUrl":"/fixtures/cover-a.webp","pageUrl":null,"status":"done","start":"2026-09-14","end":"2026-09-14"},
    {"id":"ongoing:r7:b","bookId":"b","title":"바다의 기록","coverUrl":"/fixtures/cover-b.webp","pageUrl":null,"status":"ongoing","start":"2026-08-29","end":null},
    {"id":"ongoing:r8:c","bookId":"c","title":"오래된 지도","coverUrl":null,"pageUrl":null,"status":"ongoing","start":null,"end":null}
  ]
}
```

`ongoing:r7:b`는 완독 처리 후 지우지 않은 진행 중 행이다. b의 완독일(9/4)이 시작일(8/29) 이후이므로 숨겨져야 한다. `ongoing:r8:c`는 시작일 없이 남은 진행 중 행이다. c에 완독 기록이 있으므로 시작일 미기록 목록에도 나오지 않아야 한다.

## 10. 구현 작업과 검수 기준

| 순서 | 구현할 작업 | 통과 기준 |
|---|---|---|
| 1 | 날짜 유틸, 정규화·중복 정리, 구간 배치 | U01~U09 |
| 2 | 데모 어댑터, API, 월간 UI | W01~W04. 샘플만으로 완전한 화면 |
| 3 | 로컬 실데이터 연결 | N01, N02 |
| 4 | 테스트 복제본에서 시작·완독 입력 검증 | N04. 검증 후 운영 DB에 `독서 시작일` 추가 |
| 5 | Vercel 배포와 Book 페이지 임베드 | M01, N03 |

| ID | 입력 또는 조작 | 기대값 |
|---|---|---|
| U01 | `2026-09` 월 격자 | 8/31~10/4, 5행. 9/1은 화요일 열 |
| U02 | a의 첫 완독 구간을 9월에 표시 | 9/3~6과 9/7~10 두 구간. 9/10에 표지 한 번 |
| U03 | b를 8월과 9월에서 각각 표시 | 8월: 8/29~30과 8/31 두 조각. 9월: 9/1~4 한 조각. 표지는 9/4에만 |
| U04 | r3에 도서 c·d 관계, a의 재독 행, 제목 순 정렬 | c와 d가 각각 9/10. a는 9/10과 9/14에 각각. 9/10 순서는 a·c·d |
| U05 | 진행 중 e, f와 가짜 미래 시작일 9/20 | e는 9/15~18. f만 미기록 배열. 미래 항목은 막대와 미기록 배열 모두에서 빠짐 |
| U06 | 시작 9/11·완독 9/10, 그리고 9/14 당일 완독 | 첫 항목은 9/10 표지만. 두 번째는 9/14에 1칸 막대와 표지 |
| U07 | KST 경계와 배치 충돌 | `2026-09-30T15:00:00Z`는 10/1. 9/3~6과 9/1~4는 다른 줄. 끝 날짜와 시작 날짜가 같은 두 구간도 다른 줄 |
| U08 | 9/3을 공유하는 기간 네 건, 연도 경계, 윤년 | 320px에서 숨은 막대 2개, 768px에서 1개. 2026-12 다음은 2027-01. 2028-02에 29일 존재 |
| U09 | 데모 데이터의 `ongoing:r7:b`, `ongoing:r8:c` | 둘 다 숨겨짐. 8·9월 어디에도 b의 진행 중 막대 없음. 미기록 배열에는 f만 있고 c는 없음. 같은 책의 재독(완독일 이후 시작)은 표시됨 |
| W01 | `/widget?month=2026-09`를 320px·768px에서 확인 | 가로 스크롤 없음. 9/10은 320px에서 +2권, 768px에서 +1권. 숨긴 책 상세로 갔다 닫으면 더보기로 복귀 |
| W02 | 키보드로 표지 열기·닫기, a 이미지 실패 재현 | Escape로 포커스 복귀. 제목 대체 버튼으로 같은 상세 열림 |
| W03 | 다음 달을 빠르게 두 번 누르고 첫 응답을 늦게 도착시킴 | 두 번째 월만 화면과 주소에 반영 |
| W04 | 잘못된 월, 빈 달, 조회 실패 후 재시도 | 잘못된 API 월은 400. 빈 달과 503 화면이 다름. 재시도로 회복 |
| N01 | 모의 API로 두 페이지·관계 페이지네이션, incomplete, 일부 소스 실패 | 마지막 페이지 항목 포함. incomplete·일부 실패는 503 |
| N02 | 실데이터에서 표지·완독일이 있는 책 3권 대조, 테스트 사본 날짜 수정 | 노션 원본과 위젯 일치. 새로고침 후 수정한 날짜로 이동 |
| N03 | 배포 주소의 HTML·JS 번들·API 응답 검사 | 토큰·데이터 소스 ID가 어디에도 없음. 응답 필드가 §6 계약과 같음. Preview 배포는 데모 데이터 |
| N04 | 테스트 사본에서 시작일 입력 후 한 회차 완독 처리 | §3 단계별 기대값 충족. 진행 중 행을 지우지 않아도 막대 중복 없음 |
| M01 | 배포 주소를 Book 페이지에 임베드 | 노션 웹·데스크톱 앱·안드로이드 앱에서 실데이터 로딩, 월 이동, 상세, 세로 스크롤 확인. 노션 수정이 약 1분 안에 새로고침으로 반영 |

## 11. 열린 결정

| 항목 | 기본값 | 대안 |
|---|---|---|
| 오래 방치된 진행 중 책 | 시작일부터 오늘까지 막대를 계속 표시한다. 그만 읽은 책은 노션에서 진행 중 행을 정리한다 | N일(예: 90일)이 지나면 막대 대신 "오래 진행 중" 목록으로 분리 |
| 공개 범위 | 제목·표지·날짜 공개 | 표지만 숨기기 등은 후속 |

## 12. 문서 리뷰 기록

| 차수 | 발견한 문제 | 반영한 수정 |
|---|---|---|
| 1. 데이터·운영 리뷰 | 기존 도서 목록의 날짜나 진행 중 생성일을 시작일로 읽으면 과거 기록이 부정확해짐. 로그인 필수 임베드의 앱 제약으로 배포 목표가 모호했음 | 두 회차 목록의 전용 시작일과 수동 완독 절차 지정. 공개 데모와 비공개 실데이터 분리 |
| 2. 개발·QA 리뷰 | 범위 양끝, 재독 ID, 여러 도서 관계, 월 이동 중 응답 충돌, 좁은 화면 더보기 기준이 모호했음 | 날짜 변환·열 계산, 회차 식별자, 정렬·배치 규칙, 요청 우선순위, 재현 데이터와 기대값 추가 |
| 3. 시나리오 재검토 | 이력 조회 실패 때 주소와 화면이 어긋날 수 있었음. 막대 초과와 시간대 입력 기대값 부족 | 이력과 버튼 요청 분리. 320px 막대 더보기와 날짜시간 경계 검수 추가 |
| 4. 목표 재정렬 (v2) | v1 구조로는 실데이터를 노션 안에서 볼 수 없었음(비공개 실행 + 로그인 임베드 불가). 공개 레포 문서에 노션 ID 포함. 개인용 대비 과한 처리. 진행 중·완독 중복 규칙 없음 | 독서 기록 공개를 전제로 단일 공개 배포(Vercel)와 노션 앱 임베드를 목표로 변경. Tailscale·루프백 실행·데모/실데이터 분리 운영 삭제. ID는 환경 변수로만 관리. 브라우저 이력 관리(pushState/popstate), 동시 조회 Promise 공유, Retry-After 재시도, Temporal polyfill 삭제. 진행 중·완독 중복 정리 규칙(U09)과 CDN 캐시 추가 |
| 5. 착수 전 점검 (v2.1) | 시작일 없는 진행 중 행은 중복 정리 규칙에서 빠져 미기록 목록에 계속 남음. `useSearchParams`를 Suspense 없이 쓰면 빌드 실패 | 완독 기록이 있는 책의 시작일 없는 진행 중 행도 숨김(fixture `ongoing:r8:c`, U09 확장). §2 파일 표에 Suspense 요구 명시 |

U01~U08의 날짜·요일·정렬 기대값은 별도 계산으로 대조했다(2026-09-01 화요일, `2026-09-30T15:00Z` → KST 10/1, `Intl.Collator('ko')` 순서 가·오·저, 2028-02-29 존재). 검수 시나리오는 총 18개다. 실제 앱, 운영 DB 속성 변경, 노션 클라이언트 임베드, 실데이터 조회는 구현 단계의 검수 항목이다.
