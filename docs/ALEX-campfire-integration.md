# ALEX → campfire 연동 핸드오프

> 작성: 2026-06-02. campfire에 ALEX(AI 학습 튜터) 챗봇을 DM 형태로 붙이기 위한 조사 결과 + 구현안.
> 여러 저장소(glob-chip / glob-alex-main / axp-common-python-main / campfire)를 가로질러 확인한 내용이라
> 새 세션에서 이 문서만 읽으면 이어서 작업 가능하도록 정리함.
> 표기: ✅ = 코드로 검증됨, ⚠️ = 추정/미확정(코드 밖 확인 필요).

## 0. 등장 저장소 정리

| 저장소 | 정체 | ALEX 관련 |
|---|---|---|
| `/Users/jake/Desktop/workspace/lms/glob-chip` | Rocket.Chat 포크 (클래스챗). likelion-8.1.3 | ALEX를 **호출하는** 쪽 |
| `/Users/jake/Downloads/axp-common-python-main` | **실제 운영 ALEX 서버** = `api.likelion.net` 공통 게이트웨이 (FastAPI) | ALEX 본체 ✅ |
| `/Users/jake/Downloads/glob-alex-main` | ALEX **구버전/별개** (경로 `/api/v1/chat`, course_id 정수) | 운영본 아님 |
| `/Users/jake/Desktop/workspace/lms/campfire` | 신규 채팅 플랫폼 (Next.js + Fastify + Socket.io + Prisma) | ALEX를 **붙일** 대상 |

## 1. 실제 ALEX 서버 계약 (axp-common-python-main) ✅

운영 ALEX = `api.likelion.net` 공통 게이트웨이이자 RAG 본체. **외부 ALEX 백엔드를 또 부르지 않고 여기서 직접 RAG+LLM 실행.**

- **엔드포인트**: `POST /api/common/alex/chat` (LEO는 `/api/common/leo/chat`)
  - 라우팅: `app/main.py:58-63`, 핸들러: `app/axp/alex/v1/chat/api/chat_api.py:14-38`
- **인증**: 헤더 `X-API-Key` == `settings.ALEX_API_KEY`
  - `app/axp/dependency/auth_repository.py:10-24`
  - **조건부**: 서버에 `ALEX_API_KEY` 미설정 → 검사 통과(누구나). 설정됨 → 불일치/누락 시 **401**.
- **요청 body** (`app/axp/alex/v1/chat/schema/chat_schema.py:7-19`):
  ```
  query: str (1~2000)        필수
  user_id: str               필수  (클래스챗에선 username을 넣음)
  course_id: str             필수  ← 문자열! (예: "kdt-python-1st"), Course DB 조회 키
  username: Optional[str]    호칭용
  room_id: Optional[str]     클래스챗 DM 전송 대상 room (아래 §2 참조)
  ```
- **반환**: `data = ai_answer`(답변 텍스트) 포함해서 돌려줌 (`chat_usecase.py:204`).
  - 단 핸들러 `response_model=SimpleChatResponse`(SuccessBaseResponse)라 FastAPI 직렬화에서 `data`가
    필터링될 가능성 있음 ⚠️ — campfire에서 동기 응답으로 답을 받으려면 실제 응답 JSON을 한 번 찍어 확인할 것.

### 구버전(glob-alex-main)과의 차이 — 헷갈리지 말 것
- 구버전 경로 `/api/v1/chat`, `course_id: int`, 응답 `{answer, sources, confidence, ...}` 동기.
- **운영본은 위 §1이 정답.** course_id는 문자열.

## 2. room_id = ALEX 응답이 돌아오는 메커니즘 ✅ (가장 중요)

`app/axp/alex/v1/chat/usecase/chat_usecase.py:177-205`:

- `room_id`가 **있으면**: ALEX가 답변 생성 후 **스스로 클래스챗에 로그인해서 그 방에 DM으로 답을 써넣음.**
  - `ClassChatService` (`app/core/service/classchat_service.py`):
    - 로그인: `POST https://{course_id}{CLASSCHAT_BASE_URL}/api/v1/login` (계정: `CLASSCHAT_ALEX_USERNAME/PASSWORD`)
    - 전송: `POST https://{course_id}{CLASSCHAT_BASE_URL}/api/v1/chat.sendMessage` (헤더 `X-Auth-Token`/`X-User-Id`)
    - **course_id가 서브도메인으로 쓰임**: `{course_id}.chat.yk8s.me`
