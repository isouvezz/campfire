# Coding Conventions

> 이 문서는 코드 작성 규칙입니다.
> CONSTITUTION.md의 규칙이 더 우선합니다.
> 규칙이 반복적으로 예외를 만들게 되면 이 문서를 갱신하세요 (프로젝트 오너 승인 필요).

## 1. Directory Structure

```
/
├── apps/
│   ├── web/                    # Next.js 앱
│   │   ├── src/
│   │   │   ├── app/            # App Router 라우트
│   │   │   ├── features/       # 도메인별 기능 모듈
│   │   │   │   ├── auth/
│   │   │   │   ├── chat/
│   │   │   │   ├── video/
│   │   │   │   └── metaverse/
│   │   │   ├── components/     # 범용 UI
│   │   │   ├── lib/            # 유틸
│   │   │   └── config/         # 환경 설정
│   │   └── tests/
│   └── api/                    # API 서버
│       ├── src/
│       │   ├── modules/        # 도메인 모듈
│       │   ├── common/         # 공통 (미들웨어, 필터)
│       │   └── config/
│       └── tests/
├── packages/
│   ├── shared/                 # 프론트·백엔드 공유
│   │   └── src/
│   │       ├── contracts/      # API 타입
│   │       ├── events/         # Socket.io 이벤트
│   │       └── schemas/        # Zod 스키마
│   └── ui/                     # 공유 UI 컴포넌트
├── infra/
│   ├── docker/
│   ├── terraform/              # Phase 2+
│   └── k6/                     # 부하 테스트
├── docs/
│   ├── adr/
│   ├── architecture.md
│   ├── prd.md
│   └── spec.md
├── CLAUDE.md
├── CONSTITUTION.md
├── CONVENTIONS.md              (this file)
├── ROADMAP.md
├── WORKLOG.md
└── ESCALATION.md
```

## 2. Naming

### 2.1 Files
- React 컴포넌트: `PascalCase.tsx` (예: `ChatMessage.tsx`)
- 훅: `camelCase.ts` with `use` prefix (예: `useSendMessage.ts`)
- 유틸·모듈: `kebab-case.ts` (예: `format-date.ts`)
- 테스트: `*.test.ts` (같은 디렉토리) 또는 `__tests__/*.test.ts`
- 타입 정의: `*.types.ts`

### 2.2 Identifiers
- 변수·함수: `camelCase`
- 상수: `SCREAMING_SNAKE_CASE` (모듈 레벨 불변값만)
- 타입·인터페이스: `PascalCase`
- React 컴포넌트: `PascalCase`
- Enum: `PascalCase`, 값도 `PascalCase`
- Boolean 변수: `is*`, `has*`, `can*`, `should*`

### 2.3 DB
- 테이블: `snake_case` 복수형 (예: `users`, `messages`)
- 컬럼: `snake_case`
- FK: `<table>_id` (예: `user_id`)
- 인덱스: `idx_<table>_<columns>` (예: `idx_messages_channel_id_created_at`)

## 3. TypeScript

### 3.1 Type Safety
- `strict: true` 필수
- `any` 금지 (CONSTITUTION 1.1)
- `unknown`은 타입 가드와 함께만 사용
- 타입 단언(`as`)은 외부 라이브러리 어댑터에서만

### 3.2 Type vs Interface
- 공개 계약: `interface`
- 유니언·인터섹션·유틸리티 타입: `type`
- 일관성 있게 사용

### 3.3 Null Handling
- `null`과 `undefined`를 혼용하지 않는다
  - DB 부재값: `null`
  - 미정의 값: `undefined`
- Optional chaining(`?.`)과 Nullish coalescing(`??`) 적극 활용

## 4. Error Handling

### 4.1 Result Pattern
비즈니스 로직 레이어는 `Result<T, E>` 타입 사용. `throw` 지양.

```typescript
type Result<T, E = AppError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

// 예
async function sendMessage(input: SendMessageInput): Promise<Result<Message>> {
  const parsed = MessageSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: new ValidationError(parsed.error) };
  }
  // ...
  return { ok: true, value: message };
}
```

### 4.2 Throw는 최상위 레이어에서만
- API 핸들러, Socket 게이트웨이에서 Result를 HTTP 응답·에러 이벤트로 변환
- 예외적 상황(메모리 부족 등)에서만 throw

### 4.3 Error Taxonomy
```typescript
class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode: number = 500,
  ) {
    super(message);
  }
}

class ValidationError extends AppError { /* 400 */ }
class UnauthorizedError extends AppError { /* 401 */ }
class ForbiddenError extends AppError { /* 403 */ }
class NotFoundError extends AppError { /* 404 */ }
class ConflictError extends AppError { /* 409 */ }
```

## 5. API

### 5.1 REST
- 엔드포인트: `/api/v1/<resource>`
- 응답 구조:
```typescript
// 성공
{ data: T, meta?: { pagination?: ... } }

// 실패
{ error: { code: string, message: string, details?: unknown } }
```
- 페이지네이션: 커서 기반 기본 (`?cursor=xxx&limit=20`)
- 필드명: `camelCase` (응답 시 Prisma의 snake_case → camelCase 변환)

### 5.2 Validation
- 모든 입력은 Zod 스키마로 검증
- 스키마는 `packages/shared/src/schemas`에 정의
- 클라이언트·서버가 같은 스키마 공유

