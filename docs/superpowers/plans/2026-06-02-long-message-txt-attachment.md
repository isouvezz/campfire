# 2,000자 초과 메시지 → .txt 첨부 변환 (TASK-6127) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 메시지가 2,000자를 초과하면 확인 팝업을 띄우고, 동의 시 본문을 `.txt` 첨부로 변환해 전송하며, 그 첨부를 클릭하면 다운로드 없이 모달로 전체 내용을 미리 본다.

**Architecture:** 클라이언트(ChatInput)가 초과를 감지해 기존 업로드/첨부 전송 인프라를 재사용한다. 신규 백엔드는 첨부 텍스트를 안전하게 중계하는 프리뷰 프록시 라우트 1개뿐이다. 글자 수 기준은 2000 상수로 고정하고 기존 admin/DB 설정은 완전 폐기한다.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, React, vitest + @testing-library/react (jsdom).

**설계 문서:** `docs/superpowers/specs/2026-06-02-long-message-txt-attachment-design.md`

---

## 사전 준비 (워크트리 1회)

- [ ] **의존성 설치 + Prisma 클라이언트 생성**

Run:
```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/long-message-txt-attachment
pnpm install --prefer-offline
pnpm exec prisma generate
```
Expected: install 완료, `Generated Prisma Client`.

- [ ] **베이스라인 단위 테스트 확인 (변경 전)**

Run: `pnpm --filter @campfire/web test FileAttachment system-settings`
Expected: 통과(또는 기존 그대로). 새 실패가 없음을 기록.

---

## File Structure

신규 파일:
- `apps/web/src/features/chat/lib/long-message.ts` — 길이 판정·txt 파일 생성·상수 (순수 함수)
- `apps/web/src/app/api/v1/attachments/preview/route.ts` — 첨부 텍스트 중계 프록시 (인증·URL검증·크기상한)
- `apps/web/src/features/chat/components/TextPreviewModal.tsx` — 텍스트 프리뷰 모달

수정 파일:
- `apps/web/src/features/chat/components/FileAttachment.tsx` — text/plain 클릭 시 모달
- `apps/web/src/features/chat/components/ChatInput.tsx` — 초과 감지·확인·변환·전송
- `apps/web/src/lib/system-settings.ts` / `apps/admin/src/lib/system-settings.ts` — `getMaxMessageLength` 제거
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — 2000 상수 고정
- `apps/admin/src/app/api/v1/admin/broadcast/route.ts` — 2000 상수 고정
- `apps/admin/src/app/settings/page.tsx` — 설정 row 삭제
- `apps/web/src/lib/__tests__/system-settings.test.ts` — 폐기된 함수 테스트 제거

---

## Task 1: long-message 헬퍼 (순수 함수, TDD)

**Files:**
- Create: `apps/web/src/features/chat/lib/long-message.ts`
- Test: `apps/web/src/features/chat/lib/__tests__/long-message.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/features/chat/lib/__tests__/long-message.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  MAX_MESSAGE_LENGTH,
  LONG_MESSAGE_PLACEHOLDER,
  isOverLengthLimit,
  buildTextAttachmentFile,
} from '../long-message';

describe('long-message', () => {
  it('상수 값이 고정되어 있다', () => {
    expect(MAX_MESSAGE_LENGTH).toBe(2000);
    expect(LONG_MESSAGE_PLACEHOLDER).toBe('[긴 메시지 — 첨부 참조]');
  });

  it('2000자 이하는 초과가 아니다', () => {
    expect(isOverLengthLimit('a'.repeat(2000))).toBe(false);
  });

  it('2001자는 초과다', () => {
    expect(isOverLengthLimit('a'.repeat(2001))).toBe(true);
  });

  it('buildTextAttachmentFile은 text/plain message.txt File을 만든다', () => {
    const f = buildTextAttachmentFile('hello');
    expect(f.name).toBe('message.txt');
    expect(f.type).toBe('text/plain');
    expect(f.size).toBe(5);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test long-message`
Expected: FAIL — `Cannot find module '../long-message'`.

- [ ] **Step 3: 구현**