- `room_id`가 **없으면**: 클래스챗 전송 건너뛰고 답변만 생성/반환.

→ **glob-chip이 fire-and-forget인 이유**: room_id를 넘기면 ALEX가 ALEX봇 계정으로 직접 그 DM 방에 답을
써넣으므로, glob-chip은 HTTP 응답을 읽을 필요가 없음.

## 3. glob-chip의 ALEX 호출 방식 ✅

- 호출 목적지: `{API_BASE_URL}/api/common/alex/chat` (server는 `ALEX_CHAT_URL` env 우선).
  - `API_BASE_URL`은 likelion setting, `requireEnv`로 강제 (`server/settings/likelion.ts:55`), 기본 폴백 `https://api.likelion.net`.
- 호출 위치 2곳:
  - 클라이언트: `apps/meteor/client/lib/chats/flows/sendMessage.ts:124-131` (엔드포인트), `:447~` (payload/fetch)
  - 서버: `apps/meteor/server/likelion/notify/AfterSaveAlexChat.ts:188-256`
- payload: `{query, user_id, course_id, username, room_id}` (room_id = message.rid)
- **glob-chip은 `X-API-Key`를 안 보냄.** 헤더는 Content-Type/Accept만.
  - ⚠️ 그런데도 운영이 도는 건 → 운영 ALEX가 키 검증을 안 켰거나(빈 값), 내부망/프록시로만 보호하는 구성일 가능성.
    (코드 밖 확인 필요: `sm-axp-prod-env`에 `ALEX_API_KEY` 채워졌는지)

## 4. campfire 연동 설계 (DM 형태) — 권장안

### 4.1 핵심 결정: room_id 쓰지 말고 동기 호출
- ❌ room_id 방식: campfire가 Rocket.Chat 호환 API(`/api/v1/login`+`/chat.sendMessage`)를 course별 서브도메인으로
  노출해야 ALEX가 답을 써넣을 수 있음 → 과함, 비권장.
- ✅ **room_id 없이 호출 → 응답의 ai_answer를 받아 campfire가 직접 ALEX 봇 메시지로 게시.**

### 4.2 campfire DM 구조 (검증된 사실) ✅
- DM 채널: `type='DM'`, `name='dm:{userIdA}:{userIdB}'`(정렬), `isPrivate=true`, classId=생성자의 첫 enrollment.
  - 생성: `apps/web/src/app/api/v1/dm/route.ts:102-192`, 헬퍼 `apps/web/src/app/api/v1/dm/_lib.ts`
  - 양쪽 participant가 `channelMember` row로 등록됨.
- DM 생성 검증(`validateCreateDmInput`, `_lib.ts:143-154`)은 빈값/자기자신만 막음 → **봇 대상 DM 생성 가능.**
- 사람의 DM 메시지 전송: `chat:message:send` 핸들러(`apps/api/src/socket/chat-handler.ts:188~`)에서 enrollment+
  canAccessChannelContent 통과(사람은 생성자라 enrollment 있음, channelMember라 통과). → **이미 동작.**
- canAccessChannelContent: private은 channelMember면 통과 (`packages/shared/src/permissions/channel-access.ts:57~`).

### 4.3 왜 막히지 않는가 (앞선 "차단지점 3개"는 우리 흐름엔 대부분 무관)
- ALEX 답변은 **서버사이드 prisma.message.create + io.emit**로 직접 작성 → `chat:message:send`(enrollment 검증)도
  `bot/send`(DM 차단, `apps/web/src/app/api/v1/bot/send/route.ts:46-48`)도 안 거침.
