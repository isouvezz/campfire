# Spec: DM 나가기 (각자 hide, A 정책)

- **Date**: 2026-05-08
- **Status**: Approved (브레인스토밍 합의)
- **Owner**: AI 에이전트 (Claude)
- **Reviewers**: 재헌
- **Related**: `2026-05-08-dm-and-sidebar-fixes-design.md` §5 (정책 합의)

## 1. Why

DM 정리 방법이 0인 상태. 메신저 일반 패턴(KakaoTalk, Slack, Discord)대로 본인만 hide 가능하도록.

## 2. 정책

A 정책 — **본인만 hide**.
- 상대방은 그대로 봄. 메시지 history 보존.
- 한쪽이 일방적으로 둘의 history 삭제 X (양쪽 권리 보호).
- 새 메시지 수신 시 자동 reactivate.

## 3. 데이터 모델

새 테이블 `DmHide`:

```prisma
model DmHide {
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  hiddenAt  DateTime @default(now()) @map("hidden_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@id([userId, channelId])
  @@index([userId])
  @@map("dm_hides")
}
```

- 비파괴적 추가 (Tier 2 자체 머지 가능)
- composite PK 로 user×channel 유니크 보장 (중복 hide 방지)
- ON DELETE CASCADE: User·Channel 삭제 시 자동 정리

## 4. API

### DELETE /api/v1/dm/{channelId}

본인 hide. 채널이 DM 타입이고 본인이 그 DM의 한쪽이어야 함.

검증:
- 인증 필수 (`auth()` session)
- 채널 존재 + `type === 'DM'`
- 채널 name `dm:{id1}:{id2}` 패턴에 본인 ID 포함

처리:
```ts
await prisma.dmHide.upsert({
  where: { userId_channelId: { userId, channelId } },
  create: { userId, channelId },
  update: { hiddenAt: new Date() },  // 재 hide 시 시각 갱신
});
```

응답: `{ data: { success: true } }`

### GET /api/v1/dm (기존, cleanup 추가)

기존 query에 추가 로직:
1. 본인의 DmHide rows fetch (channelId set)
2. 각 hide된 channel의 `lastMessageAt > hiddenAt`이면 hide row 삭제 (auto-reactivate)
3. 최종 hide된 channelId set 제외하고 DM 목록 반환

```ts
// 본인 hide 목록
const hides = await prisma.dmHide.findMany({
  where: { userId },
  select: { channelId: true, hiddenAt: true },
});

// reactivate 대상 (마지막 메시지가 hide 이후) — 일괄 삭제
const reactivateIds: string[] = [];
for (const hide of hides) {
  const lastMessage = await prisma.message.findFirst({
    where: { channelId: hide.channelId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (lastMessage && lastMessage.createdAt > hide.hiddenAt) {
    reactivateIds.push(hide.channelId);
  }
}
if (reactivateIds.length > 0) {
  await prisma.dmHide.deleteMany({
    where: { userId, channelId: { in: reactivateIds } },
  });
}

// 최종 hidden set
const hiddenIds = new Set(hides.filter(h => !reactivateIds.includes(h.channelId)).map(h => h.channelId));

// 기존 DM 목록 query에서 hiddenIds 제외
const dmChannels = await prisma.channel.findMany({
  where: { type: 'DM', name: { contains: userId }, id: { notIn: [...hiddenIds] } },
  // ... 기존 select/include
});
```

성능: hide 5건 이상이면 N+1 query 발생. 그러나 일반 사용자가 DM 5건 이상 hide할 가능성 작음. 운영 사용 패턴 보고 N+1 최적화 필요시 후속 (`groupBy` + 단일 messages query).

## 5. UI

### 사이드바 DM 항목 — X 버튼

`apps/web/src/components/layout/Sidebar.tsx`의 DM 항목 (line ~349 부근):

```tsx
<li key={dm.channelId} className="group/dm relative">  {/* group/dm 추가 */}
  <button onClick={...} className="...">
    {/* 기존 DM 항목 — avatar, name, last message, unread badge */}
  </button>
  <button
    type="button"
    onClick={(e) => { e.stopPropagation(); setHideDmTarget(dm); }}
    className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/dm:opacity-100"
    title="대화 숨기기"
    aria-label="대화 숨기기"
  >
    <X size={12} />
  </button>
</li>
```

기존 unread badge가 있을 경우 X 버튼이 그것과 충돌 X — unread는 button 안 우측이고 X는 button 밖 absolute. 단 hover 시 X 노출하면 unread 가려질 수도 → unread는 `pr-7` (X 위치 만큼 padding) 으로 회피.

### Confirm 모달