Create `apps/web/src/features/chat/lib/long-message.ts`:
```ts
/** 채팅 메시지 최대 길이 (클라이언트 고정 상수). 서버 안전망은 messages route의 동일 값. */
export const MAX_MESSAGE_LENGTH = 2000;

/** 긴 메시지를 첨부로 변환해 보낼 때 메시지 본문에 들어갈 placeholder. */
export const LONG_MESSAGE_PLACEHOLDER = '[긴 메시지 — 첨부 참조]';

export function isOverLengthLimit(content: string): boolean {
  return content.length > MAX_MESSAGE_LENGTH;
}

/** 메시지 본문을 .txt(text/plain) File로 변환한다. 업로드 인풋으로 사용. */
export function buildTextAttachmentFile(content: string): File {
  return new File([content], 'message.txt', { type: 'text/plain' });
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test long-message`
Expected: PASS (4 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/lib/long-message.ts apps/web/src/features/chat/lib/__tests__/long-message.test.ts
git commit -m "feat(chat): 긴 메시지 .txt 변환 헬퍼 추가"
```

---

## Task 2: 프리뷰 프록시 라우트 (TDD)

OCI 공개 URL 직접 fetch의 CORS 불확실성을 제거하기 위해 서버가 중계한다. 인증·`isAllowedAttachmentUrl`(SSRF 차단)·크기 상한을 적용한다.

**Files:**
- Create: `apps/web/src/app/api/v1/attachments/preview/route.ts`
- Test: `apps/web/src/app/api/v1/attachments/preview/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/app/api/v1/attachments/preview/__tests__/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));

import { GET } from '../route';

function req(url: string) {
  return new Request(
    `http://localhost/api/v1/attachments/preview?url=${encodeURIComponent(url)}`,
  );
}

describe('GET /api/v1/attachments/preview', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('긴 메시지 본문', { status: 200 })));
  });

  it('미인증은 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET(req('/uploads/abc.txt'));
    expect(res.status).toBe(401);
  });

  it('허용 안 된 URL은 400', async () => {
    const res = await GET(req('https://evil.example.com/x.txt'));
    expect(res.status).toBe(400);
  });

  it('허용 URL은 text/plain으로 내용 반환', async () => {
    const res = await GET(req('/uploads/abc.txt'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(await res.text()).toBe('긴 메시지 본문');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test attachments/preview`
Expected: FAIL — `Cannot find module '../route'`.

- [ ] **Step 3: 구현**

Create `apps/web/src/app/api/v1/attachments/preview/route.ts`:
```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { isAllowedAttachmentUrl } from '@/lib/attachment-url';

// 2000자 메시지 변환물 수용 + 여유. 임의 대용량 프록시 방지.
const MAX_PREVIEW_BYTES = 1024 * 1024; // 1MB

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const url = new URL(req.url).searchParams.get('url');
  if (!url || !isAllowedAttachmentUrl(url)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '허용되지 않은 URL입니다' } }, { status: 400 });
  }

  // 로컬(/uploads/...)은 요청 origin 기준 절대 URL로 해소, OCI는 절대 URL 그대로.
  const target = url.startsWith('/uploads/') ? new URL(url, req.url).toString() : url;

  const upstream = await fetch(target);
  if (!upstream.ok) {
    return NextResponse.json({ error: { code: 'BAD_GATEWAY', message: '파일을 불러올 수 없습니다' } }, { status: 502 });
  }

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_PREVIEW_BYTES) {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: '미리보기 크기를 초과했습니다' } }, { status: 413 });
  }

  const text = new TextDecoder('utf-8').decode(buf);
  return new NextResponse(text, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
});
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test attachments/preview`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/attachments/preview/
git commit -m "feat(api): 첨부 텍스트 프리뷰 프록시 라우트 추가"
```

---

## Task 3: TextPreviewModal 컴포넌트 (TDD)

**Files:**
- Create: `apps/web/src/features/chat/components/TextPreviewModal.tsx`
- Test: `apps/web/src/features/chat/components/__tests__/TextPreviewModal.test.tsx`

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/features/chat/components/__tests__/TextPreviewModal.test.tsx`:
```tsx
// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { TextPreviewModal } from '../TextPreviewModal';

afterEach(cleanup);