- ALEX는 소켓으로 메시지를 안 보냄 → **무한 루프 없음.**
- **실제 유일한 과제**: 사용자가 ALEX와의 DM을 *시작*하게 만들기. `users/search`(`apps/web/src/app/api/v1/users/search/route.ts:26-34`)는
  enrollment 있는 유저만 반환 → ALEX(enrollment 없음)는 검색에 안 뜸.
  - 간단 해법: "ALEX에게 질문" 버튼 → `POST /api/v1/dm { targetUserId: ALEX_BOT_USER_ID }` 직접 호출(검색 수정 불필요).
  - 또는 users/search에 globalRole='BOT' UNION 추가(멘션 후보 등 노출 side effect 점검 필요).

### 4.4 구현할 파일

**① `apps/api/src/config/env.ts`** — config에 추가:
```ts
  alex: {
    apiUrl: optional('ALEX_API_URL', ''),            // 예: https://api.likelion.net/api/common/alex  또는 로컬 ALEX
    apiKey: optional('ALEX_API_KEY', ''),            // 운영 키 (로컬은 비워도 됨)
    botUserId: optional('ALEX_BOT_USER_ID', ''),     // 시딩한 ALEX User.id
    timeoutMs: parseInt(optional('ALEX_TIMEOUT_MS', '8000'), 10),
    defaultCourseId: optional('ALEX_DEFAULT_COURSE_ID', ''),       // 문자열! (예: "kdt-python-1st")
    courseMap: JSON.parse(optional('ALEX_COURSE_MAP', '{}')) as Record<string, string>, // classId(UUID)->course_id(str)
  },
```
주의: 엔드포인트 경로. apiUrl을 `.../api/common/alex`까지 둘지, 베이스만 둘지 통일할 것. 클라이언트에서 `${apiUrl}/chat` 조립 권장.

**② `apps/api/src/lib/alex/client.ts`** (신규):
```ts
import { config } from '../../config/env.js';

export interface AlexChatResult { answer: string; }

export async function callAlex(params: { query: string; userId: string; courseId: string; username?: string }):
  Promise<AlexChatResult | null> {
  if (!config.alex.apiUrl || !params.courseId) return null;
  try {
    const res = await fetch(`${config.alex.apiUrl}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(config.alex.apiKey ? { 'X-API-Key': config.alex.apiKey } : {}),
      },
      body: JSON.stringify({
        query: params.query,
        user_id: params.userId,
        course_id: params.courseId,
        username: params.username,
        // room_id 의도적으로 생략 — 동기 응답으로 답을 받는다
      }),
      signal: AbortSignal.timeout(config.alex.timeoutMs),
    });
    if (!res.ok) { console.error('[alex] API error', res.status, await res.text().catch(() => '')); return null; }
    const body = await res.json();
    // ⚠️ 실제 응답 JSON 모양 확인 필요: { success, message, data: <answer 또는 {answer}> }
    const answer = typeof body?.data === 'string' ? body.data : body?.data?.answer ?? body?.answer;
    return answer ? { answer } : null;
  } catch (err) { console.error('[alex] call failed:', err); return null; }
}
```

**③ `apps/api/src/socket/chat-handler.ts`** — `chat:message:send` try 블록의 마지막 브로드캐스트
(`socket.to(...).emit('chat:message:received', broadcastPayload)`) **직후**에 추가:
```ts
import { callAlex } from '../lib/alex/client.js';
import { config } from '../config/env.js';
// getDmParticipants 는 이미 import 되어 있음