기존 `ConfirmDialog` 컴포넌트 있는지 확인. 없으면 단순 inline 모달:

```tsx
{hideDmTarget && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
    <div className="rounded-lg bg-zinc-900 p-6 text-zinc-200 shadow-xl">
      <h3 className="text-lg font-semibold">대화를 사이드바에서 숨길까요?</h3>
      <p className="mt-2 text-sm text-zinc-400">
        메시지는 보존되며, 새 메시지가 오면 다시 나타납니다.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={() => setHideDmTarget(null)} className="...">취소</button>
        <button onClick={handleHideDm} className="bg-red-600 ...">숨기기</button>
      </div>
    </div>
  </div>
)}
```

`handleHideDm`:
```ts
const handleHideDm = async () => {
  if (!hideDmTarget) return;
  const res = await fetch(`/api/v1/dm/${hideDmTarget.channelId}`, { method: 'DELETE' });
  if (res.ok) {
    setDmList((prev) => prev.filter((d) => d.channelId !== hideDmTarget.channelId));
    toast('대화를 숨겼습니다', 'success');
  } else {
    toast('숨기기 실패', 'error');
  }
  setHideDmTarget(null);
};
```

## 6. Auto-reactivate 흐름

1. 사용자 A가 DM 채널 hide → DmHide row 생성
2. 상대방 B가 새 메시지 전송 → socket이 사용자 A에게 `chat:message:received` broadcast
3. A의 사이드바가 `dm-list-refresh` 이벤트 dispatch (기존 로직)
4. DM 목록 GET (`/api/v1/dm`) — 본 spec §4의 cleanup 로직: 새 메시지가 hide 이후이므로 hide row 삭제
5. DM 목록에 채널 다시 노출 → 사이드바에 자동 등장

추가 코드 변경 X — 기존 socket 이벤트 그대로 활용.

## 7. 영향 받는 파일

### 신규
- `prisma/migrations/<timestamp>_add_dm_hides/migration.sql`
- `apps/web/src/app/api/v1/dm/[channelId]/route.ts` (DELETE 라우트)

### 수정
- `prisma/schema.prisma` — DmHide 모델 추가
- `apps/web/src/app/api/v1/dm/route.ts` — cleanup 로직 + 응답 query에서 hidden 제외
- `apps/web/src/components/layout/Sidebar.tsx` — X 버튼 + 모달 + handleHideDm

### 테스트
- `apps/web/src/app/api/v1/dm/__tests__/dm-hide.test.ts` (신규) — DELETE + cleanup 매트릭스
- 또는 기존 테스트 파일에 추가

## 8. 작업 흐름

1. PR 단일 — `feat/dm-leave` 브랜치
2. Task: schema/migration → DELETE 라우트 → 목록 cleanup → UI → 테스트
3. typecheck + lint + test PASS
4. main 머지 + deploy
5. 운영 검증: 김강사 계정 (PR 2 시드)으로 DM 1건 hide → 학생 계정으로 메시지 전송 → 김강사 사이드바에 reactivate

## 9. Out of scope

- DM mute (알림 끄기) — 별 백로그
- 복수 사용자 group DM — 별 백로그
- 명시 POST reactivate 라우트 — 자동 reactivate로 충분 (YAGNI)
- DmHide 인덱스 최적화 — 운영 사용 후 필요 시

## 10. 위험·완화

| 위험 | 완화 |
| --- | --- |
| Auto-reactivate cleanup이 DM 목록 GET 시 N+1 query | 일반 사용자 hide 5건 이내 예상. 운영 사용 패턴 확인 후 groupBy 최적화 |
| Hide된 DM에서 메시지 history 직접 URL 접근 시 동작 | hide는 사이드바 표시만 영향. 메시지 history는 직접 URL `/dm/{channelId}`로 접근 가능 (그대로). 의도된 동작 |
| 동시 hide + reactivate race | DmHide upsert는 atomic. cleanup deleteMany도 atomic. race 안전 |
| 모달 외부 클릭 시 닫힘 동작 누락 | spec에 명시. 기존 ConfirmDialog 재사용 시 자동 |

## 11. Success criteria

- [ ] prisma migration 적용 → `dm_hides` 테이블 생성 + Channel·User FK
- [ ] 사이드바 DM hover X 버튼 → 모달 → 숨기기 → 즉시 사이드바에서 사라짐
- [ ] hide 후 직접 URL `/dm/{channelId}` 접근 시 메시지 그대로 (hide는 표시만 영향)
- [ ] 상대방이 새 메시지 보내면 hide된 사용자의 사이드바에 자동 노출
- [ ] 상대방 화면엔 hide 동작 영향 0
- [ ] 매트릭스 테스트 PASS