```typescript
// packages/shared/src/schemas/message.ts
export const SendMessageSchema = z.object({
  channelId: z.string().uuid(),
  content: z.string().min(1).max(2000),
  replyToId: z.string().uuid().optional(),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;
```

## 6. Socket.io

### 6.1 Event Naming
- 형식: `<domain>:<action>` (예: `chat:message:send`, `presence:update`)
- 클라이언트 → 서버: 동사 현재형 (`chat:message:send`)
- 서버 → 클라이언트: 과거분사 (`chat:message:sent`, `chat:message:received`)

### 6.2 Event Contracts
모든 이벤트는 `packages/shared/src/events`에 타입 정의.

```typescript
// packages/shared/src/events/chat.ts
export interface ChatEvents {
  'chat:message:send': {
    payload: SendMessageInput;
    ack: (result: Result<{ messageId: string }>) => void;
  };
  'chat:message:received': {
    payload: Message;
  };
}
```

### 6.3 Acknowledgement
- 중요한 쓰기 작업은 ack 콜백 필수
- 타임아웃 설정 (클라이언트 기본 5초)

## 7. React

### 7.1 Component Structure
```tsx
// 1. Imports (외부 → 내부)
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSendMessage } from '../hooks/useSendMessage';

// 2. Types
interface ChatInputProps {
  channelId: string;
}

// 3. Component (default export는 페이지만)
export function ChatInput({ channelId }: ChatInputProps) {
  // hooks → state → handlers → effects → render
  const [value, setValue] = useState('');
  const sendMessage = useSendMessage();

  const handleSubmit = () => { /* ... */ };

  return <div>...</div>;
}
```

### 7.2 State Management
- 컴포넌트 로컬: `useState`, `useReducer`
- 서버 상태: TanStack Query
- 전역 클라이언트 상태: Zustand
- Form: `react-hook-form` + Zod

### 7.3 Storage (브라우저)
- `localStorage`·`sessionStorage` 직접 접근 금지
- `packages/shared/src/storage` 래퍼 사용
- SSR 호환성 유지 (`typeof window === 'undefined'` 처리 필수)

## 8. Prisma / DB

### 8.1 Schema
- 모든 모델에 `id`, `createdAt`, `updatedAt`
- Soft delete는 필요시에만 (`deletedAt`)
- Cascade 삭제는 신중히 (명시적으로 주석)

### 8.2 Query
- 필요한 필드만 `select`
- N+1 방지: `include`로 join 명시
- 트랜잭션: `prisma.$transaction` 적극 사용

### 8.3 Migration
- Migration 파일은 직접 수정하지 않는다
- `prisma migrate dev --name <snake_case_description>`
- 이름은 무엇을 하는지 명확히 (예: `add_message_reply_to`)

## 9. Testing

### 9.1 Test Types
- 단위: Vitest (프론트·공유), Jest (백엔드)
- 통합: Supertest (API), Testing Library (React)
- E2E: Playwright (Phase 2)

### 9.2 What to Test
- 공개 함수·API·이벤트: 필수
- 에러 경로: 필수 (happy path만 테스트하지 않는다)
- 복잡한 로직: 필수
- UI: 상호작용 위주, 스냅샷 남용 금지

### 9.3 Structure
- `describe` - 대상 함수/컴포넌트
- `it` - 시나리오 ("should ..." 형식 영어 또는 한국어 서술)
- AAA 패턴: Arrange → Act → Assert

## 10. Logging

### 10.1 Structured Logging
- Pino 사용
- 레벨: `trace` < `debug` < `info` < `warn` < `error` < `fatal`
- 프로덕션 기본: `info`

### 10.2 What to Log
- 요청 로그: 메서드, 경로, 상태코드, 지연, userId
- 중요 이벤트: 로그인, 클래스 입장, 녹화 시작·종료
- 에러: 스택 트레이스 + 컨텍스트

### 10.3 What NOT to Log
- 비밀번호, 토큰, API 키
- 전체 요청 바디 (대용량)
- 개인정보 (이메일은 마스킹)

## 11. Performance

### 11.1 Budget
- 초기 JS 번들: 200KB 이하 (gzip)
- LCP: p75 < 2s
- 채팅 메시지 전송: p95 < 200ms
- 화상 연결: p95 < 3s

### 11.2 Guidelines
- 가상 스크롤: 100개 이상 리스트 필수
- 이미지: `next/image`, lazy loading 기본
- 동적 import: 페이지별 코드 스플리팅

## 12. Accessibility

- 모든 interactive 요소에 키보드 접근 가능
- 색상 대비 4.5:1 이상
- 폼 필드에 `label` 연결
- 이미지에 `alt` (장식은 `alt=""`)
- 목표: WCAG 2.1 AA (Phase 2에서 감사)

## 13. Git

### 13.1 Branch
- `main`: 보호 브랜치
- `feature/<scope>-<desc>`: 기능
- `fix/<scope>-<desc>`: 버그
- `refactor/<scope>-<desc>`: 리팩토링

### 13.2 Commit
Conventional Commits:
```
feat(chat): add optimistic message send

- Implement optimistic update in useSendMessage
- Add rollback on ack failure
- Update error toast

Refs: ROADMAP Week 2
```

### 13.3 PR
- Description 템플릿 필수 작성
- 리뷰어 지정 (Review Gate 영역은 프로젝트 오너)
- CI 통과 후 머지

## 14. Update History

- 2026-04-22: 초안 작성