if (channel.type === 'DM' && config.alex.botUserId && socket.user.id !== config.alex.botUserId) {
  const participants = getDmParticipants(channel.name);
  if (participants.includes(config.alex.botUserId)) {
    const courseId = config.alex.courseMap[channel.classId] || config.alex.defaultCourseId;
    if (courseId) {
      void (async () => {
        const result = await callAlex({ query: parsed.data.content, userId: socket.user.name, courseId, username: socket.user.name });
        if (!result?.answer) return;
        const reply = await prisma.message.create({
          data: { channelId: parsed.data.channelId, userId: config.alex.botUserId, content: result.answer },
          include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        });
        io.to(`channel:${parsed.data.channelId}`).emit('chat:message:received', {
          id: reply.id, channelId: reply.channelId, userId: reply.user.id,
          userName: reply.user.name, userAvatarUrl: reply.user.avatarUrl, userRole: null,
          isBot: true, content: reply.content, attachments: [],
          createdAt: reply.createdAt.toISOString(), isDirectMessage: true,
        });
      })().catch((e) => console.error('[alex] DM reply failed', e));
    }
  }
}
```

**④ ALEX 봇 시딩 (1회)** — enrollment·WebhookBot 불필요(DM은 channelMember만 씀):
```ts
const alex = await prisma.user.create({
  data: { email: 'alex@campfire.local', name: 'ALEX', globalRole: 'BOT', apiKey: crypto.randomUUID() },
});
// 출력된 alex.id → ALEX_BOT_USER_ID 로 .env 설정
```

**⑤ 진입점** — "ALEX에게 질문" 버튼이 `POST /api/v1/dm { targetUserId: ALEX_BOT_USER_ID }` 호출(검색 수정 없이 동작).

### 4.5 side effect 점검 (CLAUDE.md 규칙)
- ✅ ALEX 답변 서버사이드 작성 → 핸들러 재진입/무한루프 없음.
- ✅ hook은 DM + 참가자에 ALEX 포함일 때만 → 일반 채널/DM 영향 0.
- ✅ bot/send·소켓 enrollment 검증 안 건드림.
- ⚠️ 사람 메시지의 DM 푸시 fanout이 ALEX(봇)에게 push 시도 → 토큰 없어 no-op이나 불필요 쿼리 1회. 봇 수신자 제외 권장.
- ⚠️ ALEX 답변은 push fanout을 안 타므로 DM 닫아둔 사용자에게 답변 푸시 안 감. 필요시 reply 후 `sendPushToUsers([humanId], ...)` 추가.

## 5. 미확정/결정 필요 항목

1. **ALEX_API_KEY 실제 값** ⚠️ — AWS Secret Manager `sm-axp-prod-env`. 로컬은 키 없이도 가능(타깃 ALEX가 키 미설정 시).
2. **course_id 매핑** — campfire `Class.id`는 UUID이고 강의 정수/문자열 course_id 연결 필드 없음(`ExternalIdentity`는 유저용).
   - 1차: `ALEX_COURSE_MAP`(classId→course_id 문자열) 또는 `ALEX_DEFAULT_COURSE_ID` 단일값.
   - 장기: `Class`에 `alexCourseId String?` 추가(마이그레이션).
   - DM엔 강의 맥락이 본질적으로 없음 → 단일 과정 배포면 default로 충분.
3. **동기 응답에 answer가 실제로 담겨 오는지** ⚠️ — `response_model=SimpleChatResponse` 필터링 영향. 실제 호출로 JSON 확인.
4. **호출 대상** — 운영 게이트웨이(`api.likelion.net/api/common/alex/chat`) vs 로컬 ALEX(axp-common 직접 기동). 로컬 개발은 후자 권장(키 불필요).

## 6. 플랫폼/인프라 단서

- ALEX 비밀값: **AWS Secret Manager** (`sm-axp-dev-env`/`sm-axp-prod-env`), 서울 리전(`ap-northeast-2`), S3 버킷 `classjam-stt-data`. (boto3만 사용, OCI/KT SDK 없음) ✅
- 클래스챗 도메인 `*.chat.yk8s.me` → **Kubernetes** 운영 정황 ⚠️ (컴퓨팅이 EKS인지 타 k8s인지는 인프라 레포/kubectl 컨텍스트 확인 필요)
- campfire 인프라는 `infra/terraform`에 **OCI** 사용 → 조직이 AWS/OCI 병행 정황.

## 7. 다음 액션 체크리스트

- [ ] 운영/로컬 ALEX의 `ALEX_API_KEY` 설정 여부 확인 (`sm-axp-prod-env` 또는 로컬 .env)
- [ ] `/api/common/alex/chat` 실제 응답 JSON 모양 확인 (room_id 없이 호출 시 answer 반환되는지)
- [ ] course_id 매핑 방식 결정 (env map vs Class 필드)
- [ ] ALEX 봇 User 시딩 + ALEX_BOT_USER_ID 설정
- [ ] env.ts / alex/client.ts / chat-handler.ts 구현
- [ ] "ALEX에게 질문" 진입점 UI
- [ ] 로컬에서 Chrome DevTools MCP로 DM 자동응답 동작 검증