describe('TextPreviewModal', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('전체 내용입니다', { status: 200 })));
  });

  it('프록시에서 내용을 불러와 표시한다', async () => {
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText('전체 내용입니다'));
    expect(screen.getByText('전체 내용입니다')).toBeTruthy();
  });

  it('다운로드 링크가 원본 url을 가리킨다', () => {
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    const link = screen.getByLabelText('다운로드') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/uploads/a.txt');
    expect(link.getAttribute('download')).toBe('message.txt');
  });

  it('로드 실패 시 에러 안내를 보여준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText(/불러오지 못했습니다/));
    expect(screen.getByText(/불러오지 못했습니다/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test TextPreviewModal`
Expected: FAIL — `Cannot find module '../TextPreviewModal'`.

- [ ] **Step 3: 구현**

Create `apps/web/src/features/chat/components/TextPreviewModal.tsx`:
```tsx
'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';

interface TextPreviewModalProps {
  fileName: string;
  url: string;
  onClose: () => void;
}

export function TextPreviewModal({ fileName, url, onClose }: TextPreviewModalProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setError(false);
    fetch(`/api/v1/attachments/preview?url=${encodeURIComponent(url)}`)
      .then((res) => {
        if (!res.ok) throw new Error('load failed');
        return res.text();
      })
      .then((text) => { if (!cancelled) setContent(text); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [url]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-[#2c2e35] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#202225] px-4 py-3">
          <span className="truncate text-sm font-medium text-zinc-200">{fileName}</span>
          <div className="flex items-center gap-1">
            <a
              href={url}
              download={fileName}
              onClick={(e) => e.stopPropagation()}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
              aria-label="다운로드"
            >
              <Download size={16} />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
              aria-label="닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="overflow-auto px-4 py-3">
          {error ? (
            <p className="py-8 text-center text-sm text-zinc-500">불러오지 못했습니다. 다운로드로 확인해 주세요.</p>
          ) : content === null ? (
            <p className="py-8 text-center text-sm text-zinc-500">불러오는 중…</p>
          ) : (
            <pre className="whitespace-pre-wrap break-words text-sm text-zinc-200">{content}</pre>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test TextPreviewModal`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/TextPreviewModal.tsx apps/web/src/features/chat/components/__tests__/TextPreviewModal.test.tsx
git commit -m "feat(chat): 텍스트 첨부 프리뷰 모달 추가"
```

---

## Task 4: FileAttachment text/plain → 모달 (TDD)

현재 비이미지 첨부는 클릭 시 즉시 다운로드. `text/plain`만 모달로 분기하고 나머지는 현행 유지.

**Files:**
- Modify: `apps/web/src/features/chat/components/FileAttachment.tsx`
- Test: `apps/web/src/features/chat/components/__tests__/FileAttachment.test.tsx`

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/features/chat/components/__tests__/FileAttachment.test.tsx`:
```tsx
// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FileAttachment } from '../FileAttachment';

afterEach(cleanup);

const txtAtt = { id: 'a1', fileName: 'message.txt', fileSize: 10, mimeType: 'text/plain', url: '/uploads/a.txt' };
const pdfAtt = { id: 'a2', fileName: 'doc.pdf', fileSize: 10, mimeType: 'application/pdf', url: '/uploads/a.pdf' };

describe('FileAttachment', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('파일 내용', { status: 200 })));
  });

  it('text/plain 클릭 시 프리뷰 모달을 연다', async () => {
    render(<FileAttachment attachment={txtAtt as never} />);
    fireEvent.click(screen.getByLabelText('message.txt 미리보기'));
    await waitFor(() => screen.getByText('파일 내용'));
    expect(screen.getByText('파일 내용')).toBeTruthy();
  });

  it('비텍스트 파일은 다운로드 링크로 렌더한다', () => {
    render(<FileAttachment attachment={pdfAtt as never} />);
    const link = screen.getByLabelText('doc.pdf 다운로드') as HTMLAnchorElement;
    expect(link.getAttribute('download')).toBe('doc.pdf');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test FileAttachment`
Expected: FAIL — `message.txt 미리보기` 라벨을 찾지 못함(현재는 다운로드 `<a>`만 존재).

- [ ] **Step 3: 구현**

`FileAttachment.tsx` 수정. 상단 import에 추가:
```tsx
import { TextPreviewModal } from './TextPreviewModal';
```

`export function FileAttachment` 본문 상단 state 선언부(`const [lightboxOpen, setLightboxOpen] = useState(false);` 다음 줄)에 추가:
```tsx
  const [textPreviewOpen, setTextPreviewOpen] = useState(false);
```

기존 비이미지 `return ( <a ...>...</a> );` 블록(현재 파일 끝 `return (` 부터 닫는 `);`까지)을 아래로 **교체**:
```tsx
  const isText = attachment.mimeType === 'text/plain';
  const cardClass =
    'group/att mt-1.5 flex max-w-md items-center gap-2.5 rounded-lg border border-zinc-700/60 bg-[#2c2e35] px-3 py-2 text-left transition-colors hover:border-zinc-600 hover:bg-[#34363c]';
  const cardInner = (
    <>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-zinc-700/40">
        {getFileIcon(attachment.mimeType)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-zinc-200 group-hover/att:text-white">
          {attachment.fileName}
        </div>
        <div className="text-[11px] text-zinc-500">{formatFileSize(attachment.fileSize)}</div>
      </div>
      <Download size={14} className="shrink-0 text-zinc-500 transition-colors group-hover/att:text-zinc-200" />
    </>
  );

  if (isText) {
    return (
      <>
        <button
          type="button"
          onClick={() => setTextPreviewOpen(true)}
          className={cardClass}
          aria-label={`${attachment.fileName} 미리보기`}
        >
          {cardInner}
        </button>
        {textPreviewOpen && (
          <TextPreviewModal
            fileName={attachment.fileName}
            url={attachment.url}
            onClose={() => setTextPreviewOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <a
      href={attachment.url}
      download={attachment.fileName}
      className={cardClass}
      aria-label={`${attachment.fileName} 다운로드`}
    >
      {cardInner}
    </a>
  );
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test FileAttachment`
Expected: PASS (2 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/FileAttachment.tsx apps/web/src/features/chat/components/__tests__/FileAttachment.test.tsx
git commit -m "feat(chat): text/plain 첨부 클릭 시 프리뷰 모달 연결"
```

---

## Task 5: ChatInput 초과 감지 → 확인 → 변환·전송 (구현)

> TipTap 에디터 의존으로 단위 테스트가 어렵다. 순수 로직은 Task 1에서 커버되며, 통합 동작은 Task 8(수동 런타임 검증)에서 확인한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

- [ ] **Step 1: import 추가**

`ChatInput.tsx` 상단 import 블록에 추가:
```tsx
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { isOverLengthLimit, buildTextAttachmentFile, LONG_MESSAGE_PLACEHOLDER } from '../lib/long-message';
```

- [ ] **Step 2: pending 상태 추가**

`const [files, setFiles] = useState<PendingFile[]>([]);` 근처 state 선언부에 추가:
```tsx
  const [pendingLong, setPendingLong] = useState<{
    content: string;
    mentionedUserIds: string[];
    existing: NonNullable<PendingFile['result']>[];
  } | null>(null);
```

- [ ] **Step 3: handleSubmit에 초과 분기 삽입**

`handleSubmit` 안에서 가드 라인
```tsx
    if ((!content && uploadedFiles.length === 0) || hasUploading) return;
```
바로 **다음 줄**에 삽입(아직 `sendingRef.current = true;` 전):
```tsx
    if (isOverLengthLimit(content)) {
      setPendingLong({ content, mentionedUserIds, existing: uploadedFiles });
      return;
    }
```

- [ ] **Step 4: 확인 핸들러 추가**

`handleSubmit` 정의 아래에 추가:
```tsx
  const confirmLongMessage = useCallback(async () => {
    if (!pendingLong) return;
    const { content, mentionedUserIds, existing } = pendingLong;
    setPendingLong(null);
    sendingRef.current = true;
    setIsSending(true);
    try {
      const uploaded = await uploadFile(buildTextAttachmentFile(content), () => {});
      if (!uploaded) throw new Error('upload failed');
      await onSendRef.current(
        LONG_MESSAGE_PLACEHOLDER,
        [...existing, uploaded],
        mentionedUserIds.length > 0 ? mentionedUserIds : undefined,
      );
      clearDraft();
      onTypingStopRef.current?.();
      setFiles([]);
      filesRef.current = [];
    } catch {
      // 업로드/전송 실패 — 입력과 첨부를 보존해 사용자가 재시도할 수 있게 둔다.
    } finally {
      sendingRef.current = false;
      setIsSending(false);
      requestAnimationFrame(() => editor?.commands.focus());
    }
  }, [pendingLong, clearDraft, editor]);
```

- [ ] **Step 5: ConfirmDialog 렌더**

JSX 반환부에서 `CreatePollModal`을 렌더하는 위치(grep: `<CreatePollModal`)를 찾아 그 **형제로** 추가:
```tsx
      {pendingLong && (
        <ConfirmDialog
          message="메시지가 너무 깁니다. 첨부파일로 보낼까요?"
          confirmLabel="첨부로 보내기"
          cancelLabel="취소"
          onConfirm={confirmLongMessage}
          onCancel={() => setPendingLong(null)}
        />
      )}
```

- [ ] **Step 6: 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0 errors. (uploadFile/onSendRef/onTypingStopRef/clearDraft/editor가 스코프에 있어야 함 — 모두 같은 컴포넌트 내부.)

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 2000자 초과 시 확인 팝업 후 .txt 첨부로 전환 전송"
```

---

## Task 6: web 메시지 길이 설정 폐기 (2000 고정)

**Files:**
- Modify: `apps/web/src/lib/system-settings.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- Modify: `apps/web/src/lib/__tests__/system-settings.test.ts`

- [ ] **Step 1: 테스트에서 폐기 함수 케이스 제거(먼저 테스트 정리)**

`apps/web/src/lib/__tests__/system-settings.test.ts`:
- import 목록(현재 16행 부근)에서 `getMaxMessageLength,` 제거.
- 아래 두 테스트 블록 삭제:
```ts
  it('returns default 2000 when maxMessageLength unset', async () => {
    ...
    expect(await getMaxMessageLength()).toBe(2000);
  });

  it('caps maxMessageLength to absolute hard cap 2000', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxMessageLength', value: '5000' }]);
    expect(await getMaxMessageLength()).toBe(2000);
  });
```

- [ ] **Step 2: system-settings.ts에서 함수·상수 제거**

`apps/web/src/lib/system-settings.ts`:
- 함수 제거(108~113행 부근):
```ts
export async function getMaxMessageLength(): Promise<number> {
  const map = await loadAll();
  const n = readNumber(map.get('site.maxMessageLength'));
  if (n === null || n <= 0) return ABSOLUTE_MAX_MESSAGE_LENGTH;
  return Math.min(n, ABSOLUTE_MAX_MESSAGE_LENGTH);
}
```
- 더 이상 쓰이지 않는 상수 제거(5행): `const ABSOLUTE_MAX_MESSAGE_LENGTH = 2000;`

- [ ] **Step 3: messages route를 2000 상수로 고정**

`apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`:
- import(7행)에서 `getMaxMessageLength` 제거:
```ts
import { getMaxUploadSizeBytes } from '@/lib/system-settings';
```
- 검증 블록(166~172행)을 교체:
```ts
  if (parsed.data.content.length > 2000) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '메시지는 2000자 이내여야 합니다' } },
      { status: 400 },
    );
  }
```

- [ ] **Step 4: 타입체크 + 테스트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test system-settings`
Expected: 0 errors, system-settings 테스트 통과.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/system-settings.ts apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts apps/web/src/lib/__tests__/system-settings.test.ts
git commit -m "refactor(web): 메시지 길이 설정 폐기, 2000 상수 고정"
```

---

## Task 7: admin 메시지 길이 설정 폐기

**Files:**
- Modify: `apps/admin/src/lib/system-settings.ts`
- Modify: `apps/admin/src/app/api/v1/admin/broadcast/route.ts`
- Modify: `apps/admin/src/app/settings/page.tsx`

- [ ] **Step 1: admin system-settings.ts에서 함수·상수 제거**

`apps/admin/src/lib/system-settings.ts`:
- `getMaxMessageLength` 함수 제거(108~113행 부근, web과 동일 형태).
- 미사용 상수 제거(5행): `const ABSOLUTE_MAX_MESSAGE_LENGTH = 2000;`

- [ ] **Step 2: broadcast route를 2000 상수로 고정**

`apps/admin/src/app/api/v1/admin/broadcast/route.ts`:
- import(7행)에서 `getMaxMessageLength` 제거:
```ts
import { getMaxUploadSizeBytes, getAllowedMimeTypes } from '@/lib/system-settings';
```
- 검증 블록(46~52행)을 교체:
```ts
  if (message.length > 2000) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'message는 2000자 이내여야 합니다' } },
      { status: 400 },
    );
  }
```

- [ ] **Step 3: 관리자 설정 페이지에서 row 삭제**

`apps/admin/src/app/settings/page.tsx` 44행 제거:
```ts
      { key: 'site.maxMessageLength', label: '최대 메시지 길이', description: '채팅 메시지 한 건의 최대 문자 수입니다 (절대 상한 2000자).', type: 'number', defaultDisplay: '2000자' },
```

- [ ] **Step 4: admin 타입체크 + lint**

Run: `pnpm --filter @campfire/admin typecheck && pnpm --filter @campfire/admin lint`
Expected: 0 errors.

- [ ] **Step 5: 커밋**

```bash
git add apps/admin/src/lib/system-settings.ts apps/admin/src/app/api/v1/admin/broadcast/route.ts apps/admin/src/app/settings/page.tsx
git commit -m "refactor(admin): 메시지 길이 설정 폐기, 2000 상수 고정"
```

---

## Task 8: 전체 검증 + 수동 런타임 검증

- [ ] **Step 1: 전체 verify**

Run:
```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web test
pnpm --filter @campfire/admin typecheck
```
Expected: 신규 코드 관련 0 errors. (워크트리 환경상 DB 필요 API 테스트·소켓 mock 테스트의 기존 실패는 무관 — baseline과 대조해 신규 실패만 0인지 확인.)

- [ ] **Step 2: 수동 런타임 검증 (로컬 dev)**

로컬 dev 서버를 띄우고(`pnpm --filter @campfire/web dev`, `.env`의 DIRECT_URL 필요) 다음 시나리오를 확인:
1. 채팅 입력창에 2,000자 초과 텍스트 입력 후 전송 → "메시지가 너무 깁니다. 첨부파일로 보낼까요?" 팝업.
2. 취소 → 입력 보존, 전송 안 됨.
3. 다시 전송 → 확인 → `message.txt` 첨부 메시지가 게시되고 본문은 `[긴 메시지 — 첨부 참조]`.
4. 첨부 클릭 → 모달에 전체 텍스트 표시(다운로드 아님). 다운로드 버튼으로 파일 저장 가능.
5. **스레드 답글 컴포저**에서 동일 시나리오 1~4 반복(동일 ChatInput 사용 → 자동 적용). 스레드 답글로 .txt 첨부가 게시되고 프리뷰 동작.
6. 2,000자 이하 일반 메시지는 팝업 없이 평소대로 전송(회귀 없음).

- [ ] **Step 3: 도메인 audit (가능 시)**

Run: `bash scripts/audit/run.sh chat` (해당 도메인 audit 존재 시)
Expected: exit 0, 점수 하락 없음.

- [ ] **Step 4: 운영 DB 설정 행 정리(배포 후, 선택)**

`site.maxMessageLength` 설정 행이 운영 DB에 있으면 1회성 삭제(코드가 더 이상 읽지 않으므로 무해하지만 정리 차원). 스키마 마이그레이션 아님.

---

## Self-Review 체크 (작성자 확인 완료)

- **스펙 커버리지:** 핵심기능(팝업·변환·프리뷰·다운로드)=Task 1·3·4·5, 2000기준=Task 1·6·7, 설정폐기=Task 6·7, 스레드 패리티=Task 8 Step2-5(라우트 무변경 검증), 코드언어변환=비목표(미포함). 모두 매핑됨.
- **placeholder 스캔:** TBD/TODO 없음. 모든 코드 스텝에 실제 코드 포함.
- **타입 일관성:** `isOverLengthLimit`/`buildTextAttachmentFile`/`LONG_MESSAGE_PLACEHOLDER`(Task1) → Task5에서 동일 시그니처 사용. `TextPreviewModal` props(`fileName`,`url`,`onClose`)(Task3) → Task4에서 동일 사용. 일치.
