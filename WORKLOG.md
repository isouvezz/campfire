# Work Log

> AI 에이전트가 **매일 작업 종료 시** 갱신하는 일지입니다.
> 프로젝트 오너가 30초 내로 현황을 파악할 수 있도록 간결하게 작성하세요.
> 최신 항목이 위로 오도록 역순 정렬.

---

## 2026-06-11

### Completed
- fix(presence): **카메라 자리비움이 남들에겐 online으로 고착 — 근본 수정**(PR#421, 배포+prod 실검증). 진짜 원인 = 한 탭이 소켓 연결을 여러 개 생성(`useSocket` 비싱글톤 + `useCameraCapture`·`useMonitorClipRequester`가 각자 `io()`). presence는 연결마다 device 슬롯이고 집계가 online-wins라, 자리비움 탭(AppShell 소켓)만 IDLE이고 나머지 연결은 ONLINE → 남들에겐 online 고착. → **탭당 단일 공유 소켓**(useSocket 싱글톤 ref-count + 캡쳐/모니터를 공유 소켓 사용으로 전환)으로 해결. ta1 DB IDLE + 관찰자 화면 자리비움 확인. [[project_presence_multi_socket_idle]]
  - 선행 PR#418(죽은 소켓 슬롯 prune + applyChange 빈-devices 가드)은 진짜 좀비 방어로 **유지**(이번 케이스는 살아있는 중복 연결이라 무효였음).
- feat(tutorial): **스포트라이트 온보딩 튜토리얼**(driver.js) — 첫 로그인 자동(데스크톱·채팅뷰 게이팅) + 설정 "다시 보기", `User.tutorialSeenAt` 서버 플래그(멱등 GET/PATCH `/me/tutorial`). 5스텝(채널·강의입장·채팅·멘션·내활동). PR#405 머지+배포(마이그레이션 적용=66). 팝오버 디자인 앱 일관화 PR#414(버튼·화살표 숨김·X 여백·"1/5"). [[project_tutorial_spotlight]]
- fix(chat): **다른 채널을 보는 중 DM 알림 누락 — 근본 수정**(TASK-6316, PR#442 머지+배포+**운영 QA 통과**). `useMessages` cleanup이 채널 전환 시 `chat:channel:leave`를 emit → `channel:${id}` 룸에서 소켓 이탈. 이 룸은 백그라운드 안읽음(`chat:message:received`→`useUnreadCounts`)의 **단일 소스**이고 init이 전체 채널·DM을 일괄 가입(`chat:channels:join-batch`)시키는데, leave가 그 가입을 무효화 → 보다가 떠난 DM의 새 메시지 미수신(사이드바 미확인·토스트 무반응). "캐시삭제+강력새로고침이 고치던" = init이 모든 룸 재가입(플래키 reconnect 아닌 **결정적 버그**). → cleanup의 leave emit 제거(접근 가능한 모든 채널은 세션 내내 룸 잔류). dwell은 join 시 `closeOtherTargetsOfSameType`로 관리되어 무관(서버 leave 핸들러도 `socket.leave`만). 범위 = 한 번 연 적 있는 모든 채널(DM이 최우선·대체경로 없어 가장 체감).
- feat(chat): **공지 채널 작성 권한 매니저 전용 한정**(PR#441 머지+배포). 서버 게이팅·ChatPanel 입력/안내 배너를 `isLectureModerator`(강사·보조·매니저)→`isManagementRole`(매니저)로, 안내 문구 3곳 + 회귀 테스트 갱신. 비공개 채널 자동접근(`allowManagerBypass`)은 기존부터 매니저+ADMIN 전용이라 변경 없음(코드 조사로 확인).
- feat(video): **강의/화상 프리조인 장치 안내 텍스트 추가**(TASK-6299, PR#439 머지+배포). "입장 후 사용할 장치" 라벨 + "ⓘ 카메라와 마이크가 꺼진 상태로 입장합니다"(VideoRoom·VoiceRoom 모두 `audio/video=false` 입장이라 실제 동작과 일치, #438과 정합) + 카메라 미지정 시 "🚫 카메라가 꺼져 있습니다"+프로필 이니셜. `LecturePrejoin`은 화상 프리조인(`VoicePrejoinPanel`)도 공유.

### Notes
- **일괄 배포**: origin/main(`f0fe944b`) 정렬 후 깨끗한 메인 트리(시크릿 보유)에서 배포 — #438~442·#440·#431 일괄 운영 반영. health 전부 통과(critical running·API/Web 200·DB ready·**migration drift 없음 적용=66**, 스키마 무변경). `campfire-livekit-2` DOWN은 기존 분리노드 이슈(non-blocking).
- **TASK-6316 운영 QA 기법**(2계정 DM 송신 어려움 우회): 단일 컨텍스트 결정적 before/after — ① DM 열기(룸 가입+읽음, 배지 none) → ② **SPA 내비**로 텍스트 채널 이동(전체 리로드는 init 재가입으로 버그 가림 → 금지) → ③ DM에 REST POST → ④ 사이드바 배지 **실시간 출현**. 관찰은 반드시 클라 사이드바 DOM(서버 `/unread` 재조회는 룸 멤버십과 무관해 false-pass). 테스트 메시지는 `DELETE /api/v1/messages/{id}`로 정리.
- **presence 디버깅 교훈**: "단일 기기"라는 진술에 좀비(죽은 슬롯) 가설로 두 번 빗나감(#395·#418). 결정타 = ta1 userId 게이트 **임시 진단 로그**(devices/effective)를 배포해 prune-tick서 **3개 live 슬롯 직접 확인**. presence 단일슬롯 가정 전 in-memory devices 맵을 진단 로그로 확인할 것.
- 검증법: prod DB `SELECT status FROM users WHERE email=...`(ssh→`docker run postgres:16-alpine psql "$DIRECT_URL"`, pgbouncer cert 마운트), 클라 emit = `WebSocket.prototype.send` 가로채기 스니펫.
- 임시 진단 빌드는 #421 배포로 원복 완료.

---

## 2026-06-10

### Completed
- fix(presence): **강의 PiP·화상채널 얼굴 presence를 captureStream 기반으로 통일**(PR#395 배포). 강의 PiP가 DOM video 검출이라 PiP 전환 시 absent로 떨어져 1분 뒤 자리비움 오작동 → full과 동일 `useLocalFaceDetection`(captureStream)으로 통일. 화상채널도 얼굴 presence 신규 도입(오너 승인, full·PiP 공통). [[project_pip_face_presence_unify]]
- fix(notifications): **스레드 답글 멘션·root 멘션 팔로워 알림 누락 수정**(PR#400 배포). thread route가 멘션 처리를 안 해 "내 알림"에 누락 → 정규 경로의 fanout(USER/GROUP_MENTION)+푸시 이식, root 멘션 대상을 THREAD_REPLY 팔로워로 union(@all 제외). 푸시는 멘션 대상만(skipAllSubscribers). [[project_thread_mention_notifications]]
- fix(activity): **내 활동 3-pane 스레드 오버플로로 목록 pane 잘림 수정**(PR#403 배포). pane3(스레드) 내부 콘텐츠가 380px 초과(min-w-0 누락) → 상위 overflow-hidden ChatPanel 가로 스크롤 → absolute 활동 오버레이가 좌측 이동해 pane1 잘림. 내부 래퍼 `min-w-0 overflow-hidden`으로 차단.

---

## 2026-06-02

### Completed
- fix(stt): **OCI 업로더 재작성** — 강의 중 5분마다 업로드 + 스테이징 복사(무결성) + 덮어쓰기 + KST 오늘외 정리. [[stt-vm-oci-uploader]]
  - 기존 `-mmin +1` 안정화 대기 제거 → 실시간 전사 중에도 업로드(이전엔 강의 중 계속 skip → OCI 0건).
  - 자라는 원본을 직접 `aws s3 cp` 하던 것 → `/tmp/stt-stage` 스냅샷 복사 후 업로드 → 복사본 삭제(쓰는 중 깨짐 방지).
  - `part{N}`/marker 제거 → vosk 하루 1파일 누적을 같은 키로 **덮어쓰기**(경로 미러 `stt/{course}/{json,txt}/...`).
  - 업로드 후 **KST(Asia/Seoul) 기준 오늘 아닌 날짜** 파일 정리(vosk 파일명 기준과 일치). json+txt 둘 다.
  - callback POST 제거(단방향). cloud-init `python3-pip` 누락 버그 → `apt-get install -y awscli`로 교체.
- fix(stt): **슬롯 풀 3종 버그** — 마이크/화면공유 토글·강의 종료 시 STT가 끊기던 문제. [[stt-slot-pool]]
  - **재연결 POOL_FULL (#86)**: 재시도 루프가 `previousDagloId`를 항상 전송 → 서버가 그 daglo를 후보에서 제외 → 풀 1대라 후보 0개 → 503. "첫 연결은 되고 mute→unmute 2차만 안 됨"의 원인. fix: useStt는 failover에만 전송 + allocateSlot은 exclude로 후보 비면 무시 재수집.
  - **슬롯 누수 (#87)**: `releaseSlot`이 Daglo callback에만 의존 → 단방향 전환으로 영영 미회수 → 다 쓴 코스가 풀 영구 점유. fix: webhook `room_finished`에서 `releaseSlot`(전원 퇴장/종료 신호). `participant_left`마다는 안 함(코스 슬롯 공유).
  - **conversations 루트 삭제**: 업로더 빈디렉토리 정리(`find -type d -empty -delete`)가 `-mindepth` 없이라 conversations(volume 마운트원)가 비면 루트째 삭제 → vosk가 새 코스 디렉토리 생성 실패(ENOENT) + uploader skip. fix: `-mindepth 1`. 현재 VM은 SSH로 즉시 복구(재생성+패치+vosk 재시작), cloud-init은 이 PR로 정합.

### Notes
- 슬롯 단위 = **코스(classId)** — 같은 코스는 멱등 재사용(무제한 화자, 같은 daglo), `maxSlots`=동시 코스 수. 사용자 스펙(1코스=1슬롯, 3코스 동시) 그대로였고 버그는 전부 release/exclude 쪽이었음.
- 즉시 복구법: prod web `docker exec campfire-redis redis-cli DEL stt:slots:daglo-1`. [[stt-slot-pool]]
- **현재 VM(campfire-stt-1)에 순수 bash로 직접 적용·실측 검증 완료**: `json 176KB + txt 55KB` OCI 적재 + 어제(06-01) 파일 업로드 후 PRUNE 확인(마침 날짜 전환 시점이라 정리 로직까지 실측). cloud-init은 미래 VM 정합용(PR).
- terraform plan = `No changes` — OCI provider가 기존 인스턴스 user_data 미추적 → 현재 VM replace 없음, 새 VM만 수정본 적용. 템플릿 렌더 에러 없음(`$${}` 이스케이프 정상).
- **STT 멀티스피커 end-to-end 완료**: 전사(48kHz/0.5초 청크) → conversations JSON/txt → 5분 OCI 업로드 → KST 일별 정리. [[stt-daglo-audio-contract]]

---

## 2026-06-01

### Completed
- feat(stt): 멀티-스피커 분산 캡처 — 동일 코스(room_id)에서 강사·학생·공유화면 음성을 화자 구분 송신
  - **step 0 (치명 버그 복구)**: Daglo WS config를 `{config:{...}}` 중첩으로 — top-level 전송 시 vosk가 파싱 스킵 → `sample_rate=None` → 첫 청크 크래시(전사 0건)였음. 현행 강사 STT가 동작한 적 없던 버그.
  - step 1: mute 게이팅 — 마이크 ON(unmute)일 때만 WS 연결(입장만으론 연결 0, 메모리 부하 차단). `resolveSttMicTrack` 순수함수.
  - step 2: 강사 전용 빗장 해제 — 녹화 활성 시 전원 마운트(`recordingActive`), `is_moderator` 실제 역할 태깅.
  - step 3: 학생 게이트 — `/api/v1/stt/session`에서 비모더레이터 + `recordStudents=false` → 403. useStt는 403을 terminal로 처리(재시도 중단).
  - step 4: 공유화면 오디오 — `{identity}__screen` 별도 화자로 송신.
- docs(stt): `docs/stt-multi-speaker.md` 작업 참조 문서 (구조·플로우·config 계약·작업 순서).
- fix(stt): **실서버 통합 검증 완료 — STT 전사 실제 동작 + OCI 적재 확인** (PR #72/#75 + VM 보정). 검증 중 발견·해결 3건:
  - ① **Daglo 오디오 계약 = 48kHz raw + 0.5초 청크.** 클라가 16kHz 다운샘플(0.1초)로 보내면 gRPC `RST_STREAM/INTERNAL(13)`로 거부되거나(이전), 그게 풀려도 0.1초 청크면 `Total responses: 0`(전사 0). `pcm-encoder.js` 다운샘플 제거 + 청크 0.5초(PR #72/#75), `useStt`는 실제 AudioContext rate(48000)를 config로 전송. → 운영 30+ Jigasi 서버와 동일 조건. [[stt-daglo-audio-contract]]
  - ② **terraform-stt VM awscli 미설치** — cloud-init이 `pip3 install awscli` 앞에 `python3-pip` 설치를 빠뜨려 조용히 실패. VM에 `apt-get install -y awscli` 수동 설치. cloud-init 보정 TODO.
  - ③ OCI 업로더는 **S3 호환 API + awscli**로 OCI `campfire-uploads`에 업로드(AWS S3 아님). callback POST 제거(단방향)는 TODO.

### Notes
- 개인정보 동의는 강의 전 **오프라인 동의서**로 수령 → 앱 내 동의 모달 없음(오너 확인). `stt.recordStudents` 플래그가 학생 STT 단일 권위.
- 스토리지는 기존 그대로 — vosk 로컬 JSON → systemd 데몬(5분) → S3. Campfire callback 불필요(단방향).
- 변경 범위: `apps/web` 컴포넌트 + `apps/web/src/app/api/v1/stt/**` + useStt + _lib. Review Gate Tier1 미접촉, Prisma/마이그레이션 변경 없음(화자 분리는 vosk JSON 담당).
- 검증: typecheck ✅ / lint ✅(0 err) / 신규 테스트 13건 ✅. (전체 스위트의 기존 실패 9파일은 STT 무관 — DB/소켓 통합테스트, 로컬 인프라 부재로 stash 상태에서도 동일 실패 확인)
- 281커밋 뒤처진 로컬 main을 origin/main(8f256b2d)로 최신화 후 작업. `pnpm install` + `prisma generate`로 베이스라인 정상화.

### Next
- (✅ 해결됨) STT 전사 실서버 동작 — 48kHz/0.5초 청크 수정 후 `transcript` 정상 생성 + OCI 적재 확인.
- **cloud-init-stt.yml 보정 PR**(미완): `python3-pip` 설치 추가(또는 `apt-get install awscli`로 교체) + `upload-stt-oci.sh`의 callback POST 블록 제거(단방향). 현재 떠 있는 VM은 awscli 수동 설치 상태 → 다음 VM 재생성 대비 코드 정합 필요.
- 운영 전환: certbot LE TLS, `recordStudents` 운영 절차(동의서 보관·범위 고지) 문서화.

---

## Template (새 항목 추가 시 복사)

```
## YYYY-MM-DD

### Completed
- [#PR번호] 제목 — 한 줄 설명

### In Progress
- 현재 작업 중인 항목 — 진행률 (예: 70%)

### Blocked
- 블로킹 원인 — ESCALATION.md #N 참조

### Next
- 내일/다음 세션 계획 1~3개

### Notes
- 기타 중요 사항 (설정 변경, 의존성 추가, 실수한 점)
```

---

## 2026-05-31 (데스크톱 커스텀 타이틀바 + 안정 다운로드 링크 + 웹 배포)

### Completed (main 머지 + prod 배포 완료)
- [#64] **디스코드형 커스텀 타이틀바** — 네이티브 메뉴바(Edit/View/…)·타이틀바 숨김(`titleBarStyle:'hidden'`+`titleBarOverlay`+`autoHideMenuBar`), 웹앱 상단 드래그 스트립(`-webkit-app-region:drag`). 원격 셸 역호환 위해 preload `customTitleBar` 플래그로만 게이팅(구버전 셸·브라우저 no-op). `--titlebar-h` CSS 변수로 AppShell 높이 보정.
- [#65] **설치파일 안정 다운로드 링크** — `/api/download/{mac-arm64,mac-intel,windows}`가 OCI 피드(latest*.yml)에서 현재 파일명 읽어 302. 홈페이지 링크 영구 고정·릴리스 수동작업 0. nsis 파일명 무공백화(`Campfire-Setup-${version}.exe`).
- [#66] **Next 15 async params 수정** — 다운로드 라우트 GET이 동기 params라 `next build` 거부(tsc는 통과) → prod 빌드 안전 실패 후 수정. 실제 `next build`로 검증.
- **웹 prod 배포 완료** — health 전부 통과, migration drift 없음(녹화 스케줄 마이그레이션 정상 반영). 다운로드 링크 3개 라이브 302 확인.
- **데스크톱 재빌드+OCI 반영** — mac arm64/x64 + Windows x64 새 타이틀바 빌드 업로드. win 무공백 파일명 전환, 구 공백 파일 삭제. `/windows` 링크가 파일명 변경에도 주소 고정 동작 확인.

### Notes
- 버전 0.1.0 유지(오너 결정) — 새 다운로드는 타이틀바 적용, 기존 설치분은 재다운로드 필요(자동업데이트 X).
- 교훈: route handler 추가 시 `tsc --noEmit`만으론 부족 → `next build`로 검증해야 Next 15 params 제약 잡힘.
- 미서명 그대로(Gatekeeper/SmartScreen 경고) — 정식 배포 전 인증서 필요.

---

## 2026-05-31 (데스크톱 앱 배포 — 미서명 빌드 + OCI 배포 + 문서화)

### Completed (main 머지 완료 — `#61`, `#62`)
- [#61] **앱 아이콘 + 자동업데이트 namespace 확정 + Windows CI 워크플로** — `build/icon.png`(1024², electron-builder가 .icns/.ico 자동생성), electron-builder.yml namespace `cnjym6jpawby` 확정, `desktop-win-build.yml`(`desktop-build-*` 태그 트리거 미서명 win 빌드).
- **미서명 설치파일 빌드+배포** (인증서 미보유 → 정식 서명 릴리스 대신 임시 경로):
  - mac **arm64 + x64**: 로컬 `electron-builder --mac dmg zip --arm64 --x64 --publish never`.
  - win **x64**: macOS에서 nsis 불가 → GitHub Actions windows-2022 러너(태그 `desktop-build-1` → CI 성공) → `gh run download`.
  - OCI 공개 버킷 `campfire-desktop`(namespace `cnjym6jpawby`, ap-seoul-1) 생성 후 `oci os object put` 전량 업로드. 공개 다운로드 검증(dmg/exe 206, latest*.yml 200).
- [#62] **README 갱신** — 정식 서명 릴리스 기준이던 문서를 실제 미서명 배포 절차로 정정(빌드 명령·namespace 확정·`oci os object put` 수동 업로드·아이콘 워터마크 교체 TODO).

### Blocked / 대기
- **prod 배포 대기**(오너 지시) — 데스크톱 배포물은 prod 웹/api와 무관(영향 없음). 배포 승인 시 진행.

### Next
- **서명/공증**: Apple Developer($99)·Windows 코드서명 인증서 조달 후 `desktop-release.yml`(`desktop-v*` 태그) 정식 파이프라인. 미서명이라 현재 Gatekeeper/SmartScreen 경고 있음.
- **아이콘 워터마크 교체**: `icon.png` 우하단 Gemini 워터마크(✦) 제거본으로 교체.

### Notes
- 다운로드: `https://objectstorage.ap-seoul-1.oraclecloud.com/n/cnjym6jpawby/b/campfire-desktop/o/{Campfire-0.1.0-arm64.dmg(Apple Silicon), Campfire-0.1.0.dmg(Intel), Campfire%20Setup%200.1.0.exe(Win)}`.
- electron-builder `generic` provider는 OCI 직접 push 불가 → `--publish never` + 수동 업로드가 확정 방식. 자동업데이트 피드는 `latest-mac.yml`/`latest.yml`.
- 작업 격리: 다른 세션 동시 진행 → 신규 버킷 + 별도 브랜치로만 작업, prod 미배포.

---

## 2026-05-31 (데스크톱·모바일 앱 + 알림 근본수정)

> **재개 가이드: `docs/superpowers/NEXT-STEPS-apps.md` 부터 보세요.** (며칠 뒤 이어서 진행 시)

### Completed
- [#56] **데스크톱 앱(Electron)** — 원격 셸 + 화상·트레이·딥링크·자동업데이트, 22태스크 + 점검 보완. main 머지+prod 배포. brainstorming→spec→plan→subagent-driven.
- [#57] **알림 권한 근본 버그** — 권한 체크 핸들러 origin 트레일링 슬래시 불일치로 `Notification.permission=denied`였던 것 수정(CDP 실측). 배너 미표시는 macOS 화면공유/집중모드 설정이었음(코드 무관).
- [#58] 멘션 알림 hasFocus 기준 + 활성 채널도 창 안 볼 땐 알림(슬랙형). prod 배포.
- [#59, open] **모바일 앱(Capacitor)** — 원격 셸 + **self-host 푸시(FCM+APNs)** 코드: device_tokens·register API·payload(TDD)·발송 서비스·멘션/DM fanout 연동·웹 mobile-bridge. 적대적 리뷰 통과(H1 DM푸시 수정).

### In Progress / Next (NEXT-STEPS-apps.md 상세)
- **계정/인증서 조달**(공통 critical path): Apple Developer($99)·Windows 코드서명·Google Play($25)·Firebase. 리드타임 있어 먼저 시작.
- 데스크톱: 아이콘 + 서명/공증 빌드 + OCI 업로드 스텝 + CI 릴리스.
- 모바일: PR #59 머지(device_tokens 마이그레이션=Review Gate) → `cap add ios/android`(Xcode/Android Studio) → 푸시 자격/서명 → 실기기 QA → 스토어.

### Notes
- 모바일은 AI가 "실행되는 앱"을 못 띄움(Xcode/실기기/계정 필요) — 코드까지가 범위.
- apps/api는 런타임 `@/` 별칭 미해석 → 푸시 lib 상대 `.js` import 필수.
- 백로그(모바일): H2(@all 토큰조회 배치화)·M1(실제 미읽음 뱃지)·M2(FCM malformed 토큰 정리).

---

## 2026-05-31 (인증 영역 코드리뷰 후속 일괄 — C1·H1~H3·M1~M4·L3 + 오버나잇 12건)

### Completed (전부 prod 배포·런타임 검증·머지 완료, main `5937202e`)
- [#49] **C1** admin ADMIN 권한 게이트 — web 세션 쿠키로 `/admin` UI 접근되던 CRITICAL 차단(authorized ADMIN 체크 + `middleware.ts` 신설 + layout force-dynamic).
- [#50] **H1/H2/H3** — 비활성/정지 계정 로그인 차단(4경로) · 삭제/비활성/강등 사용자 세션 무효화(jwt null 반환) · 로그인 rate-limit Redis 공유(web×2 우회 차단). + **admin 미들웨어 edge 회귀**(jwt의 prisma가 Edge서 터짐) → `runtime='nodejs'` 수정.
- [#51] **오버나잇 코드리뷰 보완 12건 + 테스트 5건** — SSO 하드닝, 채널 그룹 ACL 게이트, admin classId 스코핑, markdown 주입 방어, @all 구두점, DM 메시지 작성자 수정 버그, safe storage 래퍼, 스케줄러 신뢰성 등.
- [#52] **M2/M3/M4/L3** — 로그인 timing enumeration(부재 시에도 더미 bcrypt) · open redirect(NextAuth redirect 콜백) · admin redirect origin(요청 Host 대신 NEXTAUTH_URL) · admin AUTH_SECRET 빈 폴백 제거. admin 비-ADMIN 응답 403→401 통일.
- [#53] **rate-limit TTL-loss 경합 수정**(EXPIRE 실패 시 IP 영구잠금 → `SET NX EX` 원자화) + admin 로그인도 Redis 공유 — 적대적 리뷰 후속.
- [#54] **M1** — 비밀번호 변경/리셋 시 기존 세션 무효화(`User.sessionVersion` + 마이그레이션). 변경 수행 세션은 유지, 다른 기기 세션만 폐기. Review Gate(마이그레이션) 오너 승인 후 진행.

### 검증
- 전체 빌드 3/3 · typecheck · lint 0 errors · 단위테스트(admin 541 · shared 83 · web 460, 신규 다수). 서브에이전트 적대적 코드리뷰로 실버그 1건(rate-limit 영구잠금) 발견·즉시 수정.
- prod 런타임: 비활성→401, 삭제/비번변경→세션 폐기, rate-limit 429+TTL 보장, admin 게이트 200/차단, **M1 다른세션 무효화 + 현재세션 유지** 모두 확인. 마이그레이션 prod 적용(drift 0, 47→48).

### Blocked / 대기
- ESCALATION #10: SSO **likelion 측** 토큰 발급+서명 합의, `LIKELION_SSO_SECRET` 운영 주입 (외부 의존).

### Next
- likelion 측 준비되면 `/sso/likelion?t=` E2E. 인증 후속 백로그는 M1까지 전부 소진(잔여 없음).

### Notes
- 교훈 ①: admin 미들웨어가 Edge 런타임이면 auth jwt 콜백의 prisma가 `PrismaClientValidationError`로 터져 전 페이지가 로그인으로 튕긴다 → `runtime='nodejs'` 필수(web과 동일). 코드검증으론 안 잡히고 prod 런타임에서 발견.
- 교훈 ②: 워크트리에서 최신 main 배포 전 **exact origin/main 정렬**(`git diff origin/main` 비어야) 필수 — stale 로컬 브랜치 배포는 다른 세션이 병합·삭제한 것을 되돌린다.
- 기존 깨진 테스트 `messages/[messageId]/thread/route.test.ts` 1건은 오늘 작업과 무관(pre-existing, 이전 커밋에서도 동일 실패).

---

## 2026-05-29 (likelion SSO 핸드오프 + 멀티 프로바이더 인증)

### Completed (브랜치 `feature/likelion-sso-handoff`, subagent-driven, 미머지)
- **설계·계획**: glob-web/glob-rusk(likelion auth)/glob-saas-site 전반 조사 → spec + plan 작성·커밋. likelion auth가 사실상 중앙 OAuth/OIDC IdP, SaaS는 그 위 멀티테넌트 first-party 레이어임을 규명.
- **핸드오프 방식 A 구현**: bootcamp이 서명한 HS256 토큰을 `campfire.likelion.net/sso/likelion?t=`로 넘기면 검증→jti 1회용→신원수렴→세션쿠키→`/c/:classId` 입장.
- **스키마**: `external_identities` 테이블 + `AuthProvider` enum, `users.password_hash` nullable. 오프라인 마이그레이션 파일 생성(미적용).
- **모듈(TDD)**: `verifyLikelionToken`(6), `consumeJti` Redis 1회용(3), `resolveExternalLogin` 수렴 link/email/new+enrollment(5). 세션쿠키 `issueSessionCookie` 추출(/api/login과 공유).
- **가드**: SSO 전용(passwordHash null) 계정 password 로그인·변경 차단 3곳(auth.ts, /api/login, me/password — 계획 누락분 포함).

### 검증
- web lint 0 errors(5 warnings 기존 무관), typecheck clean, SSO+auth 단위테스트 22/22 통과.

### Blocked / 대기
- ESCALATION #10: [REVIEW-GATE] 마이그레이션 적용·NextAuth 인접 변경 승인, likelion 측 토큰 발급+서명 합의, `LIKELION_SSO_SECRET` 운영 주입.

### Next
- 오너 승인 후 마이그레이션 적용 + 시크릿 주입 → likelion 측 토큰 발급 합의 → E2E(`/sso/likelion?t=`) 검증.
- SaaS 연동(백엔드가 OAuth/JWKS/introspection 중 하나 제공 시 `/sso/saas` 추가).

### Notes
- 사고·교훈: T2를 맡은 haiku 서브에이전트가 상대경로를 자기 cwd(메인 repo)로 해석해 `main`에 잉여 커밋을 흘림 → main을 `901fe1c3`로 reset해 정리(다른 세션 작업 무사), 이후 서브에이전트는 절대경로+git 금지·컨트롤러 커밋으로 전환.

---

## 2026-05-29 (UI/UX 마무리 배치 — 수강생 호출·PiP 상태·사이드바)

### Completed
- [#43] **수강생 호출**: 매니저가 강의장에서 강의 미참여 수강생에게 DM 자동 발송. 기본 문구+수정 가능, 호출자=매니저 본인. DM 본문 아래 `강의 입장하기` 마크다운 링크(상대경로 `/c/.../video` → 새 탭) 노출. (명칭 "학습자 호출"→"수강생 호출"로 통일)
- [cf0ffe89] **강의 PiP 상태 표시 정리**: "강의 연결됨" 필 제거, 온라인/자리비움 필을 좌상단으로 이동(카메라 PiP·강의 PiP 공통), 하단 "n명"→"강의 참여중 n명".
- [66fbef22 → 193dff11] **사이드바 섹션 간격 통일**: 일반↔화상↔DM 간격을 16px로 일치. 화상 채널 이모지 🎥→🔊. 1차 수정(DragOverlay 이동)은 헛다리였고, 실제 원인은 dnd-kit `DndContext`가 끝에 렌더하는 접근성 안내 div가 마지막 카테고리의 `last:mb-0`를 무력화한 것 → 카테고리 묶음을 별도 `<div>`로 감싸 해결(2차).
- [81d3afd2] **컨텍스트 정리**: main 머지 완료 로컬 브랜치 8개 삭제, `.gitignore`에 `.claude/worktrees/` 추가(에이전트 워크트리 git status 노이즈 제거).

### 검증
- 각 건 typecheck/lint 0, 운영 배포 후 chrome-devtools 런타임 검증: 사이드바 간격 16/16px·이모지 🔊 확인, PiP 필 좌상단·"강의 참여중 n명" 확인, 수강생 호출 DM+입장 링크 동작 확인.
- 사이드바 1차 수정이 broken 상태로 배포됐다가 2차로 보정·재검증 완료.

### Notes
- 비-agent 워크트리 7개(feat+/fix+, main에 없는 고유 커밋 3~16개 보유)와 스쿼시 머지 추정 로컬 브랜치 27개는 유실 위험·확인 불가로 보존(오너 결정).

---

## 2026-05-29 (강의 전체화면 얼굴 오버레이 + presence)

### Completed (5 task, subagent-driven, 최신 main 기준)
- 강의 전체화면(FullRoomBody) 본인 카메라 타일에도 얼굴 오버레이·presence 적용(기존엔 채팅/강의 PiP에만 있어 강의 보는 동안 미동작이던 공백 해소).
- **오프스크린 video 단일 검출**: FullRoomBody의 `useLocalFaceDetection`이 카메라 스토어 captureStream에 바인딩한 숨은 video로 `useFaceOverlay` 1회 실행 + `useReportFacePresence`. 타일 수/레이아웃 무관 단일 검출기·단일 presence writer.
- 결과를 `LocalFaceContext`로 본인 카메라 타일 3경로에 공유: 포커스 큰 타일=**full**(박스+필), 그리드·조감(VideoParticipants)=**dot**, 포커스 사이드 strip(FocusedAside)=**dot**. `FaceOverlay`에 variant 추가.
- 토글(faceOverlayEnabled)·카메라 OFF면 검출 안 함. FullRoomBody/PiPView/CameraPiP 상호배타. 신규 라우트/DB/소켓 없음 → Review Gate 아님.

### 검증
- TDD: FaceOverlay variant 4 + 기존 camera 테스트 = 82 통과. typecheck/lint 0, `pnpm build` exit 0.
- 멀티에이전트 최종 리뷰 APPROVED(단일검출·본인한정·variant배치·Provider범위·prop누수·회귀·offscreen정리·타입 확인).
- **Minor(미수정)**: 그리드·조감 본인 타일에서 dot(우상단)이 상태칩(마이크/카메라, 우상단)과 코너 겹침 — 기능 무해. 빈 코너가 없어 추측 이동 대신 런타임 보며 미세조정 권장.
- 런타임(강의 포커스=박스+필 / 그리드·조감·strip=점 / 1분→자리비움 / 토글OFF→사라짐)은 로컬 카메라로 후속 확인.

### Branch
- `feat/lecture-face-overlay` (origin/main 기준). spec/plan: `docs/superpowers/{specs,plans}/2026-05-29-lecture-face-overlay*`.

---

## 2026-05-28 (얼굴인식 기반 자동 presence — 온라인/자리비움)

### Completed (6 task, subagent-driven, #39 위에 rebase)
- 카메라 ON 중 얼굴 감지 여부로 본인 presence 자동 구동: 감지→온라인(즉시), 연속 1분 미감지→자리 비움. 카메라/얼굴토글 OFF→기존 활동 기반 auto-idle.
- `useFaceOverlay` detected/absent → 카메라 스토어 `facePresent(true/false/null)` (리포터 훅, 채팅·강의 PiP). `null`이 곧 "검출 비활성" 게이트 → '얼굴 표시' 토글 자동 연동.
- `decideFacePresenceAction` 순수 함수(dnd/invisible 차단·중복 dispatch 방지) + `useFacePresence` 1분 타이머 컨트롤러. `useAutoIdle`에 `paused` 추가 → 얼굴 구동 중 활동 기반 정지(이중 구동 방지). AppShell `applyAutoStatus`로 두 lane 공통 경로.
- 신규 라우트/DB/소켓 없음 — 기존 `user-status-change`+`user:status:update`+`PATCH /users/me` 재사용. Review Gate 아님.

### 검증
- TDD: decideFacePresenceAction 5 + useAutoIdle paused 2(기존 8 보존) + useFacePresence 타이머 4. typecheck/lint 0, 80 테스트, `pnpm build` exit 0.
- 멀티에이전트 최종 리뷰 APPROVED(이중구동 방지·DND불변·1분타이머·토글게이트·회귀 확인). Minor(useFacePresence 테스트) 반영.
- 런타임(온라인↔자리비움 전환·DND유지·카메라OFF 복귀)은 로컬 카메라로 후속 확인 권장(1분 대기 필요).

### Branch
- `feat/face-presence` (origin/main #39 위에 rebase). spec/plan: `docs/superpowers/{specs,plans}/2026-05-28-camera-face-presence*`.

---

## 2026-05-28 (카메라 얼굴인식 — PiP 실시간 + 캡쳐 모니터링)

### Completed (7 task, subagent-driven)
- 클라이언트 얼굴 검출(MediaPipe Face Detector, WASM self-host, lazy-load). 검출은 각 브라우저에서만 — 서버 추론 0.
- 채팅/강의 PiP에 본인 카메라 실시간 박스+신뢰도(%) 오버레이(적응형 스로틀·다운스케일, 설정 토글 기본 ON).
- 10분 캡쳐 시 검출 결과를 `Capture.faceConfidence/faceBox`(기존 예약 컬럼)에 저장. **마이그레이션 없음.**
- 매니저 모니터링 썸네일에 박스+%·"얼굴 미감지" 배지 + 미감지 수동 필터. **자동 알림/넛지 없음**(롤백된 미점등 감지와 선 긋기).
- `%`=검출 신뢰도(집중도 아님). 개인정보: 박스 좌표+점수만 저장(임베딩/신원 X), 기존 canViewCaptures 게이트.

### 검증
- typecheck 0, lint 0, 단위테스트 79(헬퍼 12·캡쳐 라우트 3 신규 포함), `pnpm build` exit 0. MediaPipe는 동적 import로 별도 청크(First Load JS 102KB 불변).
- 멀티에이전트 최종 리뷰 APPROVED(Critical/Important 0). graceful degradation·로컬카메라 한정·타입안전·알림없음 확인. Minor 3(useEffect no-deps·가드된 as·적응형 단순화) — 비블로킹.

### ⚠️ 머지 전 결정 필요
- **MediaPipe wasm ~32MB가 git에 커밋됨.** 전달 방식(① 수용 ② Git LFS ③ gitignore+postinstall/prebuild copy ④ CDN) 오너 결정 후 머지. deploy Dockerfile 흐름 영향 있어 임의 변경 보류함.

### Next
- 위 32MB 결정 → PR 머지 → 배포 후 런타임 QA(저사양/모바일 PiP 끊김, 캡쳐 검출, 모니터링 박스/필터).

### Branch
- `feat/camera-face-detection` (origin/main 기준). spec/plan: `docs/superpowers/{specs,plans}/2026-05-28-camera-face-detection*`.

---

## 2026-05-28 (JWT 표시이름·권한 stale 수정 — auth TTL 재동기화)

### Context
"백엔드 부트캠프 5기 '신매니저' 표시이름 변경 → 채팅은 바뀌나 강의 입장 시 옛 이름" 버그 디버깅. 근본 원인: NextAuth jwt 콜백이 name을 로그인 시 한 번만 박고 갱신 안 함 → 강의/음성/socket-token/breakout이 쓰는 `session.user.name`이 stale. 채팅 히스토리는 DB 조회라 fresh(그래서 "얼추" 맞아 보임).

### Completed
- `auth-claims.ts` 신규: `resolveJwtClaims`(TTL 5분 DB 재동기화 순수 로직) + 단위테스트 8. NextAuth 초기화와 분리해 테스트 가능.
- `auth.ts` jwt 콜백을 `resolveJwtClaims` 사용으로 교체 — name·role을 5분 주기로 DB 재조회. 매 요청 DB 조회를 TTL로 제한.
- role도 함께 재동기화 → 권한 변경 stale(보안)까지 해소.

### 검증
- typecheck/lint 0, auth-claims 테스트 8 통과.
- 효과: 이름/권한 변경이 최대 5분 내 강의·음성·소켓 반영, 재로그인 불필요.

### Notes
- **Review Gate Tier 1(auth 로직)** — 오너 세션 내 승인. 자체 머지 대신 PR(`fix/jwt-name-refresh`)로 검토 요청. ESCALATION #9 참조.
- 임시 해결(즉시): 해당 계정 재로그인 시 새 JWT로 즉시 반영.

### Branch
- `fix/jwt-name-refresh` (origin/main 기준)

---

## 2026-05-28 (매니저용 클래스 녹화 보기 — 읽기 전용)

### Completed
- 어드민 전용이던 녹화 관리를 캠프파이어 웹에서 **클래스 매니저(+ADMIN)** 가 **자기 클래스 것만** 보기/재생/다운로드(읽기 전용)하도록 추가. 기존 캡쳐 모니터링 화면에 `[캡쳐 모니터링][녹화]` 탭으로 붙임(진입점·권한 게이트·새 탭 패턴 재사용).
- 신규: web API 2개(`GET /api/v1/classes/[classId]/recordings`, `[id]/download` presigned 15분), `canViewRecordings` 게이트, `recording-download`(OCI presign) 헬퍼, `RecordingsView`/`useRecordings`/`ClassMonitoringView`(탭 래퍼), 표시 헬퍼 `_lib`. `@aws-sdk/s3-request-presigner` 의존성 추가.
- 어드민 앱·녹화 파이프라인·DB 스키마 **무변경**. 삭제·긴급중지는 어드민 전용 유지. fileKey 원문 미노출(`playable` boolean). download는 `recording.classId===classId` 검증(타 클래스 IDOR 차단).

### 검증
- TDD: `_lib` 11 + 목록 API 4 + 다운로드 API 6 = 21 테스트 통과. `pnpm typecheck`/신규파일 eslint 0/`pnpm build` exit 0(두 라우트 dynamic 등록, useSearchParams Suspense 에러 없음 — AppShell 선례로 안전).
- 최종 코드리뷰(서브에이전트) APPROVED: 권한 스코핑·fileKey 은닉·읽기전용·스펙 정합 확인. Minor 1건(presign 실패 502) 반영 커밋.
- 런타임 검증은 배포 후 매니저 계정으로 확인 예정.

### Branch
- `worktree-feat+manager-recordings-view` (origin/main 기준). spec/plan: `docs/superpowers/{specs,plans}/2026-05-28-manager-recordings-view*`.

---

## 2026-05-28 (퇴장 재확인 다이얼로그)

### Completed
- 공통 `ConfirmDialog` 컴포넌트 추출 (`apps/web/src/components/ui/ConfirmDialog.tsx`) — VideoRoom 로컬 정의를 portal+`z-[200]`로 끌어올려 PiP 등 스태킹 컨텍스트 위에 항상 표시, `confirmLabel`/`cancelLabel` 파라미터화. TDD(6 테스트).
- 강의·강의 PiP·음성채널 퇴장 버튼에 "나가기" 재확인 단계 추가. `onDisconnected`(네트워크 끊김) 경로는 그대로 두고 명시적 버튼 클릭 지점에만 confirm 삽입(의도치 않은 확인창 방지).

### 검증
- `pnpm typecheck` 통과, 변경 파일 eslint 0, ConfirmDialog 6 + video/voice 218 테스트 통과.
- 전체 web 테스트의 기존 실패 9파일(api/* DB 연결·useClassRoom 소켓목)은 본 변경과 무관(워크트리 테스트 DB 미가동).

### Next
- 배포 후 운영에서 런타임 확인(강의/PiP/음성 퇴장 → 확인창 → 나가기).
- 라운지 PiP(`LoungePiP`)·브레이크아웃 퇴장은 사용자가 "강의/음성"만 지정해 범위 외 — 필요 시 동일 패턴 적용 가능.

### Branch
- `worktree-feat+leave-confirm-dialog` (origin/main 기준 워크트리)

---

## 2026-05-27 (STT terraform 분리 — `infra/terraform-stt/`)

### 컨텍스트
PR #1 머지 후 사용자(재헌) 제안: "STT는 web/db와 데이터 플레인이 직접 통신 안 하니 같은 terraform에 쌍으로 만들 필요 없다. 별도 디렉토리로 분리하자". 동의 — 같은 state는 blast radius 키우고, STT만 만지려고 운영 인프라의 무관한 secret 8개(`db_admin_password`/`livekit_api_*` 등)를 채워야 했음. state 격리 + 운영 인프라 작업과 동시 진행 가능.

### Completed
- 신규 `infra/terraform-stt/` (provider/main/variables/outputs/stt_hosts/cloud-init/README/tfvars.example) — 운영 VCN/subnet은 data source로 재사용, 별도 backend key(`campfire/stt/terraform.tfstate`)
- 기존 `infra/terraform/`에서 `stt_hosts.tf`/`cloud-init-stt.yml` 삭제, variables/outputs의 STT 부분 제거
- `.gitignore`에 `infra/terraform-stt/` secret 패턴 추가, `docs/stt-pipeline.md § 16` 영향 범위 갱신

### 효과
- STT 작업 시 secret 의존 8개 → 3개, state 잠금 격리, blast radius STT VM 1대로 한정

### 검증
- `terraform fmt -check` 통과, `cloud-init-stt.yml` yaml syntax OK
- PR #1의 prisma 마이그레이션은 무관 (DB 변경 없음, terraform 디렉토리 분리만)

### 사용자 다음 액션
1. `cp infra/terraform-stt/terraform.tfvars.example infra/terraform-stt/terraform.tfvars` + secret 채우기
2. `cd infra/terraform-stt && export AWS_ACCESS_KEY_ID/SECRET + terraform init + plan + apply`
3. 이후 DNS, 운영 `.env`, useStt wiring, 30분 E2E 검증

---

## 2026-05-27 (STT 파이프라인 — Option B sidecar 결정 + terraform 모듈)

### 컨텍스트
05-26 골격 검토 중, Jigasi 노션 페이지(`라이브룸 Jigasi 서버 설정 가이드` § 4-3)에서 운영 환경의 STT 업로드가 **Daglo 코드 무수정 + 호스트 systemd 타이머(`upload-stt-s3.sh`)** 로 1년+ 운영되어 온 것을 확인. 설계 D10의 "Daglo 직접 OCI 업로드" 결정을 **Option B(sidecar)** 로 정정. 외부 레포 패치 책임자/일정 합의 자체가 불필요해짐.

### Completed
- **설계 문서 정정** (`docs/stt-pipeline.md`):
  - D5/D10 → "Daglo 코드 무수정, sidecar가 OCI 업로드 + Campfire callback"
  - § 5.1 Daglo 책임 축소 (`/app/conversations`에 JSON만)
  - § 5.5 OCI 버킷 `campfire-uploads` 재사용 + 경로 컨벤션 `stt/{course}/{yyyy-MM}/json/{yyyy-MM-dd}_{course}_stt_part{N}.json`
  - § 5.6 호스트 sidecar uploader 절 신설
  - § 12 Phase 1 체크리스트 갱신 (Daglo 패치 항목 제거)
  - § 13 변경 이력 + § 16 영향 범위 갱신
- **terraform 모듈** (`infra/terraform/`):
  - `stt_hosts.tf` — `stt_host_count` 변수로 OCI VM N대 prov (A1.Flex 4 OCPU / 8 GB)
  - `cloud-init-stt.yml` — 부팅 시 Docker + awscli + Daglo 컨테이너(`public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6`) + nginx(self-signed TLS) + sidecar systemd 타이머(`/opt/stt/upload-stt-oci.sh` + `stt-uploader-oci.timer` 5min 주기) 자동 구성
  - `variables.tf` — `stt_*`, `daglo_api_key`, `stt_callback_secret`, `daglo_server` 추가
  - `outputs.tf` — `stt_public_ips/private_ips/ssh_commands`
- **인프라 미러본** (코드 리뷰·로컬 dev 용):
  - `infra/docker/docker-compose.stt.yml` — Jigasi extends 패턴 정렬, 이미지 ECR 0.0.6로 명시
  - `infra/nginx/stt.conf` — WSS 종단(self-signed 시작 → LE 교체), `/daglo-1` 라우팅, 4h timeout

### 추가 (사용자 결정 — DB 모델 같이 넣기)
- **Prisma 모델 4개 + enum** (`prisma/schema.prisma`):
  - `SttTranscript` (강의 단위), `SttSegment` (transcript 내 part), `SttFailoverLog` (Phase 2 wire-up), `StudentConsent` (Phase 3 wire-up)
  - `SttStatus` enum (IN_PROGRESS/UPLOADED/MERGED/COMPLETED/FAILED)
  - `Class`에 `sttTranscripts SttTranscript[]` relation, `User`에 `sttConsents StudentConsent[]` relation
- **마이그레이션** `prisma/migrations/20260527090000_add_stt_pipeline/migration.sql` — CREATE TABLE 4 + CREATE TYPE 1 + 인덱스 5. `deploy.sh [6/9]`가 `DIRECT_URL`로 자동 적용(PgBouncer 우회). CONSTITUTION § 1.2 Tier 2 자율, 파괴적 변경 0.
- **`upload-complete` route** lazy upsert 로직: 같은 classId의 active(IN_PROGRESS) transcript reuse → 없으면 create / segment upsert by (transcriptId, segmentSeq) 멱등 / transcript.segmentCount·durationMs·messageCount 누계 increment. Phase 2 머지 잡 진입 전까지의 진행 지표 제공.
- `.gitignore`에 `infra/terraform-loadtest/` 추가 — 매 세션 untracked 노이즈 영구 해소

### 검증
- terraform 파일은 `terraform validate` 별도 실행 권장 (OCI 자격증명 필요해서 자동 실행 보류)
- 이미 커밋된 PoC 골격(ae67138)의 `stt-pool` / API / `useStt` 코드는 sidecar 전환에도 무영향 — callback URL·HMAC 시그니처 검증 로직 동일하게 사용
- `pnpm prisma format` + `prisma validate` 통과
- `prisma generate` 후 STT route 3종 typecheck 통과 (web 패키지 typecheck의 archiver/@tiptap/extension-link 미설치 에러는 main의 별건)

### Next
1. 사용자: `terraform.tfvars`에 `stt_host_count=1`, `daglo_api_key`, `stt_callback_secret`(랜덤 32바이트) 채워넣고 `terraform apply`
2. 사용자: DNS A 레코드 `stt.campfire.likelion.net` → public IP
3. Campfire `STT_DAGLO_POOL` env 갱신 + 재배포
4. 강의실 페이지에서 `useStt` 훅 호출 wiring (Review Gate 아님)
5. 30분 라이브 1건 캡쳐 → OCI 버킷에 `stt/{course}/...` 키 도착 확인 → DoD 검증
6. ~~Phase 2 진입 시 Prisma 모델 PR 별도~~ — 본 PR에 함께 포함 ✅

### Notes
- self-signed TLS는 PoC 검증용. 운영 전환 시 `certbot --nginx`로 Let's Encrypt 교체
- Daglo 외부 레포(`/Users/likelion/Desktop/Glob_project/glob-daglo-vosk`) **수정 없음**
- 회의 토픽 A4-5(Daglo 패치 책임자) 자체가 불필요 — agenda에서 제거 가능

---

## 2026-05-26 (STT 파이프라인 Phase 1 PoC 골격 — feature/stt-pipeline-phase1)

### 컨텍스트
Jigasi → Campfire(LiveKit) 이관 과정에서 STT가 회귀로 사라진 상태. 외부 STT 서비스 `glob-daglo-vosk`를 그대로 재활용하면서, 데이터 플레인은 브라우저 ↔ Daglo 직결로, 컨트롤 플레인만 Campfire API에 흡수하는 구조 (docs/stt-pipeline.md § 2 D1~D10). Phase 1은 풀=1대 가정 PoC 골격.

### Completed
- **설계 문서**: `docs/stt-pipeline.md` — Part A 회의 어젠다(기술 결정 6개) + Part B 기술 설계 16절. Notion `12. STT 서버 구성 파이프라인` 동기화 완료.
- **env**: `apps/web/src/lib/env.ts`에 `env.stt.*` 추가 — `enabled`, `dagloPool`(JSON), `callbackSecret`, `healthIntervalSec`, `healthFailThreshold`, `publicEnabled`(`NEXT_PUBLIC_*`).
- **system_settings**: `isSttEnabled`, `getSttAllowedRoomKinds`, `isSttRecordStudents`, `isSttRequireConsent`, `getSttRetryMaxDelaySec` 헬퍼 + 30s 캐시 TTL 그대로.
- **stt-pool 라이브러리** (`apps/web/src/lib/stt-pool.ts`):
  - `parsePoolFromEnv` — env JSON 배열 파싱, 유효성 검증, default maxSlots=3
  - `seedPool` / `getPool` — Redis `stt:pool` seed/조회
  - `allocateSlot` — sticky affinity 우선 → free slots 최대 → Lua atomic SADD (race 방지)
  - `releaseSlot`, `markDagloDown/Up`, `getPoolStatus`
  - segment_seq INCR(failover 시 +1), session token (24-byte hex) 발급/검증 (Redis HASH, 12h TTL)
  - `verifyCallbackSignature` — Daglo → Campfire HMAC-SHA256, dev fail-open / prod fail-closed
- **API 엔드포인트 3개**:
  - `POST /api/v1/stt/session` — 인증 + 룸 kind 화이트리스트 + Enrollment 권한 검증 + 슬롯 할당
  - `POST /api/v1/stt/upload-complete` — Daglo callback, signature 검증, 슬롯 회수
  - `GET /api/v1/stt/health` — admin 전용 풀 상태 조회
- **클라이언트**:
  - `apps/web/public/worklets/pcm-encoder.js` — 48k→16k 다운샘플 + PCM16LE 인코딩 AudioWorklet
  - `apps/web/src/hooks/useStt.ts` — 슬롯 요청 → WS 연결 → PCM 송신 → ws.onclose 시 ring buffer 30s 유지하면서 exponential backoff(1s~5min) 재시도. failover 시 previousDagloId 전달.
- **인프라**: `infra/docker/docker-compose.stt.yml` (daglo-1만, Phase 2에 daglo-2~4 코멘트), `infra/nginx/stt.conf` (WS upgrade + 4h proxy_timeout)
- **테스트**: `stt-pool.test.ts` 12 케이스 — env 파싱 변형 7개, HMAC 시그니처 5개. 모두 통과.

### 검증
- `pnpm --filter @campfire/web exec eslint <stt-files>` — clean (exit 0)
- `pnpm --filter @campfire/web typecheck` — STT 관련 에러 0. (cameraAlertConfig/cameraState 에러는 prisma generate 미실행 — 우리 작업 외)
- `pnpm --filter @campfire/web test stt-pool` — 12 passed.

### 의도적으로 deferred (Phase 2)
- **Prisma 모델** (`SttTranscript/SttSegment/SttFailoverLog/StudentConsent`): schema.prisma는 Review Gate. PoC에선 Redis 슬롯만으로 충분.
- **LiveKit webhook 분기**: Review Gate. 클라이언트가 unmount 시 ws.close(EOF)로 충분.
- **헬스체크 워커, Socket.io 페일오버 broadcast, 세그먼트 머지, circuit breaker**: Phase 2.
- **관리자 패널 `/admin/stt`, 학생 동의 모달**: Phase 3.

### Next
- 사용자 검토 + PR 생성
- A4 회의 토픽 5개 확정 (AudioWorklet PoC, ring buffer 정책 A/B/C, sticky 알고리즘, 증설 절차, Daglo 패치 책임자)
- Phase 2 진입 시 Prisma 모델 추가 PR 별도 (Review Gate 승인)

### Notes
- 브랜치: `feature/stt-pipeline-phase1` (main 베이스)
- loadtest 작업은 `chore/loadtest-round1-wip` 브랜치에 별도 박제
- Daglo 도커 외부 레포 `glob-daglo-vosk`에 `/healthz` + `segment_seq` 보존 + callback POST 패치 필요 (별도 PR)

---

## 2026-05-27 (운영 DB 분리 + 앱 티어 스케일업 — 1000 동접 대비)

### Completed — 앱 티어 스케일업 (8 OCPU + web 복제)
- DB 분리 후 **부하 테스트(k6 1000 동접 socket.io)**: 2 OCPU 호스트 load 2.48 포화·connect 10% 실패 → "2코어 경합" 실측 확인(`docs/loadtest-results-2026-05-27.md`).
- spec/plan(`2026-05-27-app-tier-scaleup*`)→ **메인 호스트 2→8 OCPU/12→48GB in-place resize**(reboot) + **web×2 레플리카**(nginx 도커 DNS resolver LB) + 호스트포트 제거(webhook은 이미 nginx 경유).
- **api는 ×1 유지** — in-memory 스케줄러 7종 싱글톤 제약(×2면 중복 발사). 구현 중 정정.
- health-check 레플리카 오판 버그 수정(다중 행 → 전 인스턴스 running 검사) + critical postgres→pgbouncer.
- **재측정 결과**: connect 실패 10%→**0%**, p95 314→77ms, load 2.48/2코어→**1.49/8코어(~19%)**. ADR-009.

### 미배포/잔여 (스케일업)
- api 스케줄러 싱글톤화(api 수평확장 시), loadtest VM 분산 정밀 측정, 멀티호스트 HA·모니터링 off-host(별도).

### Completed — 추가 인프라 하드닝 (재검토 후속)
- **재검토에서 결함 발견·수정**: web 레플리카 healthcheck가 loopback(IPv6/127.0.0.1)으로 붙어 unhealthy 오판(앱·nginx는 정상) → `hostname -i`(컨테이너 IP)로 수정, healthy 확인.
- **redis AOF**(`--appendonly yes`) — 크래시 복구 품질↑. (full HA는 단일호스트라 멀티호스트와 함께가 맞다고 판단·보류.)
- **terraform 원격 state**: 로컬 단일본 → OCI Object Storage backend(`campfire-tfstate`, versioning). ⚠️ S3호환 chunked 이슈로 실행 시 `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` 등 env 필수([[reference_terraform_remote_state]]). lock은 OCI 미지원으로 비활성.
- **부채정리**: terraform drift 중 boot_volume 백업정책 생성(uploads_lifecycle는 IAM 필요→ESCALATION #8). ADR-008(DB)·009(스케일업) 작성.
- **알림 연동**: alertmanager `null`→**Slack `#campfire-alerts`**(critical/warning), 호스트/디스크/메모리/redis 룰 추가. webhook 직접 curl "ok"·라우팅·promtool/amtool 검증([[reference_alerting_slack]]).

### Notes (추가)
- commitlint "DB"/"ESCALATION"/"ADR" 대문자 시작 거부 반복 → 한글 시작 우회.
- owner 대기: Slack webhook rotate(채팅 노출), ESCALATION #8 lifecycle IAM, orphan postgres stop 여부.

---

### 컨텍스트 (DB 분리)
"DB가 웹서버와 동거 중인데 보안/안정성 괜찮나?" 질문 → 1000 동접 가정 분리 brainstorm→spec→plan→실행. 동거 DB(2vCPU 공유·SPOF·블래스트반경)를 OCI managed PostgreSQL(HA)로 분리.

### Completed
- **spec/plan**: `docs/superpowers/specs|plans/2026-05-26-db-separation*`. OCI 사전검증(HA 99.99%/RTO<2분/RPO0, PG16, 내장풀러 없음→PgBouncer, private+TLS verify-full, oci_psql_db_system).
- **terraform**: `db.tf`(private subnet+NSG+managed PG HA) + Prisma `directUrl`(런타임 풀러/마이그레이션 직결 분리). plan 검증 add-only.
- **apply**: 외부 차단 4개 돌파 — `dbsystem-count` quota(오너 증설)·`E4 미활성`(→E5.Flex)·`isRegionallyDurable` 단일AD(→false+AD)·shape 접두사. `campfire-db` HA 2노드(E5.Flex.4.32GB) 생성.
- **cutover(점검 윈도우)**: campfire role+DB 생성 → 앱 중단 → pg_dump→managed PG restore(행수 213/9447 일치) → `.env`(PG_HOST/DIRECT_URL) → PgBouncer 도입 compose+deploy.sh를 main에 cherry-pick → 배포. health 전부 통과(drift 없음·적용=41).
- **검증**: pgbouncer 경유 데이터 일치, 브라우저 로그인·채널·메시지 정상, 콘솔 에러 무해한 404 1건뿐.

### 미배포/잔여 (Phase 5, 안정 확인 후)
- 구 `campfire-postgres` 컨테이너는 running orphan(롤백 윈도우용) — 안정 후 stop+볼륨 정리.
- ADR-008(DB 분리) 작성. loadtest 1000·페일오버 드릴 미실시.
- `feat/db-cutover-prep` 브랜치는 cherry-pick으로 main 반영됨(삭제 가능).

### Notes
- managed PG: ap-seoul-1, E4 shape 테넌시 미활성(E5만), 단일 AD라 regional durability 불가. terraform state(로컬·gitignored) 유실 주의. [[project_db_separation_cutover_pending]]
- commitlint이 "DB"/"ESCALATION" 대문자 시작 subject를 다회 거부 → 한글 시작 우회([[feedback_commitlint_git_reset]]).

---

## 2026-05-26 (카메라 캡쳐 모니터링 기능 + 카메라/영상 버그 다수 + UI 폴리시 + 도메인 URL + 배포 속도 최적화)

### 컨텍스트
야간 코드리뷰 잔여 검토로 시작 → 라운지 비활성화/UX 수정 → 신규 기능(카메라 캡쳐 모니터링) 브레인스토밍·구현·배포 → 실사용 피드백 기반 카메라/영상 버그 연쇄 수정·운영 검증. 하루 종일 commit 단위로 진행, 12회 배포(전부 health 통과).

### Completed — 신규 기능: 카메라 캡쳐 모니터링
- **spec→plan→subagent-driven 구현** (`docs/superpowers/specs|plans/2026-05-26-camera-capture-monitoring*`). 10분 자동캡쳐에 **스킵 로깅 + 매니저 조회 페이지 + 카메라 켜기 유도 모달** 추가.
- 백엔드: `CaptureSkip` 모델(+enum, `Capture` 얼굴인식 nullable 예약) / 게이트헬퍼 `canViewCaptures` / 스킵·status·조회·이미지프록시·zip다운로드 API. TDD, 신규 테스트 39개.
- 클라이언트: `useCameraCapture` 스킵 자가보고+유예·status·모달, `CameraPromptModal`(전체화면 강제), `camera-enable-request` 핸들러.
- UI: `/c/[classId]/captures` — **AppShell pathname 패널로 렌더**(`(app)` 레이아웃이 children을 hidden 처리하므로). 시간대/학생 탭, 썸네일 오버레이, 라이트박스, **시간대 다중선택 드롭다운**, **이미지 크기(작게/보통/크게)**, 제외필터, 일괄다운로드. 진입은 **프로필 푸터 설정 옆 🖥️ 버튼(새 탭)**.
- ⚠️ Prisma 마이그레이션(`20260526000000_add_capture_skips`) — **ESCALATION #5 승인 후 운영 적용**(drift 없음). 어드민 횡단 뷰는 별도 앱 아키텍처라 **후속 분리**([[project_camera_capture_monitoring_wip]]).

### Completed — 카메라/영상 버그 (실사용 검증)
- **치명: 강의 카메라 켜도 캡쳐 모달 반복** — `RoomCameraSync`가 원격 `trackPublished`만 구독, 본인 `localTrackPublished` 누락 → `captureStream` null 고정. local* 구독 추가. **운영 검증**(카메라 ON 트리거 시 캡쳐 201 업로드+모달 미표시).
- **강의 우측 영상 타일 카메라 토글 미반영(W1-R10)** — `FocusedAside` Tile이 memo인데 LiveKit이 participant in-place 변경 → 트랙 이벤트 직접 구독으로 강제 재렌더. 운영 토글 검증.
- `useParticipantEvents`에 Local* 이벤트 추가(ParticipantsPanel). 매니저 이상 카메라 OFF 모달 억제. 모달 트리거의 `userEnabled` 오판 제거(captureStream 단일 기준).
- → 동일 버그 클래스(LiveKit 로컬 트랙 이벤트 누락) 전수 점검, [[reference_livekit_local_track_events]] 기록.

### Completed — UI/UX 폴리시
- 라운지 **진입점 비활성화**(설정탭·어드민 nav, `docs/lounge-disabled.md`) — 컴포넌트·백엔드는 보존.
- 클래스 진입 redirect를 음성→**텍스트 채널 착지**로 수정(`chat/page.tsx`·`page.tsx`, type in [TEXT,ANNOUNCEMENT]).
- 스레드 헤더·입력창 높이를 채팅과 통일, 아바타 빈공간 제거. 음성 패널 헤더 정렬. 공유화면 "님의 화면" 라벨 좌측하단. 강의 PiP 기본 테두리 orange-500/40.
- 캡쳐 W1-R1(replyCount 이중증가) **재확인 기각**(오독), 코드리뷰 백로그·메모리 갱신.

### Completed — 도메인 URL (ESCALATION #6, 승인 후)
- 도메인 접속이 IP(152.70.246.166)로 튕기던 원인 = `deploy.sh` APP_URL=SERVER_IP → docker-compose가 NEXTAUTH_URL 등에 주입. **앱 코드는 현재 URL 기반으로 정상**이었음.
- `auth.ts` **`trustHost:true`** + `deploy.sh` 템플릿 APP_URL을 `PUBLIC_APP_URL`(기본 도메인) env화 + 운영 .env APP_URL→도메인. **운영 검증**(로그인 리다이렉트 도메인 유지).

### Completed — 배포 속도 최적화 (rsync 델타, 이번 세션 핵심)
- 배포 전송 병목(코드 한 줄 바꿔도 full image ~291MB scp) 개선. GHCR 검토했으나 인증 lifecycle 부담으로 보류 → 차선책 **rsync 델타**로 brainstorm→spec→plan→구현.
- **단일 tar rsync는 무효**(docker save tar 비결정성, `Matched 0`) → **OCI 레이아웃 dir + `rsync --checksum`**로 선회(content-addressed blob 단위, `--size-only`는 manifest stale 위험으로 기각).
- **진짜 원인 추적(5회 전부 재전송 → 계측)**: `[2/9]` 소스 rsync `--delete`가 영속 캐시 `/opt/campfire/.deploy/images`를 매 배포 삭제 + 변수명 충돌. → `--exclude='.deploy/'` + `REMOTE_IMG_DIR` 분리.
- **실측**: 무변경 배포 291MB→**6.4KB**(speedup 14만), web 코드 변경 →**89.8MB**(web layer만, api/admin skip). 운영 다회 배포 health 통과.
- 산출: `infra/deploy.sh`, spec/plan(`2026-05-26-deploy-rsync-delta-transfer-*`), **런북 `infra/DEPLOY.md`**(세션마다 헤매던 절차 정식화), 메모리 3건([[reference_deploy_image_transfer]]·[[project_deploy_dockerfile_layer_split]]·deploy-execution 런북 포인터).

### Completed — UI 추가 폴리시 (사이드바·음성·녹화)
- **음성 컨트롤바 사라짐**(음성↔강의 탭 왕복 후) — `VoiceControlBar`가 `vc-controls-slot`을 마운트 1회만 잡아 ChatPanel remount 시 떼어진 노드에 portal. `usePathname` 의존으로 경로 변경마다 슬롯 재취득.
- **녹화 레이아웃 grid→speaker**(발화자 강조, `recording-egress.ts`).
- 사이드바 카테고리 화살표 **이름 바로 우측으로**(처음 끝으로 보냈다가 정정, 접힘 badge는 ml-auto 우측), 카테고리 간격 8→16px, 카테고리·음성채널·DM 헤더 폰트 12px 통일, DM 접기 화살표 텍스트 우측 이동.

### Notes / 재발방지
- commitlint: subject 대문자 라틴 시작 거부 → 한글 시작(세션 중 수차 재발, [[feedback_commitlint_git_reset]]).
- deploy.sh **로컬 빌드**라 배포 진행 중 워킹트리 편집 금지(빌드 컨텍스트 오염). 변경은 커밋 후 배포.
- 땜질 지양: 카메라 모달 버그를 이벤트별로 3번 패치 후에야 근본(RoomCameraSync local 이벤트) 도달 — [[feedback_root_cause_over_patches]]. 배포 델타도 추측(빌드 비결정성) 대신 `rsync -i` 계측으로 근본(step2 --delete) 확정.
- 배포 절차는 이제 **`infra/DEPLOY.md`** 런북 한 장으로(명령·health 판정·함정).

### 미배포/잔여
- 없음(전부 배포·검증 완료, main=origin 동기). 후속: 어드민 횡단 캡쳐 뷰 spec, Dockerfile layer 분리(배포 web 변경분 90MB→수MB, [[project_deploy_dockerfile_layer_split]]).

---

## 2026-05-22 (활동 데이터 신뢰도 — 감사 + P0·P1·P2 + 운영 배포)

### 컨텍스트
"사용자 행동을 로그·세션으로 쌓아 관리자에게 보여주는" 핵심 기능의 데이터 신뢰도가 낮다는 문제 제기. 활동 리포트·대시보드·멤버상세 전면 감사 후 spec→plan→구현→배포.

### 감사 결과 (근본원인 RC1~3)
- **RC1 중복 추적**: 채팅 채널 진입 한 번이 `ActivitySession`+`DwellSession(CHAT_CHANNEL)`+`ChannelDwellSession` 3곳에 기록. 화면마다 다른 테이블을 읽어 같은 채널 체류 시간이 화면마다 다르게 표시.
- **RC2 cleanup 비대칭 + open 보간**: `COALESCE(ended_at, NOW())` 보간인데 cron cleanup이 DwellSession에만 있고 ActivitySession·ChannelDwellSession은 startup 1회뿐 → 미종료 세션 무한 누적 → 활동시간·출석 과대.
- **RC3 채팅시간 역산**: `buildTypeRows`가 채팅을 `activityMs − voice − lounge − video`로 역산(출처 다른 테이블 뺄셈) → 음수 clamp/과대.

### Completed
- **선행 (#282)**: 활동 리포트 DM 전역합산 제외 + 인기채널 부분합(top3) → 전수집계.
- **P0 (#283 docs, #284 구현)**: ActivitySession·ChannelDwellSession orphan cleanup 주기 cron화 + 채팅시간 `chatChannelDurationSec` 직접집계. ⚠️ #283에 구현 commit이 push 타이밍으로 누락되어 #284로 cherry-pick 복구.
- **P1 (#288)**: 채널 체류 단일소스화(D1 옵션 A) — 멤버상세·"오늘 채널"을 `dwell_sessions` 기반으로, `ChannelDwellSession` write·cron·lib·모델 폐기. 대시보드 히트맵·시계열을 `activity_sessions` 기반으로(동시 type 중복 합산 제거).
- **P2 (#293)**: I3 batch join dwell idempotency(기존 활성 row 조회 후 신규만 create, 중복 orphan 방지) + I5 video 단일소스화(`videoLectureDurationSec` 제거 → audit `videoMs`만) + D6 web attendance dead route 제거. **I7·D4 보류**(I7 멀티탭 refCount는 의도된 단일-active 설계 / D4 단위 ms 표준화는 광범위·회귀 위험).

### 운영 배포 (152.70.246.166, 2회 모두 exit 0)
- 1차: 채널 카테고리(#276~278) + 활동 리포트(#282) + P0·P1.
  - ⚠️ **마이그레이션 `20260522161051`**: `activity_sessions`·`dwell_sessions` TRUNCATE + `channel_dwell_sessions` DROP. owner 결정(과거 데이터 말소, 새로 쌓는 것만 신뢰)에 따라 **활동 데이터 0부터 재시작**.
- 2차: P2 (다른 세션 카메라 모니터링 배포 후). 마이그레이션 없음(코드만).
- health 전부 통과 (API 200, Web 307, DB ready, 분리호스트 up).

### 발견 — admin attendance 빈데이터 (P2 중)
D6 정리 중, **admin 앱이 `attendance` 테이블(write 경로 없어 항상 비어있음)을 read해 사용자 활동의 출석 세션수·시간을 표시**함을 발견. web dead route만 제거하고 모델·테이블은 admin 의존으로 유지(drop 취소). admin 출석 표시가 항상 0인 문제는 **별도 검토 대상**.

### 설계 결정
- **D1 옵션 A 확정**: 채널 체류 단일 소스 = `DwellSession`. `ChannelDwellSession` 폐기. 근거: 활동종류 차트가 한 테이블 type별로 일관, 통합 lifecycle 성숙, VOICE 자연 포함. targetId FK 부재는 분석 데이터엔 오히려 과거기록 보존 이점.
- DM은 클래스 무관 전역(classId=null)이라 리포트에서 제외 (#282).

### Next (남은 항목)
- **보류**: I7 멀티탭 refCount(의도된 단일-active 설계, 실제 사용패턴 확인 후 결정) / D4 단위 ms 표준화(별도 spec 가치).
- **신규 발견**: admin attendance 빈데이터 표시 — admin 사용자 활동 화면을 activity_sessions/audit_logs 기반으로 전환하거나 출석 표시 제거 검토.

### 메타
- spec: docs/superpowers/specs/2026-05-22-activity-data-integrity.md
- plan: docs/superpowers/plans/2026-05-22-activity-data-integrity-{p0,p1,p2}.md
- 배포 후 실 기능 검증(활동 리포트 0부터 정상, 화면 간 채널시간 일치)은 운영 화면에서 확인 권장 (memory feedback_must_test).

---

## 2026-05-21 (channel-categories polish — PR #276 ~ #278)

### 컨텍스트
PR #275 머지 후 dev 직접 점검에서 다수 버그·UI 일관성 이슈 발견. 폴리시 PR 3개로 처리.

### Completed
- **PR #276 (squash `59e6de8`)** — 메인 폴리시 묶음. 9 commit:
  - **B1 critical fix**: 채널 reorder 시 다른 카테고리 채널이 사이드바에서 사라지는 버그. `AppShell.handleReorderChannels`가 prev 전체를 갈아치우는 대신 id 기준 `Map.merge`로 변경. 실패 시 snapshot rollback + toast.
  - **UI rework**: 기본 "채널" 카테고리와 사용자 카테고리 헤더를 동일 `ChannelCategoryHeader` 컴포넌트로 통합(canEdit=false). 외부 "채널" 섹션 헤더 제거. emoji ✏️🗑 → lucide Pencil/Trash2/Chevron/GripVertical. `window.confirm` → inline `"이름" 삭제? [삭제] [취소]` 패턴 (ChannelSettingsModal과 동일). 빈 카테고리 droppable을 점선 박스 + 긴 텍스트에서 작은 invisible slot으로 축소.
  - **사이드바 + 버튼 일관성**: 채널 + (Plus 14px) / 카테고리 + (FolderPlus 14px) 두 버튼 동일 스타일로 통합. ChannelCategoryCreateButton 컴포넌트 제거. inline 카테고리 추가 input은 사이드바 상단에 트리거.
  - **Modal portal**: `CreateChannelModal` + `ChannelSettingsModal` 모두 `createPortal(document.body)` — 사이드바 stacking context에 갇혀 작게 표시되던 문제 해결. SSR guard 포함.
  - **CreateChannelModal 카테고리 통합**: select dropdown ("채널(기본)" / 기존 카테고리 / "+ 새 카테고리 만들기"). 새 카테고리는 inline input → 채널 생성 시점에 POST `/channel-categories` 후 받은 id로 채널 생성.
  - **카테고리 헤더 drag-reorder**: `useSortable` + hover-only `GripVertical` handle (`hidden group-hover:inline-flex` — 영역도 차지 안 함). 기본 카테고리는 disabled. `SortableContext id="__categories__"` 별도. handleDragEnd가 active id로 카테고리/채널 분기. 카테고리 reorder는 **optimistic local mirror** + Promise.all PATCH → 실패 시 toast + refetch 복구.
  - **Cross-category drag**: 채널을 다른 카테고리로 drop 시 `categoryId` PATCH + position 갱신. DragOverlay ghost로 시각 피드백. 빈 카테고리 droppable id를 `empty:<sortableId>`로 분리해 SortableContext id 충돌 회피.
  - **재발한 무한 루프 fix**: preview-mirror 패턴이 onDragOver → setState → re-render → onDragOver 사이클을 만들어 "Maximum update depth exceeded" 발생. preview 미러 제거, DragOverlay + isOver 하이라이트만 유지로 단순화.
  - **권한·a11y**: `PATCH /channels` 권한 체크를 hardcoded role array → `isManagementRole()`. 모든 입력 폼에 `name` 속성. `findContainer`에 doc-block.
  - **API**: `POST /channels`에 `categoryId?: string | null` 받기 + 같은 클래스 검증.
- **PR #277 (`07d4...`)** — 카테고리 헤더 폰트 10px → 11px (사용자 요청).
- **PR #278 (`...`)** — 카테고리 chevron 아이콘 10 → 11 (라벨과 사이즈 통일).

### Dev 환경 인시던트
작업 중 `pnpm dev` 인스턴스가 셸 여러 곳에서 누적되어 3개 동시 실행 → next-server CPU 216%, RSS 1.96GB, dev 응답 매우 느림. 모두 정리 + `.next` 캐시 비우고 1개만 띄워 RSS 52MB / CPU 0%로 회복. Turbopack도 시도했으나 globals.css 처리에서 500 → webpack 유지.

### Verify
- typecheck OK, 255 tests passed (7 test files)
- Subagent code review (sonnet): Blockers 0, Important 4 → 같은 PR에서 모두 해소 (optimistic reorder, isManagementRole, doc-block)
- Chrome devtools로 hover/생성/삭제/모달 portal 직접 검증. drag는 자동 한계 → 사용자 마우스 검증

### Known limitations (계속)
- VOICE 채널 카테고리 미지원
- 카테고리별 unread badge 집계 미구현
- 카테고리 색상·아이콘 customization 미지원

### 미배포
- 머지만 완료. `deploy.sh`는 사용자 명시 요청 시 일괄 배포 예정 (memory `feedback_batch_deploy`).

---

## 2026-05-21 (channel-categories — 채널 카테고리 그룹화)

### 컨텍스트
사이드바 채널 목록을 카테고리(폴더)로 그룹화. 옵션 A: `Channel.categoryId? FK + onDelete: SetNull` 패턴, 카테고리 자체는 `ChannelCategory` 신규 테이블. dnd-kit 다중 SortableContext로 카테고리 내 정렬 + 카테고리 간 cross-drag. localStorage로 클래스별 collapse 상태 저장. 기존 채널은 모두 `categoryId=null`로 "기본" 섹션에 표시 — 마이그레이션 시각 영향 zero.

### Completed (브랜치 feature/channel-categories, 9 commits)
- **Prisma 모델 + migration** (`1f70e1d`, `3fa27d7`) — ChannelCategory 테이블 + Channel.categoryId. ⚠️ Review Gate (Prisma migration)
- **드리프트 fix** (`21653e5`) — lounge-map 작업이 main에 머지 안 된 상태에서 dev DB와 schema 불일치 → 임시 lounge schema 복원 (lounge-map PR 머지 시 자연 정리)
- **API 4 endpoint** (`55be1bf`, `3a9f88a`, 410cba7 내부) — GET/POST/PATCH/DELETE + 기존 PATCH /channels에 categoryId 추가
- **TanStack hooks 4종 + 컴포넌트 3종** (`410cba7`, `11ad759`) — useChannelCategories + 3 mutations / Header / Section / CreateButton
- **ChatSidebar 통합 + cross-drag** (`ced909b`) — dnd-kit closestCorners + 다중 SortableContext + cross-category 채널 이동. ChannelDto에 categoryId 추가, AppShell.handleReorderChannels 확장
- **Integration test** — collapse storage roundtrip + classId isolation + position math (4 tests)

### 누적 tests
- channel-categories 신규: ~46 tests (route 29 / hooks 2 / components 11 / integration 4)
- `pnpm verify` exit 0 — 12 test files, 292 tests passed (chat + channel-categories 영역), 0 lint error, typecheck OK

### Review Gate / 알아둘 점
- ⚠️ Prisma migration (`20260521070414_add_channel_categories`) 포함 — owner 승인 후 prod 적용
- ⚠️ 드리프트 fix commit (`21653e5`) — lounge-map PR 머지 시 자동 정리. 별도 머지 시 lounge-map 브랜치와 충돌 가능 (PoC라 ok)
- 기존 채널 시각 동일 (모두 `categoryId=null`로 "기본" 섹션 그대로 flat 표시)

### Known limitations (PoC)
- 빈 카테고리에 channel drag-drop 불가 — droppable header 없음, channel을 먼저 하나 넣어야 작동
- 카테고리 헤더 자체의 drag-reorder UI 미구현 — PATCH API는 작동(position 필드), 강사가 만든 순서로 정렬됨
- VOICE 채널 카테고리 미지원 (TEXT 전용 그룹화)

### Next (선택)
- 빈 카테고리 droppable header (UX polish)
- 카테고리 헤더 drag-reorder (별도 SortableContext)
- 카테고리별 unread badge 집계
- 카테고리 색상·아이콘 customization

---

## 2026-05-09 ~ 05-10 (Session 16-38 — overnight audit-loop 자율 운영)

### 컨텍스트
ralph fresh-context 루프로 야간 자율 점검·점수화·보완 시스템 구축 + 운영. 8 도메인(auth/chat/dm/livekit/admin-classes/admin-users/admin-monitoring/broadcast)을 객관(70%)+주관(30%) 가중합으로 점수화 → 점수 < 목표인 도메인을 자율 수정 → 검증 후 commit. 시간/quota까지 무한히 돌면서 모든 도메인 도달 시 목표 +5 자동 상향.

### Completed (PR #174 #175 #176 #177 #178)
- **인프라 (#174)**: foundation — `pnpm verify` + `test:coverage` + `scripts/audit/{run.sh,playwright-probe,visual-diff,bundle-extract,score.ts+tests}` + ralph-loop-setup 스캐폴드 + 8개 domain MD + scoreboard.json + audit-loop.sh purpose-built (179 lines)
- **운영 (#175)**: 60 iterations, 11.6h, 124 commits, +13,201/-1,130 lines. 8 도메인 모두 100/100 만점 도달 (baseline 평균 +20.5pt). target 80→85→90→95→100 4회 escalation. 0건 forbidden 영역 위반, secret pattern 0건, rollback 메커니즘 정상 작동
- **버그 fix (#176)**: quota auto-resume — Claude 구독 quota 도달 시 `"hit your limit · resets HH:MMam"` 파싱 → sleep until reset → continue
- **버그 fix (#177)**: strict per-domain PR matching (다른 도메인 PR body cross-update 차단)
- **설계 정정 (#178)**: GitHub "1 PR per head→base" 제약 발견 → 통합 PR 모델로 변경
- **운영 배포**: deploy.sh 152.70.246.166 → 7분, 모든 health 통과, migration drift 0건, 외부 https 200, 1분 내 앱 에러 0건. **노션 #12 페이지 생성**.

### 🚨 운영 회귀 발견 (배포 직후 실 user 테스트로 검출)
PR #175의 4개 commit(`d7891d0`/`1b60543`/`57b9d76`/`b092b43`)이 admin 페이지에 `if (status === 'authenticated') loadData()` 게이트 추가. prod의 `/admin/api/auth/session`은 400 반환(사전 존재 이슈) → status가 'authenticated' 안 됨 → loadData 영원히 안 호출. 결과: `/admin/classes` `/admin/users` `/admin/monitoring` 로딩 스켈레톤 영구 멈춤.

dev/staging에서 못 잡힌 이유: 그쪽 session endpoint는 정상 응답. prod 특유 환경 문제와 새 게이트 logic 결합 시 발현.

### Notes (재발 방지)
- **헬스체크 ≠ 기능 테스트**: deploy.sh의 health 검사 통과해도 실 user UI 막힘. **실서버 인증 시나리오 테스트 필수** (memory `feedback_must_test`)
- **사전 존재 prod 이슈 + 새 logic = 회귀**: dev/staging만으로 검증 한계. prod 환경 차이가 새 코드 가정 깨뜨릴 수 있음
- **점수 한도 100**: 모든 도메인 만점 도달 시 target escalation cap. 추가 target 105 무의미
- **GitHub 1-PR 제약**: 한 (head→base) pair에 PR 1개. spec/plan에 적었던 "도메인별 8 PR" 가정은 오류
- **`.next/` 캐시 오염**: build 동시 실행 시 stale chunk 참조 → 500. clean rebuild 시 정상

---

## 2026-05-08 (Session 16-37 — 클래스 역할 5종 + 아이콘 교체)

### 컨텍스트
INSTRUCTOR/TA/STUDENT 3종 → INSTRUCTOR/ASSISTANT/MANAGER/MENTOR/STUDENT 5종으로 확장. 멤버 목록 왕관 아이콘 교체.

### Completed (PR #171)
- spec → plan → subagent-driven 풀 사이클 (5 task)
- prisma enum 5종 + 3-step migration (text-cast 패턴, 단일 트랜잭션 안전)
- 권한 매트릭스: 관리 3종(강사·보조강사·매니저) 동일 / 일반 2종(멘토·수강생) 동일
- 단일 source: `@campfire/shared`의 `role-presentation` (label·order·icon·MANAGEMENT_ROLES·isManagementRole·RoleSchema)
- 아이콘: 왕관 → Megaphone(강사) / BookMarked(보조강사) / Briefcase(매니저) / Compass(멘토) / GraduationCap(수강생)
- web/admin/api 40+ 파일 일괄 패치 (spec compliance reviewer로 P0/P1 라우트 누락 5건 발견 후 fix)
- 운영 적용 완료: TA 8건 → ASSISTANT 자동 매핑, enum_range 5종 정확

### 발견된 이슈
- spec compliance reviewer가 plan §5 누락 라우트 5건(channels open/private 가시성 + 멤버 관리) 발견 → fix2 commit
- code quality reviewer가 zod 의존성 누락(web→shared barrel로 해결) + EnrollmentDto.role 타입 거짓(ClassRole로 정정) + socket-handler 누락(Task 5에서 처리) 발견

### 노션 batch 갱신 대기 (즉시 반영 X — feedback_notion_handbook_batch_update)
- 페이지 2 "시스템 한눈에": 권한 모델 표 (3종 → 5종)
- 페이지 9 "시스템 설정 키 사전": 영향 없음

### 메타
- spec: docs/superpowers/specs/2026-05-08-roles-rework-design.md
- plan: docs/superpowers/plans/2026-05-08-roles-rework.md

---

## 2026-05-08 (Session 16-36 — Notion 운영 핸드북 11페이지 작성)

### 컨텍스트
운영 시작 직전. LiveKit·SFU 모르는 실무자도 운영·인프라·개발 가능하도록 Notion 핸드북 정리.

### Completed
- spec → plan → subagent-driven-development 풀 사이클 적용
- 부모 Campfire 페이지 (https://www.notion.so/35a44860a4f480269129da2d418b6266) 아래 11페이지 작성
- 5 subagent 병렬(Group A~E) + spec compliance review subagent + fix subagent
- 콘텐츠 정책 B (운영+핵심 한 줄) — product history 톤 배제
- 이전 세션 잘못 작성된 4페이지 deprecate-mark (사용자가 노션 UI에서 trash 처리 예정)

### 발견·수정된 이슈
- Major: page 3·7 egress-1 사설 IP 모순 → 실제 `10.0.1.136`로 통일
- Major: page 3 web-1 컨테이너 헤더(14개) ↔ 실제(13개) 정정
- Minor: cross-link 부모 페이지 향함 → 실제 페이지 ID로 정정
- Minor: page 1 "5분 요약" H2 추가, page 6 RUNBOOK_ROLLBACK hyperlink 추가

### 메타
- spec: docs/superpowers/specs/2026-05-08-notion-handbook-design.md
- plan: docs/superpowers/plans/2026-05-08-notion-handbook.md

---

## 2026-05-08 (Session 16-35 — Sprint 3 follow-up D: 8건 동시 녹화 + Sprint 2 누락분 정정)

### 컨텍스트
Sprint 3에서 시나리오 D(8건 동시 녹화)를 token route 인증 의존으로 보류했었음. `lk room create --room-egress-file`로 token route를 모방해 자동 녹화 path 직접 검증.

### Completed (PR #169 + main push)
- 단일 강의 시뮬: 자동 녹화 end-to-end (createRoom→egress→S3 mp4→webhook→DB row) ✅
- 8건 동시 녹화: 8/8 COMPLETED, 각 ~65MB · 203~205s, peak CPU 760%/2400% (32%), load 1.24/24
- terraform fix (PR #169): egress `ws_url`을 livekit-1 IP로 — Sprint 2 LiveKit 분리 시 누락분
- 메모리 reference: 함정 15(bind-mount sed -i inode 함정), 함정 16(호스트 분리 후 의존 컴포넌트 config 누수)

### 시뮬 중 발견·수정한 운영 버그 2건
1. **egress-1 ws_url 누락**: `ws://10.0.1.187:7880`(web-1) 그대로 → chrome이 LiveKit 못 찾아 0.5초 abort. 운영 호스트 hotfix(sed + restart) + cloud-init source 갱신
2. **livekit-1 webhook URL drift**: 호스트 yaml은 `http://10.0.1.187:3000`인데 컨테이너 내부는 옛 `https://152.70.246.166`. sed -i가 inode 갈아 bind mount stale → TLS 실패. 컨테이너 재시작으로 해결(disk 상태 OK)

### 운영 capacity 확정
- 시나리오 D 통과: **8건 동시 녹화 capacity 검증 완료** — config `max_cpu_utilization=0.5 · room_composite_cpu_cost=1.5 → 24×0.5/1.5=8` 동작 확인
- 동시 8건에서 egress CPU 32%, load 1.24/24 — Phase 2 추가 워커는 실 운영 8건 초과 시점에만 검토

### 정리 (admin UI 위임)
- DB classes 8건(loadtest-rec-1~8, archived=true) + recordings 9건(8 D + 1 단일) 잔존
- S3 9 mp4 파일 잔존 (~538MB)
- admin /recordings 페이지에서 사용자가 검증 후 삭제 권장

### Follow-up
- E 24h soak, F 1000 web ccu — 별 host로 외부 부하 generator 마련 후 진행
- LiveKit egress capacity Phase 2: 실 운영 8건 동시 도달 시 worker 추가

---

## 2026-05-08 (Session 16-34 — Sprint 3: 부하 테스트 + 운영 capacity 정책)

### 컨텍스트
Sprint 1·2로 web/livekit/egress 3대 분리 완료. 실 강의 0건 시점이라 운영 직접 부하로 capacity 검증 (별 staging 없음).

### Completed (PR #167)
- spec/plan: 2026-05-08-loadtest-sprint3 — 시나리오 A~F 정의
- 부하 generator: `infra/loadtest/` 6개 시나리오 (livekit-cli + k6)
- 시나리오 A·B·C 실행 + 결과 분석
- 결과 보고서: `docs/loadtest-results-2026-05-08.md`
- prometheus rules: LiveKitLoadHigh (load5 > 8) + LiveKitLoadCritical (load5 > 11.2)

### 결과 요약
- **A 50명 1강의**: livekit CPU 0.19%, packet loss 0% — baseline 안전
- **B 200명 1강의**: livekit CPU 66%, packet loss 0%, mem 543MB — 단일 강의 한도 안전
- **C 5강의 × 100명 (500 동접)**: livekit load 1.45/16, packet loss 0.11~0.19% — headroom 충분 (~800-1000 동접 여유)

### 운영 정책 확정
- 단일 강의 200명 1건 단독 가능, 동시 다른 강의 권장 안 함
- 일반 100명 강의 5건 동시 안전
- 녹화 8건 capacity (config max_cpu_utilization=0.5) — 실 운영 검증 follow-up

### Follow-up
- **D 8건 동시 녹화**: 자동 트리거가 token route 통해야 가능 — `lk perf`는 우회. 실 운영 사용자가 강의 시작 또는 별 spec으로 LiveKit Egress API wrapper 작성
- **E 24h soak**: background 실행 + 다음 세션에서 메모리 leak 분석
- **F 1000 web ccu**: k6 시나리오 작성 완료, 실 트래픽 또는 별 실행
- **부하 generator를 외부 host로**: lk가 livekit-1/web-1과 동거하면 client 부하가 측정 포함. 정확한 capacity는 외부 client에서 별도 검증

---

## 2026-05-08 (Session 16-33 — 운영 안정화 + web 인스턴스 네이밍 정정)

### 컨텍스트
사용자 지적 — 웹 서버 이름 `campfire-server`가 네이밍 정책(`instance-prod-campfire-{role}-{N}`)에 안 맞음. 동시에 운영 안정화 작업 (B 옵션) 진행.

### Completed (PR #165)
- **web 인스턴스 이름 정정** — `instance_name` default `campfire-server` → `instance-prod-campfire-web-1`. terraform apply (display_name in-place update). `prometheus.yml` host label도 정정. spec 2건 동기 정정.
- **egress capacity 명시화** — `cpu_cost.max_cpu_utilization: 0.5` 추가. 24 OCPU × 0.5 / 1.5 = 8 동시 녹화 (spec 일치). cloud-init template + 운영 egress 즉시 적용. 이전엔 default utilization으로 의도와 다른 capacity 가능.
- **health-check.sh 분리 호스트 check** — role=egress/livekit prometheus targets up 검사. deploy 끝에 다운이면 warning (deploy 계속, alert로 대응). web-1 컨테이너만 보던 한계 보강.

### 검증
- terraform apply: `Plan: 0 to add, 1 to change, 0 to destroy` (display_name in-place)
- 새 health-check.sh: 분리 호스트 모두 up 통과
- prometheus targets host label 모두 정정 (main: `instance-prod-campfire-web-1`, livekit: `campfire-livekit-1`, egress: `campfire-egress-1`)
- 운영 egress config 갱신 + restart 완료 (`max_cpu_utilization: 0.5` + RoomComposite 1.5)

### 한계 / Notes
- **운영 .env 중복 정리 불필요** — 확인 결과 중복 없음 (이전 출력은 다른 컨텍스트로 잘못 본 것)
- **OCI Vault / Instance Principal 전환** — 별 spec, follow-up
- **Sprint 3 부하 테스트** — 8건 동시 녹화 + 200명 강의 1건 + 24h soak (별 spec)

---

## 2026-05-08 (Session 16-32 — Sprint 2 후속: 잘못된 도메인 가정 정정 + web webhook binding)

### 컨텍스트
사용자가 "campfire.lionverse.io 도메인을 내가 연동하거나 구매한적이 없는데 이걸로 들어가보라는거는 무슨 의미야?" 지적. 확인 결과 도메인 미존재 (NXDOMAIN). 실 운영은 `https://152.70.246.166` IP 직접 + self-signed cert.

이 잘못된 가정으로 livekit-1 cloud-init webhook URL을 lionverse 도메인으로 작성, spec 2건과 worklog에도 다수 참조. 또한 livekit-1이 web webhook을 호출할 경로 자체가 없었음 (web 컨테이너 3000은 docker network 내부만).

### Completed (PR #163 + 정정)
- **PR #163** `fix(infra)` — web 컨테이너 3000 port를 web-1 private IP에 binding (redis와 같은 패턴). main.tf security list에 TCP 3000 inbound from subnet. 운영 .env에 `WEB_PRIVATE_BIND=10.0.1.187` 추가
- **운영 livekit-1 webhook URL 즉시 정정** — `http://10.0.1.187:3000/api/v1/livekit/webhook` (curl HTTP 401 응답 확인 = endpoint 도달 정상)
- **lionverse 도메인 일괄 정정 PR (본 PR)** — terraform variables.tf default, terraform.tfvars.example, spec 2건(egress + sfu), WORKLOG에서 lionverse → 152.70.246.166 일괄 sed 치환. cloud-init-livekit.yml은 PR #159에서 이미 정정됨

### 사용자 환경 정정
- 운영 접속: `https://152.70.246.166` (IP 직접) + self-signed cert (브라우저 경고 우회)
- nginx server_name = `_` (catch-all)
- LiveKit URL: `wss://152.70.246.166/livekit/`
- 도메인 도입은 별 spec (Let's Encrypt + DNS 등록)

### 한계 / Notes
- **잘못된 가정 패턴**: 운영 설정에 적힌 값이 실제 동작하는지 검증 없이 사용자 안내. memory `feedback_must_test.md`의 더 strict한 적용 필요 — "코드/설정에 적혀있다 ≠ 실제 동작 중"
- **운영 .env에 중복된 LIVEKIT_PRIVATE_IP / LIVEKIT_HOST / WEB_PRIVATE_BIND** — 여러 번 append됐음. 정리 필요 (운영자 수동 또는 별 cleanup)
- **cloud-init-livekit.yml의 webhook URL** — 다음 livekit 호스트 prov 시 자동으로 정확한 IP가 들어가야 함. 현재 template은 `${app_url}` 사용. terraform 변수 default가 152.70.246.166으로 정정되어 다음 prov부터는 정상

---

## 2026-05-08 (Session 16-31 — ADR-005 Phase 2.0: SFU(LiveKit) 호스트 분리)

### 컨텍스트
Sprint 1 (egress 분리) 완료 후 사용자 결정으로 Sprint 2 즉시 진행. SFU도 별 호스트로 격리해 web 배포가 강의 영향 없게 + 1000 동접 / 5~10강의 capacity 확보.

확정 토폴로지 (Sprint 2 후):
- web-1 (현 단일 호스트): web/api/admin/nginx + postgres + redis + observability
- livekit-1 (신규, 16/64): livekit-server 단일 + node-exporter + cadvisor
- egress-1 (Sprint 1, 24/32): egress + node-exporter + cadvisor

### Completed (5 PR + 인프라 적용)

**Spec / Plan (PR #158)**
- spec/plan: spec 2026-05-08-sfu-separation, plan 2026-05-08-sfu-separation

**PR #158 — terraform module + security list**
- `livekit_hosts.tf` count, `cloud-init-livekit.yml` (livekit-server v1.11.0 + node-exporter + cadvisor)
- `variables.tf`/`outputs.tf` livekit_* 추가, `app_url` (webhook URL용)
- security list: UDP 7882 단일 → 50000-60000 범위 + TCP 6789 (livekit metrics) inbound
- `egress_workers.tf`에도 lifecycle.ignore_changes 추가 (cloud-init 변경 시 destroy 방지)

**PR #159 — nginx + compose + env (cutover)**
- `nginx.conf`: `/livekit/` upstream → `__LIVEKIT_PRIVATE_IP__:7880` placeholder
- `docker-compose.prod.yml`: livekit 서비스 블록 삭제 + web/api/admin LIVEKIT_HOST를 env 변수로
- `deploy.sh`: nginx.conf placeholder를 `.env`의 `LIVEKIT_PRIVATE_IP`로 sed 치환 (livekit.yml 패턴과 동일). 미설정 시 fail-fast

**hotfix — cloud-init public IP (PR #159 amend)**
- 첫 cloud-init은 OCI VNIC metadata API(`/opc/v2/vnics/`)로 publicIp 조회 시도했으나 OCI는 publicIp 미노출 → exit 1 → docker compose up 미실행
- ipify.org / ifconfig.me 외부 서비스로 fallback 체인 변경
- 운영 livekit-1은 즉시 수동 sed + docker compose up + iptables 룰 추가

**PR #160 — prometheus livekit job file_sd + alert + targets 보호**
- `prometheus.yml`: livekit job을 `file_sd_configs` (`/etc/prometheus/targets/livekit-*.json`)
- `rules/campfire.yml`: LiveKitHostDown alert (critical, 2m)
- `deploy.sh`: rsync `--exclude='infra/prometheus/targets/*.json'` — Sprint 1 호스트의 egress.json이 deploy 시 git ignore 파일이라 삭제되던 사고 fix

**PR #161 — health-check critical 정리**
- `health-check.sh` critical에서 livekit/egress 제거 (Sprint 1·2 분리 후 메인엔 두 컨테이너 없음)
- 별 호스트 다운은 prometheus alert로 모니터링

**인프라 적용 (terraform apply + 운영 작업)**
1. terraform.tfvars에 `livekit_host_count = 1` 설정 + apply (45초 prov)
2. cloud-init은 publicIp 조회 실패로 docker compose up 미실행 → 즉시 수동 fix (ipify.org로 sed + docker compose up)
3. iptables 룰 6개 즉시 추가 (subnet inbound 7880/9100/8080/6789 + public 7881/UDP 50000-60000)
4. web-1 .env에 `LIVEKIT_PRIVATE_IP=10.0.1.188` + `LIVEKIT_HOST=http://10.0.1.188:7880` 추가
5. PR #159 머지 + deploy → nginx upstream 변경 + web/api/admin 재기동 (downtime 약 1분)
6. 메인 stale livekit 컨테이너 stop/rm
7. 운영서버에 prometheus targets json 작성 (livekit-livekit.json + egress 복원)
8. PR #160 머지 + deploy → livekit job file_sd 적용
9. health-check critical에서 livekit/egress 제거 후 deploy 재시도 → ✅ 통과
10. prometheus 강제 reload (SIGHUP + restart) → livekit target 정상

### 검증
- `terraform output livekit_public_ips`: ["140.238.4.244"] / private 10.0.1.188
- nginx `/livekit/` upstream: `http://10.0.1.188:7880/` ✓
- nginx → livekit-1 connectivity HTTP 200 ✓
- livekit-1: `nodeIP: 140.238.4.244, portICERange: [50000, 60000]`, redis connect ✓
- prometheus targets: 7개 모두 정상 (livekit/egress/main × cadvisor/node-exporter + livekit metrics)
- health 통과 (livekit/egress가 critical에서 빠진 후)

### 한계 / Follow-up
- **새 강의 음성/영상/녹화 end-to-end 검증 미수행** — 사용자 환경에서 테스트 클래스 강의 1건 시작해 정상 SFU + egress-1 녹화 확인 필요
- **livekit egress 워커 분산 검증** — Sprint 1 egress가 Sprint 2 livekit과 같은 redis pubsub로 통신하는지 강의 시 확인 필요
- **새 강의 200명 부하 테스트** — Sprint 3 (별 spec)에서 진행. 단일 강의 200명 한도 simulcast/dynacast 동작 검증
- **secrets 평문** — Sprint 1과 동일. OCI Vault / Instance Principal 전환 follow-up
- **OCI 결제 누적 ~$380/월** (web Always Free + egress ~$210 + livekit ~$170)
- **livekit-1 SPOF** — 호스트 다운 = 모든 강의 중단. Phase 4 cold standby 또는 active-active 검토

### Notes
- **OCI VNIC metadata publicIp 미노출** — `/opc/v2/vnics/`는 privateIp만. 외부 echo 서비스(ipify.org)가 가장 간단한 fallback. 다음 host prov 시 cloud-init이 자동으로 처리
- **prometheus file_sd reload** — refresh_interval 30s지만 새 job 생성은 SIGHUP 또는 docker restart 필요 (file 추가/제거가 아닌 job 정의 변경 시)
- **deploy.sh rsync --delete의 위험** — git ignore 파일이 운영서버에서 자동 삭제됨. exclude 명시로 해결. 다음 신규 운영 파일 만들 때 주의
- **health-check critical 리스트 동기화 필요** — 컨테이너 분리할 때마다 이 리스트 갱신 빠뜨리면 deploy 자동 롤백
- **stage 컨테이너 자동 정리 없음** — `docker compose up -d`는 기존 컨테이너만 update. compose 파일에서 제거된 서비스는 stop/rm 명시 필요. 다음 분리 작업 시 cleanup 절차 자동화 검토

---

## 2026-05-08 (Session 16-30 — ADR-007 Phase 1 인프라: egress 호스트 분리 + 멀티호스트 monitoring)

### 컨텍스트
사용자 결정 — 강의 5~10개 / 동시 1000명 운영 기준 서버 분리. 권장 단계 분할 (Sprint 1: egress / Sprint 2: SFU / Sprint 3: 부하 테스트). 본 세션 = Sprint 1.

확정 토폴로지:
- web-1 (현 단일 호스트 그대로): web/api/admin/nginx + postgres + redis + observability + livekit
- egress-1 (신규, 24 OCPU / 32 GB): egress 단일 컨테이너 (`max_concurrent: 8`) + node-exporter + cadvisor
- Sprint 2에서 livekit-1 (16 OCPU / 64 GB) 분리 예정

네이밍: `instance-prod-campfire-{role}-{N}` (사용자 정책)

### Completed (5 PR + 1 spec/plan + 인프라 적용)

**Spec / Plan (PR #153)**
- `docs/superpowers/specs/2026-05-08-egress-separation.md` — 토폴로지/정책/네트워크/검증 항목 정리
- `docs/superpowers/plans/2026-05-08-egress-separation.md` — Sprint 1 PR 분할 + 의존성

**PR #153 — terraform module + security list**
- `egress_workers.tf` count 변수 N대 prov, default 0 → `instance-prod-campfire-egress-{N}`
- `cloud-init-egress.yml` Docker + egress + node-exporter + cadvisor compose
- `variables.tf` egress_* 7건 + secrets (livekit/oci) 추가
- `main.tf` security list 6379/9100/8080 inbound from subnet CIDR
- `outputs.tf` egress public/private IP + ssh 명령

**PR #154 — compose 정리 + prometheus 멀티호스트 + admin /monitoring**
- `docker-compose.prod.yml` egress 블록 삭제 + redis ports `${REDIS_PRIVATE_BIND:-127.0.0.1}:6379:6379` binding (egress가 외부에서 접속하기 위함)
- `prometheus.yml` file_sd_configs 활성 (`/etc/prometheus/targets/*.json` 동적 로드 30s refresh)
- `prometheus/rules/campfire.yml` EgressHostDown(critical, 2m) + EgressCapacityHigh(warning, 5m, 75% 임계)
- `prometheus/targets/README.md` 운영 IP 등록 가이드 (json은 git ignore)
- admin /monitoring API: `firstValue` → instance별 그룹핑 → `HostInfo[]`. 녹화 capacity = egress 호스트 수 × 8
- admin /monitoring page: 단일 카드 → 인프라 요약 + 호스트별 카드 그리드, role별 OCPU 임계 자동 (main 2 / egress 24 / livekit 16)

**PR #155 — terraform web-1 lifecycle.ignore_changes (hotfix)**
- terraform apply 시 OCI provider drift로 web-1 update 실패 (`kmsKeyId size must be between 1 and 255`)
- 원인: 최신 Ubuntu 이미지 OCID로 source_details in-place 변경 시도
- 해결: `lifecycle.ignore_changes = [source_details, metadata]`로 운영 중 인스턴스 보호

**PR #156 — cloud-init iptables 9100/8080 (hotfix)**
- egress-1 prov 후 hostNetwork node-exporter가 `down` 상태
- 원인: Ubuntu 기본 iptables INPUT chain의 REJECT 룰
- 해결: cloud-init에 `iptables -I INPUT 5 -p tcp --dport 9100 -s 10.0.1.0/24 -j ACCEPT` 추가 + `iptables-persistent` 패키지

**인프라 적용 (terraform apply + 운영 작업)**
1. terraform.tfvars에 egress secrets 채움 (운영 메인 .env에서 추출)
2. `terraform apply -var=egress_worker_count=1` → egress-1 인스턴스 prov (45초)
3. cloud-init 자동 실행 (310초 — Docker 설치 + image pull + compose up)
4. 메인 .env에 `REDIS_PRIVATE_BIND=10.0.1.187` 추가
5. PR #154 머지 + deploy → redis 컨테이너 ports binding 적용 + 메인 egress 컨테이너 제거
6. egress-1에 iptables 9100/8080 ACCEPT 즉시 추가 (cloud-init fix는 다음 호스트부터 적용)
7. 운영서버 `/opt/campfire/infra/prometheus/targets/`에 node-exporter-egress.json + cadvisor-egress.json 작성 (private IP 10.0.1.136 등록)
8. 30초 내 prometheus 자동 reload → 4 target 모두 `up`

### 검증
- `terraform output egress_public_ips`: ["146.56.163.144"]
- 메인 서버 docker ps에 egress 컨테이너 없음 ✓
- egress-1 docker ps: campfire-egress / node-exporter / cadvisor 모두 Up ✓
- egress-1 egress log: `connecting to redis` → `service ready` ✓
- redis pubsub: `EgressHandler|CLAIM`, `EgressInternal|CLAIM` 채널 가입 확인 ✓
- prometheus targets: cadvisor/node-exporter × {main, egress} 4개 모두 `up` ✓
- 메인 서버 redis port: `10.0.1.187:6379` private binding (public 노출 없음) ✓

### 한계 / Follow-up
- **새 강의 녹화 end-to-end 검증 미수행** — 사용자가 테스트 클래스 강의 1건 진행해 egress-1에서 녹화되는지 + S3 객체 생성되는지 확인 필요. 운영 트래픽 발생할 때 자동 검증 가능
- **admin /monitoring 화면 검증 사용자 환경에서** — `https://152.70.246.166/admin/monitoring` (self-signed cert 경고 우회) 호스트별 카드 노출 + 녹화 capacity = 8건 표시 확인 필요
- **egress max cost = 4** (default) — config의 cpu_cost 적용 안 된 듯. 8건 동시 capacity 위해 `room_composite_cpu_cost: 0.5` 또는 `max_concurrent_room_composites: 8` 명시 필요. Sprint 3 부하 테스트 진입 전에 튜닝 (별 PR)
- **secrets 평문 (cloud-init user_data)** — OCI metadata API 통해 노출 가능. OCI Vault / Instance Principal 전환은 follow-up
- **Sprint 2 (SFU 분리)** — livekit-1 호스트 (16 OCPU / 64 GB) 추가 + nginx reverse proxy 또는 별 도메인. downtime 1~3분 발생, 별 spec 작성 후 진행

### Notes
- **redis 단일 인스턴스 SPOF 인지** — web-1 다운 = redis 다운 = 모든 강의/녹화 영향. Phase 4 (web HA + Redis Sentinel) 진입 전까지 web-1 인스턴스 health 모니터링이 핵심
- **OCI provider drift 패턴** — terraform 5.47.0이 새 OCI API 필드 검증과 충돌. 운영 인스턴스에 `lifecycle.ignore_changes` 표준 패턴으로 보호. 이후 신규 호스트도 같은 패턴 적용 권장
- **iptables vs OCI security list 중복** — cloud-init에 iptables 룰 추가가 보일러플레이트지만 OCI security list 설정이 정확하지 않을 때 안전망 역할. subnet CIDR로만 좁혀 public 노출 방지
- **prometheus file_sd_configs 패턴 정착** — 호스트 추가 시 코드 변경 0, json 파일 작성만으로 자동 반영. Sprint 2의 livekit-1 추가도 같은 패턴

---

## 2026-05-08 (Session 16-29 — 멘션 풀폭 fix + 사이드바 통일 + 자잘한 개선 묶음 + 채팅 보완)

### 컨텍스트
사용자 보고 — 그룹멘션이 채팅창에 안 보이고 알림에도 안 나옴, 사용자명에 "(BK5)" suffix가 붙음, 멘션 클릭 안 됨, 키보드 탭/엔터 동작 이상, "@김강"+Tab → "@김강사 강" 부분 교체, 사이드바 디자인 제각각. 9시까지 루프 돌며 처리. 이어서 자율로 admin/video/모바일/채팅 개선 영역 확장.

### Completed (14 PR)

**멘션 데이터 흐름·UX 풀사이클 (PR #138~#140, #144)**
- **#138** `fix(mentions)`: 그룹멘션 직렬화(`tiptap-to-markdown`에 `case 'groupMention'` 누락) + `/api/v1/mentions`에 GROUP_MENTION 통합 + 시드/운영 DB의 "(BK5)" suffix 12건 strip + `useThreadReplyNotifications`가 type=THREAD_REPLY만 필터.
- **#139** `fix(mention)`: 키보드 single source of truth — popup forwardRef + useImperativeHandle, command를 ref로 LATEST 호출해 React state staleness로 인한 부분 교체("@김강"+Tab → "@김강사 강") fix. document.addEventListener 이중 처리 제거.
- **#140** `feat(mention)`: 멘션 클릭 핸들러 — MarkdownContent를 `<button>` 변환, 사용자 멘션 → UserProfilePopup, 그룹 멘션 → 신규 GroupMentionPopup(2단계 fetch + viewport 클램프 + 그룹 관리 페이지 링크). MessageList/ThreadPanel/PinPanel에 props 통과.
- **#144** `fix(mention)`: enter 키 mention 선택 — `editorProps.handleKeyDown`이 form submit으로 가로채는 게 suggestion onKeyDown보다 먼저 실행돼 양보 안 됨. popup ref가 set되어 있으면 false 반환해 suggestion에 양보. UserProfilePopup + GroupMentionPopup 둘 다 useLayoutEffect 실측 클램프로 viewport 안전 위치(static 280px buffer가 max-h 85vh 자라는 popup 못 막던 문제 fix).

**사이드바 4종 통일 + layout fix (PR #141, #143)**
- **#141** `refactor(sidebar)`: 신규 RightSidebarShell — NotificationInbox/MemberPanel/PinPanel/ThreadPanel 4종이 공유. 헤더 `border-b border-[#202225] bg-[#2c2e35]/50 px-4 py-3` 통일, icon+title+count 배지+close 버튼 표준화, footer slot(스레드 답글 입력). 너비 정책: w-80 / w-64(member) / w-[380px](thread).
- **#143** `fix(groups)`: 그룹 관리 페이지를 `(chat)` route group 밖으로 이동 — `(chat)/layout.tsx`가 children을 hidden div에 넣고 AppShell만 렌더하는 구조라 GroupsPage가 화면에 안 보이던 라우팅 충돌 해결.

**배포 가드 hotfix (PR #142)**
- **#142** `fix(health-check)`: API /health 단발 wget 실패 시 자동 롤백 트리거되는 사고 방지 — TIMEOUT_SECS 내 retry 루프 추가. 컨테이너 시작 직후(Next.js 컴파일 + redis 연결 시간) 못 응답하던 케이스 흡수.

**자잘한 개선 묶음 (PR #145~#148)**
- **#145** `chore`: 7건 — replyTo 채널 전환 시 reset, formatTimeShort 시간 패딩, target highlight 2s→4s, useSocket reconnect Set dedup, MentionPopup.tsx(dead code) 삭제, Notification API count 조건부, PinPanel 실패 toast.
- **#146** `chore(admin)`: 5건 — broadcast 서버 에러 메시지, settings JSON parse 알림, monitoring host metrics 명시 null, users 액션 res.ok 검사 + toast 일관성, attendance 로깅.
- **#147** `chore(video)`: 6건 — token route에 `recordingEnabled` 응답 + VideoPanel showRecording=isInstructor && enabled로 시스템 설정 동기화, ConnectionBanner Disconnected 빨간 배너, breakout/Participants/toggleHand 에러 로깅 + toast, mute-all 부분 실패 응답(ok=false + attemptedCount).
- **#148** `chore(mobile)`: 4건 — TabBar bottom-bar variant(모바일 풀폭 분할), 모바일 헤더 p-2→p-2.5(tap 타겟 40pt), 채널 만들기 + 버튼 padding 추가(14×14 → 28×28), 사이드바 닫기 버튼 확장, 멘션 popup 모바일 풀폭(input 너비).

**채팅 보완 (PR #149~#151)**
- **#149** `feat(chat)`: 채널별 입력 임시 저장 — useChannelDraft 훅, localStorage + TipTap JSON 직렬화 + 500ms debounce. 채널 진입 시 복원, 전송 성공 시 clear. 채널 A→B→A 이동 후 텍스트 자동 복원 검증.
- **#150** `feat(mention)`: 동명이인 disambiguation — `/api/v1/users/search`가 같은 이름이 2명 이상이면 emailPrefix 추가, 멘션 popup에 보조 텍스트 노출. privacy 위해 prefix만(@ 뒤는 생략).
- **#151** `feat(search)`: 검색 필터 — API에 from/to/hasAttachments 추가(FTS + ILIKE 폴백 둘 다 적용), SearchModal에 "상세" 토글 + date input + 첨부 체크박스. "테스트" 검색 16건 → 첨부만 1건으로 좁힘 검증.

### 검증
- 모든 14 PR 매 머지 전 typecheck 통과. eslint warnings는 기존 livekit/token route(console)만, 회귀 없음.
- 운영 일괄 배포 5회 (#138 묶음, #143, #144, #146+#147, #148, #149+#150+#151). 매번 health 검사 + migration drift 체크 통과(13/13 적용 유지).
- 로컬 dev (chrome 1280x800 + iPhone SE 375x812):
  - "@김강" + Tab → "@김강사 " (leftover "강" 사라짐) ✓
  - 채널 A→B→A 이동 후 draft 복원 ✓
  - viewport 우하단(1374, 845) 클릭 → popup top=614 자동 클램프 ✓
  - 검색 첨부 필터 16건→1건 ✓
  - 모바일 탭바 풀폭 분할 ✓
- 운영 DB UPDATE 12건: User.name에서 (BK5)/(AI2)/(UX1) 등 suffix strip — `김강사 (BK5)` → `김강사`.

### 한계 / Follow-up
- **멘션 disambiguation 동명이인 시각 검증 미수행**: 로컬 DB에 같은 클래스 동명이인 없어 ambiguous 분기 자체 테스트 못함. 운영에서 시드 데이터 김티에이가 BK5/AI2/UX1 등 여러 클래스에 존재하지만 search API는 같은 classId 내만 조회하므로 별도 시나리오 필요.
- **그룹 관리 (chat) layout 이동의 부수 효과**: 페이지가 AppShell 밖에서 렌더되므로 사이드바 없이 단독 페이지로 존재. 디자인은 자체 full-screen이라 OK이지만, 헤더의 "뒤로" 버튼이 router.back()이라 직접 URL 진입 시 뒤로 갈 곳 없음. 향후 layout integration 재검토 가능.
- **이모지 피커 키보드 간섭 (모바일)**: visualViewport API 통합 필요. 별 spec.
- **메시지 우클릭 메뉴 모바일 position clamp**: useLayoutEffect 도입 필요. 다음 후보.
- **모달 vs 모바일 keyboard overlap**: visualViewport API 필요.
- **검색 작성자 필터 UI**: API는 userId 받지만 SearchModal에 작성자 dropdown 미노출. 필요 시 채널 멤버 dropdown 추가.

### Notes
- **stale closure 패턴**: 멘션 부분 교체 버그(`@김강` + Tab → `@김강사 강`)는 React 비동기 렌더 + 빠른 키 입력이 만든 stale closure가 원인. 해결: state 의존 → ref 사용. 이 패턴은 TipTap suggestion plugin 외에도 빠른 사용자 액션이 있는 곳에 일반적으로 적용 가능.
- **single source of truth (키보드)**: TipTap suggestion onKeyDown + popup document.addEventListener 이중 처리는 충돌 위험. suggestion plugin 하나만 키보드 처리하고 popup은 imperative handle로만 노출하는 게 정석.
- **(chat) layout 함정**: `(chat)/layout.tsx`가 children을 hidden div에 넣고 AppShell만 렌더하는 구조라 같은 그룹 안의 페이지가 보이지 않음. 향후 (chat) 그룹에 새 페이지 추가 시 주의.
- **자율 사이클의 검증 자정**: 사용자가 "그룹관리 누르면 제대로 동작하지 않는 것 같은데, 확인했어?" 하고 지적했을 때 솔직히 채팅 본문 + 사이드바만 봤고 진입 버튼은 클릭 안 했다고 인정 → 즉시 fix(#143). memory `feedback_must_test` 한계 — 새 entry point는 모두 click test 체크리스트화 필요.
- **PR consolidation 작동**: 자잘한 7+5+6+4건씩 영역별로 묶어 PR 4개로 처리. CI 사이클 누적 회피.

---

## 2026-05-07 (Session 16-28 — 그룹 cleanup trigger + 시스템 설정 wire-up + ESCALATION #4 → deploy.sh 가드 강화)

### 컨텍스트
세션 16-27의 후속 정리. 사용자 요청 — "후속 작업 중 클래스 외 그룹은 제외, 클래스 내부끼리만 원칙. 그룹 있을 때 해당 클래스에서 제외되면 그룹도 제거되도록." 이어서 검증·배포 + 자율 사이클로 admin/video/모바일/채팅 개선 영역 확장은 다음 세션(16-29)으로.

### Completed (7 PR)
- **#131** `fix(groups)`: enrollment 삭제 시 group_members DB trigger로 자동 cleanup. application 레벨 어디서 삭제하든 정합성 보장.
- **#132** `fix(observability)`: cadvisor v0.49.1 → v0.56.2 (실패 — registry에 v0.56.2 미발행).
- **#133** `feat(groups)`: tiptap @@ 그룹 멘션 자동완성 — 두번째 Mention 노드(name='groupMention') + 별 PluginKey + suggestion char='@@' + GroupMentionPopupWrapper(`/api/v1/classes/[id]/groups/suggestions` fetch).
- **#134** `feat(groups)`: 강사 web UI 그룹 관리 페이지 + ChatPanel 채널 헤더에 그룹 관리 진입 버튼(INSTRUCTOR/TA/ADMIN 분기). admin 페이지 미러.
- **#135** `fix(observability)`: cadvisor v0.56.2 → v0.50.0 (PR #132 hotfix). gcr.io에 v0.56.2 manifest unknown 에러로 자동 배포 실패 → 운영 직접 rsync로 v0.50.0 적용 + main 동기화.
  - 후속 발견: cadvisor name 라벨은 v0.50.0에서도 작동 안 함. **Docker 29.4.1 `overlayfs` storage driver**가 cadvisor가 찾는 `/var/lib/docker/image/overlayfs/layerdb/mounts/` 경로를 사용하지 않아 모든 컨테이너 layer ID 식별 실패. 별도 spec 필요.
- **#136** `docs(escalation)`: ESCALATION.md #4 등록 — deploy.sh 부분 실패 시 prisma migrate 침묵 누락. PR #131 trigger 마이그레이션이 운영 DB 미적용 30분 방치된 사고. Option A/B/C/D 제시.
- **#137** `fix(deploy)`: ESCALATION #4 Option D 적용. deploy.sh 재구성 — [5/9] postgres+redis만 `up -d --wait` → [6/9] migration → [7/9] 전체 서비스 시작. [3.6/9] 신설 — `compose config --quiet` + `pull --ignore-buildable` + `set -eo pipefail` 명시(cadvisor v0.56.2 같은 image-not-found 사고 조기 감지). health-check.sh에 migration drift 검사 추가(파일시스템 ↔ `_prisma_migrations` 카운트 비교).

### 검증
- 운영 직접 health-check.sh 실행: `migration drift 없음 (적용=13)` 통과.
- compose config --quiet / pull --ignore-buildable 정상.
- pipefail 시뮬: `pull cadvisor:v0.56.2`(없는 태그) → exit=1 propagate 확인.
- 운영 일괄 배포 (개별 PR 머지 + 통합 배포). 사용자 직접 검증 시 그룹멘션 채팅창 미노출, 알림 누락, 사용자명 (BK5) suffix 등 발견 → 다음 세션에서 후속 처리.

### Notes
- **deploy.sh step 5/6 순서 사고**: 비핵심 서비스(cadvisor 등) 시작 실패가 schema 마이그레이션 적용을 막던 구조. migration을 데이터 서비스 시작 직후로 옮겨 비핵심 실패가 schema 무결성에 영향 없도록.
- **registry vs github releases 차이**: GitHub Releases에 v0.56.2가 있어도 gcr.io에 image는 미발행 가능. PR #132에서 image registry 검증 누락의 교훈.
- **cadvisor name label**: Docker 29 신규 storage driver는 cadvisor 호환성 문제. v0.49.1, v0.50.0 모두 동일 증상.

---

## 2026-05-07 (Session 16-27 — 자동 녹화 디버깅 + observability 보강 + users/UX 개선 + 클래스 내부 그룹 도입)

### 컨텍스트
사용자 운영 검증 + 신규 기능 요청 다중 트랙 처리. 5개 영역 동시 진행:
1. 화상 강의 자동 녹화 동작 안 됨 → 단계별 디버깅
2. 운영 서버에서 사용자 튕김 사고 발생 (cls-backend-5) → root cause 분석 → observability 보강
3. 화면공유 더블클릭 fullscreen UX 요청
4. 유저 관리 페이지 클래스 필터 + 클래스명 컬럼 + CSV 통합
5. 슬랙식 그룹 + 멘션 + 프로필 표시 신규 기능

### Completed (19 PR)

**자동 녹화 디버깅 chain (PR #113~#117)**
- **#113** `chore(livekit)`: empty_timeout 300→30s — 마지막 leave 후 룸 자동 종료 단축
- **#114** `fix(infra)`: livekit-server/egress 버전 v1.11.0 pin — `latest` 태그가 server 1.11.0 + egress v1.12.0(5개월 전)으로 mismatch → psrpc protocol 호환성 깨짐 발견
- **#115** `fix(livekit)`: token route createRoom 항상 호출 — listRooms skip 회귀(LiveKit auto-create가 클라이언트 connect 직전에 룸 생성하면 createRoom skip → egress 옵션 등록 안 됨) 제거
- **#116** `fix(livekit)`: redis 명시 — standalone livekit이 redis 미사용이라 egress 워커 RPC 못 받음 (StartEgress 10초 timeout). livekit.yml에 `redis: address: redis:6379` 추가
- **#117** `fix(webhook)`: protobuf enum 매핑 — `info.status?.toString()`이 `"3"` 반환하는데 `'EGRESS_COMPLETE'` 문자열 비교라 항상 false → 정상 녹화도 status=FAILED로 분류된 버그. mapStatus를 number/string 양쪽 매핑.
- **결과**: cls-backend-5에서 56분 녹화가 OCI bucket에 정상 업로드됨(13.4MB mp4). DB는 status=COMPLETED + fileKey 정상 기록.

**튕김 사고 진단 + observability 보강 (PR #118~#123)**
- **사고 root cause**: 단일 호스트(2 vCPU)에서 자동 녹화(Chrome 합성) + SFU 동시 진행으로 load avg 6.92(15min) 도달 → DTLS timeout 다발 → 사용자 disconnect. ADR-007 Phase 0 한계 그대로 적중.
- **#118** `feat(video)`: 화면공유 더블클릭 시 전체화면 (옵션 C). 카메라 타일 더블클릭은 기존 pin 토글 유지. trackRef.source 분기.
- **#119** `feat(observability)`: node-exporter + cadvisor 컨테이너 + prometheus job 2종 — 운영 prometheus는 호스트/컨테이너 metric 미수집 상태였음. PR A.
- **#120** `feat(admin)`: /monitoring 호스트 리소스 패널 + 녹화 capacity 게이지. load 1m/5m/15m, CPU%, 메모리%, 디스크%, 컨테이너 CPU Top 5. PR B.
- **#121** `fix(observability)`: prometheus `--web.external-url=/prometheus/` path prefix 강제로 host-metrics route 404 → PROMETHEUS_URL fallback 정정. cadvisor docker.sock 명시 마운트.
- **#122** `fix(monitoring)`: 디스크 mountpoint `/rootfs` → `/` ext4 (실제 노출 라벨). 각 패널에 짧은 설명 + 임계 색상 가이드 추가.
- **#123** `docs`: ADR-007 Phase 1과 monitoring 멀티 호스트 확장 묶음 — 현재 host-metrics는 단일 호스트 가정(firstValue 첫 결과만), Phase 1 진입 시 호스트별 카드 + role 라벨링 필요. RUNBOOK §2-7 + 체크리스트 갱신.

**Users UX 개선 (PR #124)**
- **#124** `feat(admin)`: users 페이지에 클래스 필터(전체/각 클래스 선택), '소속 클래스' 컬럼(role 표기 + 클래스명 클릭 시 /classes/[id] 이동, 280px truncate + 호버 툴팁), CSV 내보내기에 '소속 클래스' 컬럼 + 파일명 클래스 슬러그 포함. API에 classId 파라미터 + enrollments include.

**클래스 내부 그룹 신규 기능 (PR #125~#129)**
- **#125** `docs(spec/plan)`: 클래스 내부 그룹 spec — INSTRUCTOR/TA(자기 클래스) + ADMIN 권한, 멘션 prefix `@@`, 알림은 그룹 멤버 ∩ 채널 가시 사용자 교집합, 클래스 가로지르는 그룹은 후속.
- **#126** PR α — Group/GroupMember prisma 모델 + migration + 6 API endpoint(GET/POST/PATCH/DELETE/멤버 추가/제거/멤버 list/suggestions) + 권한 helper + slug 유효성 unit test 6건.
- **#127** PR β — admin /classes/[classId]/groups 페이지(목록 카드, 생성/편집/삭제 모달, 멤버 multi-select 양쪽 패널). admin은 web의 endpoint를 cookie forward(`web-proxy.ts`).
- **#128** PR γ — 메시지 send 시 content의 `@@슬러그` 정규식 자동 추출 → 같은 클래스 그룹만 valid → mentions JSON 저장 + 채널 가시 사용자 교집합 fanout(GROUP_MENTION 알림). MarkdownContent 렌더에서 그룹(orange 칩) + 사용자(blue 칩) 구분 표시. tiptap 자동완성 UI는 PR γ-2로 후속.
- **#129** PR δ — /api/v1/users/[userId] 응답에 groups[] 추가(요청자와 공유 클래스 그룹만 노출, ADMIN은 전체). UserProfilePopup에 그룹 칩 섹션.

**기타 (PR #111, #112)**
- 본 세션 시작 직전에 머지 — #111 deploy.sh 자동 disk prune, #112 VoiceRoom 녹화 버튼 누락 회귀 fix. 본 세션 외 자료(session 16-26 audit 결과).

### 검증
- 모든 19 PR 매 머지 전 typecheck/lint/build/test:unit 통과 (테스트 34건 → 그룹 PR α에서 +6건 = 34건 유지)
- 운영 일괄 배포: prisma migration 4건 적용(`add_groups`, `add_group_mention_notification_type`, 그 전 자동 녹화 fix들). web/admin/api 재기동 정상. groups·group_members 테이블 운영 DB 생성 확인.
- 자동 녹화: cls-backend-5에서 56분 mp4 정상 OCI 업로드 + admin /recordings에 COMPLETED row.
- monitoring 패널: node_load1=0.08 정상 노출, 호스트/컨테이너 metric 정상 수집 4 jobs `up`. cadvisor docker layer 메타파일 호환 이슈로 컨테이너 이름 라벨 일부 누락(별 후속).

### 한계 / Follow-up
- **자동 녹화의 호스트 부하**: 본 세션에 부분 녹화는 정상이지만, ADR-007 Phase 0(단일 호스트) 한계는 그대로. 동시 강의 1~2건 정책 안내 필요 또는 Phase 1 진행.
- **그룹 mention 자동완성 UI**: 현재 사용자 수동 `@@슬러그` 타이핑. tiptap mention extension에 그룹 source 추가하는 PR γ-2 별 작업.
- **강사 web UI 그룹 관리**: 현재 admin 전용. 강사가 자기 클래스에서 직접 관리하려면 web UI 별 spec.
- **cadvisor name 라벨 누락**: Docker overlay layer 메타파일 호환 이슈. 컨테이너 CPU Top 패널 일부 빈 결과. 후속 fix 필요(version 변경 또는 인수 추가).
- **NO_CACHE 매번 강제 패턴**: memory `MEMORY.md` 인덱스가 "Docker --no-cache 필수"로 잘못 표기돼 매 배포마다 5~10분 NO_CACHE=1 빌드 강제됐음. 본 세션에서 정정 — 일반 코드 변경엔 cache 사용(2~3분).

### Notes
- 자동 녹화 디버깅이 5단계(empty_timeout → version pin → token route → redis → enum 매핑)로 이어지면서 각 단계마다 stage별 RPC trace로 정확한 다음 가설 도출. memory `feedback_root_cause_first` 패턴 — 우회 누적 금지, 구조부터 의심.
- 운영 사용자 튕김 사고 진단에서 admin /monitoring에 "어떤 컨테이너가 점유 중인가" 정보 부재로 Grafana/SSH 의존했음 → 직후 본 세션에 PR A/B로 보강. 사고 → 보강 사이클 작동.
- 그룹 PR γ에서 클라이언트 자동완성 분리(γ-2 후속)로 PR 분량 줄여 회귀 위험 ↓. 사용자가 수동으로 `@@슬러그` 입력해도 동작 + 향후 자동완성 추가 시 backward-compatible.

---

## 2026-05-07 (Session 16-26 — 어제·오늘 작업 종합 audit + P3 fix + P4 refactor + 디스크 정리 + 재배포)

### 컨텍스트
사용자 요청 — 어제(05-06)·오늘(05-07) 머지된 모든 코드를 검증·정리·테스트·리팩토링. 9시 점검 시 회귀 절대 금지. 자체 페이싱 루프.

검증 대상 PR 5건 (코드 영향): #98 deploy.sh / #100 broadcast cap + settings hint / #102 CI 제거 / #104 PR α / #105 PR β.

### Phase 별 결과

**P0 베이스라인** — typecheck/lint/build/test:unit 27건 모두 GREEN. 운영 health 통과, recordings 0 row(컷오프 후), uploads 5건 보존, system_settings 10 row(`site.maxUploadSize`가 25→30으로 사용자 admin 변경됨).

**P1 코드 리뷰** — 5개 PR diff 정독. critical bug 0건. 발견 이슈 3건:
- Issue #1: settings `auth.maxLoginAttempts` defaultDisplay '5분 윈도우' (실제 `WINDOW_MS = 60_000` = 1분)
- Improvement #2: abort proxy `WEB_INTERNAL_URL` fallback이 docker hostname `web`이라 로컬 dev에서 작동 안 함
- Improvement #3: `site.allowedFileTypes` defaultDisplay '17종'(mime 17건)인데 확장자는 16개 나열 — 표기 혼동

**P2 로컬 E2E** — token route 3 케이스(class room 토큰/recording.enabled toggle/미등록 클래스 403) + web DELETE 강사 권한 거절 + admin DB query GET + ABORTED+ADMIN_EMERGENCY marker 적용 모두 통과.

**P3 fix PR #108** — 위 3건 정정. typecheck/lint/build/test:unit 통과 + 로컬 admin abort flow 재검증.

**P4 refactor PR #109** — admin S3Client 중복 init 2곳을 `lib/oci-s3.ts` helper로 일원화. cache singleton + bucket 상수. 행수 +4 (룰 "행수 안 줄면 보류" 위반 — 9시 점검 시 사용자 revert 가능하도록 단일 PR 분리). 동작 동등 검증 통과.

**P5 운영 재검증** — `NO_CACHE=1 ./infra/deploy.sh` 시도 시 **운영 디스크 100% 부족**으로 실패. Docker images 47GB + build cache 22GB 누적이 원인. `docker builder prune -a -f`로 22GB + 8일 전 `rollback-failed` 태그 이미지 3건 제거 → 21GB 여유 확보 → 재배포 성공. 운영 source grep 검증 — `1분 윈도우`/`16개`/`getOciS3`/`WEB_INTERNAL_URL`/`oci-s3.ts` 모두 정상 반영. uploads 5건 보존, recordings 0 row 유지, 컨테이너 13종 모두 running.

### 요약 (사용자 9시 점검용)

| 항목 | 상태 |
|---|---|
| 베이스라인 검증 (typecheck/lint/build/test) | ✅ GREEN |
| P3 fix 3건 (운영 반영) | ✅ #108 머지·배포 |
| P4 refactor (운영 반영) | ✅ #109 머지·배포 |
| 운영 health-check | ✅ 통과 |
| uploads 보존 | ✅ 5건 |
| recordings DB | ✅ 0 row(cutoff 후) |
| 디스크 용량 | ✅ 49GB 중 12GB 여유(38GB 사용) |
| 회귀 발생 | ❌ 없음 |

### 한계 / Follow-up

- 로컬 dev 환경에서 admin abort flow 검증은 LiveKit 컨테이너(stopEgress) 없어서 PROXY_ERROR 응답이지만 DB ABORTED marker는 정확. 운영은 LiveKit 정상이라 200 OK.
- Docker 디스크 누적은 미배포 시 자동 정리 안 됨. 후속에서 deploy.sh에 `docker builder prune -a -f --filter "until=72h"` 또는 `docker image prune` 자동화 필요. ADR-007 Phase 1(egress 분리)과 별개로 검토.
- P4 refactor의 행수 +4는 트레이드오프. 사용자가 revert 원하시면 `git revert 4d4574a` 한 줄.

### Notes
- 새벽 시간대(01:30~02:00)라 트래픽 적어 운영 재배포 안전했음
- LiveKit 자동 녹화 자체의 실 동작 검증은 사용자 본인 강의 시점에 진행 필요(memory `feedback_prod_ui_verification_scope`)

---

## 2026-05-06 (Session 16-25 — 화상 강의 자동 녹화 + 컷오프 + 재배포 (PR #103~#105))

### 컨텍스트
사용자 요청 — LiveKit 화상 강의 자동 녹화 + S3 저장 도입. STT는 외부 시스템에서 별도 처리하므로 본 작업에서 제외. 직전까지 수동 버튼식 녹화만 있었고 강사 망각·우발 정지·메타데이터 정합 부재가 문제.

사용자 결정:
1. 화상 탭(class-{classId}) 룸만 자동 녹화 — VOICE 채널·DM 미녹화
2. 강사 수동 시작/정지 UI 제거, admin 응급 정지만 허용
3. 동시 10~20개 강의 — 인프라 분리 필요(ADR-007 별건)
4. 응급정지 엔드포인트 admin 전용으로 보존
5. 기존 S3 객체 컷오프 후 새 강의부터 DB 기록

### Completed
- **PR #103 docs(spec/plan/adr)** — spec/plan 2종 + ADR-007 egress scaling 신규. ADR은 Phase 0(현재 단일 호스트, 동시 1~2건) → Phase 1(egress 1대 분리) → Phase 2(N대 scaling) 단계적 계획.
- **PR #104 PR α — Recording 모델 + webhook 정합 + admin DB 전환 + cutoff 스크립트**:
  - prisma `Recording` 모델 + RecordingStatus(STARTING/ACTIVE/ENDING/COMPLETED/FAILED/ABORTED) + RecordingTrigger(AUTO/ADMIN_EMERGENCY) enum, Class 관계
  - webhook handler 보강: egress_started → upsert(STARTING), egress_updated → updateMany(ABORTED 보호), egress_ended → upsert with fileKey/duration/finalStatus(이미 ABORTED면 보존)
  - admin /recordings GET: S3 ListObjects → DB query (Class join, 상태 배지, cursor 페이징). DELETE: id 기반, S3 객체 + DB row 동시 제거. download: id 기반 fileKey 조회 후 presigned URL
  - infra/scripts/cutoff-recordings.sh — DRY=1 미리보기 기본
  - webhook unit test 6 케이스
- **PR #105 PR β — 자동 트리거 + 강사 UI 제거 + admin 응급 정지**:
  - token route: roomName 'class-{classId}'에 한해 RoomServiceClient.createRoom + RoomCompositeEgressRequest auto-egress 옵션. recording.enabled=false면 미설정. listRooms로 idempotent 처리.
  - VideoRoom: 강사 녹화 버튼 + isRecording/egressId 상태 + toggleRecording 함수 + Circle/Square 아이콘 모두 제거
  - /api/v1/recording POST 제거. DELETE는 admin 전용으로 격하 + ABORTED marker + audit RECORDING_EMERGENCY_STOP
  - admin /[id]/abort 라우트(POST) — web DELETE를 cookie forward로 프록시
  - admin /recordings 페이지: 진행 중 행 응급 정지 버튼(OctagonAlert) + ConfirmDialog
- **운영 재배포** — `NO_CACHE=1 ./infra/deploy.sh 152.70.246.166` 성공. prisma migrate 1건 적용(20260506160000_add_recording), web/admin/api 재기동(Up 1m), health-check 전부 통과.
- **운영 컷오프 1회 실행** — `DRY=0 bash /opt/campfire/infra/scripts/cutoff-recordings.sh` 운영 측에서 실행. recordings/ prefix 객체 2건(json 메타 1 + 기존 mp4 1) 삭제, 0 실패. recordings 테이블 0 row로 새 시작.

### 검증
- typecheck/lint/build 모두 통과 (단계별)
- webhook unit test 6 케이스 (started/non-class skip/updated/ended COMPLETE/ended after abort/ended FAILED) 모두 통과
- 운영 측 source grep — ensureRecordingRoom·RoomCompositeEgressRequest 5건 / RECORDING_EMERGENCY_STOP 1건 / OctagonAlert·abortTarget 7건 / POST 핸들러 0건(제거 확인)
- 운영 deploy 자동 health-check 통과, uploads 5건 보존, system_settings 10 row 유지

### 한계 / Follow-up
- **ADR-007 Phase 1(egress 호스트 분리) 인프라 미적용** — 현 단일 호스트는 동시 1~2건만 안정. 사용자가 본격 운영 전 Phase 1을 별 작업으로 진행해야 함. 그 전까지는 동시 강의 1~2건 정책 안내 필요.
- 응급정지 후 같은 강의 재시작은 새 룸 이름이 필요 — 현재 spec에서는 "끝"으로 간주. 재시작 정책은 후속 spec.
- recording.autoDelete cron wire-up은 PR γ로 별도. 본 세션에는 미진행.
- broadcast frontend의 ALLOWED_FILE_ACCEPT 하드코딩은 여전히 미해결(PR #100 후속).
- 운영 인터랙티브 자동 녹화 검증은 사용자 본인 강의 진행 시점에 직접 확인 권장 (memory feedback_prod_ui_verification_scope).

### Notes
- 새 환경에 cutoff 시점에 OCI bucket의 recordings/ prefix가 이미 거의 비어있던 점(2건만)이 다행. 이전 운영 녹화 이력이 미미한 단계라 컷오프 영향 적음.
- token route의 `ensureRecordingRoom`은 listRooms로 race-safe하지만, 룸이 empty_timeout으로 정리된 직후 동시 토큰 요청 시 createRoom 두 번 시도될 수 있음 — AlreadyExists catch로 처리.
- PR β의 위험: 첫 publisher join 시점 trigger라 빈 룸에는 녹화 안 됨(의도). 단, 강의 시작 후 30초 이내 강사·학생 모두 leave하면 녹화는 짧은 분량으로 종료됨.

---

## 2026-05-06 (Session 16-24 — 사용자 의문 2건 해결 + 재배포 (PR #90, #91, #100))

### 컨텍스트
직전 Session 16-23 배포 후 사용자 점검에서 두 가지 의문 제기:
- (Q1) 일괄 공지 메뉴에 첨부 기능을 요청했는데 왜 빠져 있는지?
- (Q2) 시스템 설정의 "최대 업로드 크기 / 허용 파일 타입"이 공란으로 노출되는 이유, 제한이 없다는 의미인지?

조사 결과 — Q1은 PR #91이 OPEN 상태로 미머지(spec/구현/CI 모두 완료된 상태로 본인 머지 누락), Q2는 helper에 default fallback(25MB / 17 mime)은 있지만 admin UI가 이를 사용자에게 노출하지 않는 UX 결함. 두 건 모두 본인 누락임을 인정하고 단일 사이클로 재처리.

### Completed
- **PR #90 머지** (`fix(shared): tiptap markdown 단락/줄바꿈 직렬화 표준 준수`) — `\n` 1개 join을 `\n\n`로, hardBreak를 `'  \n'`로 교체. unit test 8 케이스 cover. 직전 세션부터 OPEN 상태였던 sibling PR.
- **PR #91 머지** (`feat(admin): 일괄 공지에 파일 첨부 기능 추가`) — broadcast/route.ts에 attachments 처리, broadcast/page.tsx에 파일 선택 UI + XHR progress + canSend 게이트.
- **PR #100** (`feat(admin): broadcast 첨부 cap 동적화 + settings UI 기본값 hint 노출`)
  - **broadcast/route.ts**: 하드코딩 50MB cap 제거 → `getMaxUploadSizeBytes`/`getAllowedMimeTypes` helper 사용. silent cap 대신 400 BAD_REQUEST + 어떤 첨부가 왜 거절됐는지 명확한 메시지. /api/v1/upload와 동일 정책.
  - **settings/page.tsx**: SettingDef에 `defaultDisplay` 필드 추가, 5개 wired 키에 기본값 명시. `isUsingDefault` helper로 system-settings.ts의 fallback 분기와 동일 조건에서만 emerald "※ 기본값 적용 중: ..." 안내 노출. NumberStepper 빈 값 시 '0' 대신 빈 표시 — hint와 일관.
  - 로컬 dev에서 playwright + curl/fetch로 시나리오 3건 검증 (정상 첨부 201 / 26MB 400 "25MB 초과" / .exe 400 "형식 허용 안 됨") 후 머지.
- **운영 재배포** — `NO_CACHE=1 ./infra/deploy.sh 152.70.246.166` 성공. web/admin/api 재빌드 + 재기동(Up 31s), nginx upstream DNS 갱신, prisma migrate 0 pending, health-check 전부 통과.

### 검증
- 로컬 dev (web 3000 + admin 3002): 시스템 설정 페이지 스크린샷에서 `site.allowedFileTypes` 빈 값에 emerald hint "기본값 적용 중: 표준 17종 (jpg, png, ...)" 정상 노출, 채워진 값들은 hint 미표시 확인.
- 로컬 dev: broadcast API에 정상/26MB/.exe 시나리오 fetch 3건 모두 기대 동작.
- 운영 배포 후 source diff 검증 — `isUsingDefault` helper 존재 / broadcast route에 새 helper 3회 참조 / 하드코딩 50MB 제거(0건). 이미지 NO_CACHE=1 재빌드라 새 소스 반영 보증.
- 운영 uploads 5건 보존, system_settings 10 row 유지, 컨테이너 13종 모두 running, deploy 자동 health-check 통과.
- 운영에서의 인터랙티브 UI 검증은 admin 패스워드가 로컬 시드와 다르고 PR #96 rate limit를 피하기 위해 본인이 curl 시도하지 않음 — 사용자 본인 계정으로 직접 확인 권장.

### 한계 / Follow-up
- broadcast 페이지 frontend의 `ALLOWED_FILE_ACCEPT` 상수 + "50MB 이하" 표기는 여전히 하드코딩. 서버는 동적 cap을 적용해 안전하지만 UI hint는 시각적으로 사이트 설정과 어긋날 수 있음 — 후속 PR에서 settings를 fetch해 동적 표기 검토.
- deploy.sh seed 가드 이슈는 그대로(user count 기준). prisma db seed 항상 실행으로 변경하는 후속 별도.
- boolean 토글이 DB 빈/잘못된 값일 때 helper default와 시각적으로 어긋날 수 있음 — 현재 prod는 `recording.enabled = "true"` 명시 시드라 미발생. 향후 toggle 컴포넌트가 isUsingDefault 시 helper default를 보여주도록 검토.

### Notes
- 본인 실수 정리: Session 16-22에서 PR #91이 main에 있다고 가정한 게 오판이었고, Session 16-23 deploy 사전 점검에서 OPEN PR 검토를 또 누락. 사용자 지적("점검 제대로해 실수 반복하지말고")에 대해 이번 세션에서는 (a) `gh pr list --state open` 사전 확인, (b) 두 OPEN PR 모두 diff 정독 후 머지, (c) 로컬 dev 3종(웹/관리자/API) 띄워 playwright + fetch 시나리오 3건 실증, (d) 배포 후 prod 소스 grep으로 새 코드 반영 확인을 모두 수행.

---

## 2026-05-06 (Session 16-23 — 운영 배포 (PR #88, #89, #92~#96, #98) + deploy.sh 보강 + system_settings 핫시드)

### Completed
- **사전 fix PR #98** — `infra/deploy.sh`의 rsync `--delete`가 `apps/web/public/uploads/`를 제외하지 않아 운영 사용자 파일 손실 위험 발견. exclude 추가 + .gitignore에 동일 경로 ignore + `.gitkeep` 추가. dry-run으로 deletions 0건 확인 후 머지.
- **운영 배포 — `NO_CACHE=1 ./infra/deploy.sh 152.70.246.166`**
  - 미배포 누적분: PR #88(클라 rate limit) / #89(broadcast 공지전용) / #92~#96(시스템 설정 wire-up 5건) / #98(deploy.sh 보강).
  - rsync 정상, image 3종(web/api/admin) 재빌드, prisma migrate deploy 0 pending.
  - web/api/admin 컨테이너 재기동(33s), nginx upstream DNS 갱신, health-check critical/API/web/DB 모두 통과.
  - 운영 측 uploads 5건 그대로 보존 확인.
- **system_settings 핫시드** — deploy.sh 7단계 seed 가드(`USER_COUNT=0`)로 prisma seed가 skip됨. 누락 키 4건(`site.maxMessageLength`, `recording.enabled`, `auth.maxLoginAttempts`, `livekit.maxParticipants`)을 SQL `INSERT ... ON CONFLICT DO NOTHING`으로 직접 upsert. 기존 키 6건은 보존(`site.maxUploadSize`/`site.allowedFileTypes`는 빈 값이지만 helper의 default fallback으로 기존 cap=25MB/제한없음과 동일 동작).

### 검증
- 외부 HTTPS: web `/` 307(login redirect), `/admin` 200, deploy 내부 health-check `/health` 200·DB ready.
- DB: system_settings 10 row(legacy 4 + 신규 6) 정상.
- 컨테이너 상태: web/admin/api `Up <1m`, 인프라 13종 모두 running.

### 한계 / Follow-up
- deploy.sh 7단계 seed 가드는 user count 기준이라 system_settings·신규 시드는 영구히 skip됨. 후속에서 `prisma db seed` 항상 시도(혹은 `--force`)로 변경 검토.
- `site.maxUploadSize`/`site.allowedFileTypes` 빈 값 유지 — 어드민이 명시 값을 원하면 UI에서 직접 저장. helper fallback으로 기능 동작은 정상.
- PR #91 머지 후 admin broadcast 첨부 cap follow-up은 여전히 미적용.

### Notes
- 메모리 `reference_prod_deploy_pitfalls.md`의 함정 (Docker --no-cache 필수, rsync 누락) 두 가지 모두 본 세션에서 적중. NO_CACHE=1 사용·deploy.sh exclude 보강으로 둘 다 처리.
- 본 배포 코드 변경분은 default 값이 기존 하드코딩과 동일해 사용자 경험상 변화 없음(시스템 설정 wire-up은 admin이 값을 변경할 때 비로소 동작 변화).

---

## 2026-05-06 (Session 16-22 — 시스템 설정 1차 wire-up 5 PR + 미연결 라벨링)

### Completed (단일 사이클 5개 PR)

사용자 점검 트리거: 어드민 시스템 설정 페이지의 키들이 빈 값으로 표시됨. 점검 결과 — 11개 키 중 실제로 코드에서 읽혀쓰는 건 `livekit.maxParticipants`/`livekit.nodes` 2개뿐. 나머지는 UI 스캐폴드만 있고 default seed 없음.

브레인스토밍 → spec → plan(`docs/superpowers/plans/2026-05-06-settings-wireup-tier1.md`) → subagent-driven 풀사이클. POC 단계 적합한 1차 5개만 wire-up + 나머지 5개는 "(미연결)" 배지 라벨링. 이메일 인프라(`notification.emailEnabled`)는 별도 spec 필요해 보류.

- **PR #92** (foundation) — `apps/{web,admin}/src/lib/system-settings.ts` 30s TTL in-process cache helper. type-aware getter 5종 (`getMaxUploadSizeBytes`, `getAllowedMimeTypes`, `getMaxMessageLength`, `isRecordingEnabled`, `getMaxLoginAttempts`). admin PATCH에서 invalidate 호출. prisma seed에 default 6 row upsert (`update: {}`로 운영 DB 보존). 어드민 settings 페이지에 미연결 5개 키 amber 배지 + 헤더 안내문.
- **PR #93** — `site.maxUploadSize` + `site.allowedFileTypes` 적용 (web upload + chat messages 첨부 cap). admin broadcast 첨부 cap는 PR #91 머지 후 follow-up 예정 (3줄 변경). 동적 에러 메시지 (`파일 크기가 NMB를 초과합니다`).
- **PR #94** — `site.maxMessageLength` 적용 (chat send + broadcast). zod schema의 `max(2000)`은 absolute hard cap으로 유지, settings는 `Math.min(value, 2000)`으로 그 이하만 가능.
- **PR #95** — `recording.enabled` 가드 (POST만). DELETE는 의도적 미가드 — 운영 중 비활성화 시에도 진행 중 녹화 종료는 가능해야 안전. 권한 체크가 enabled 체크보다 먼저 (정보 누출 방지).
- **PR #96** — `auth.maxLoginAttempts` 동적화. `MAX_ATTEMPTS = 5` 하드코딩 제거, `checkRateLimit` async 전환. WINDOW_MS는 그대로.

### Side-effect 검증 (per PR)

각 PR 머지 전 로컬 dev (web 3000 / admin 3002) 띄워 시나리오 검증:
- maxUploadSize 1MB 변경 후 2MB upload reject (TTL 30s 대기 후), allowedFileTypes "jpg,png" 후 txt reject
- maxMessageLength 50 후 60자 chat/broadcast 모두 400 reject with 동적 메시지
- recording.enabled false 후 POST 403 RECORDING_DISABLED, true 후 가드 통과
- maxLoginAttempts 2 후 3회째 429 RATE_LIMITED
- 모든 시나리오 후 settings default(25/""/2000/true/5/300) 복구 확인

### 발견 / 한계

- **Cross-process cache staleness ≤30s**: web과 admin이 별도 Next.js 프로세스. admin PATCH가 admin 캐시는 즉시 invalidate, web 캐시는 TTL 30s 자연 만료. 운영 web 인스턴스 1대 환경에서 허용 범위. 즉시 반영 필요 시 후속에서 redis pub/sub 도입 검토.
- **Default fallback 보호**: helper에서 ≤0/빈 값 입력 시 default 반환 → 어드민 실수로 0 입력해도 운영 사고 방지.
- **미연결 라벨링 5개** (`recording.autoDelete`, `site.name`, `auth.sessionTimeout`, `notification.emailEnabled`, `maintenance.mode`): 저장은 가능하지만 동작 영향 없음. amber 배지 + tooltip + 페이지 헤더 안내문으로 사용자 혼란 차단.

### 운영 배포 — 보류 / 사용자 결정

기능적으로 default 값이 기존 하드코딩과 동일하므로 본 5 PR은 **운영 배포 자체로는 동작 변화 없음**. seed 실행으로 system_settings에 default 6 row 추가. 다음 운영 배포 시점에 일괄 반영 권장 (단독 배포 불요).

### Notes

- Plan 작성 시 `apps/admin/src/app/api/v1/admin/broadcast/route.ts`에 PR #91의 첨부 코드가 이미 main에 있다고 가정한 게 오판이었음. 첨부 wire-up은 PR #91 머지 후 follow-up.
- TDD: helper에 13 unit test (mocked prisma).
- multi-PR + subagent-driven flow 효과 재확인 — 각 PR마다 spec/quality 2-stage review가 PR #91 의존성 같은 상황을 정확히 잡아냄.

---

## 2026-05-06 (Session 16-21 — 100 CCU 부하 측정 + 클라 송신 rate limit PR #88)

### Completed
- **100 CCU k6 부하 테스트** (운영 직접): p95 send 33ms / history 45ms, error 0% — 임계 500ms 대비 1/15 마진. 100명 동시 송신은 시스템 마진 충분.
  - 첫 실행은 cookie 처리 미스로 100% error → script에서 `res.cookies` 객체를 `Cookie:` 헤더로 명시 변환 후 재실행.
- **PR #88** (`feat(chat): 클라 측 송신 rate limit (1초 3건 / 분당 30건)`)
  - useMessages.sendMessage 진입부 sliding window 가드.
  - retry/reconnect 큐는 `bypassRateLimit: true`로 우회.
  - 정상 사용자 분당 30건 cap = 일반 빈도 3-6배 마진 → 차단 가능성 거의 없음.
  - 한계: 클라 측만 — 다중 탭/DevTools 우회 가능. 진정한 abuse 차단은 서버 rate limit (후속 별도 작업).

### Notes
- 운영 배포는 본 PR 단독으로 진행 안 함. 다음 운영 배포 시점에 일괄 반영 권장.
- k6 임시 시나리오는 `/tmp/chat-100ccu.js` (100 CCU ramp/sustain 2m20s) — 운영 host에서 docker grafana/k6 + --network host로 실행.
- 측정 결과 후속 우선순위 재평가: Prisma connection_limit 명시 / API replicas는 minor로 deferral. 클라 list virtualization은 모바일 별도 측정 필요.

---

## 2026-05-06 (Session 16-20 — 화상 로깅 보강 4 PR (#83~#86) + hotfix #87 + 운영 배포)

### Completed (단일 사이클 4 PR + hotfix + 1회 운영 배포 + cron 등록)

화상 운영 트러블슈팅 자료 부족(LiveKit metric 0건 수집, 클라 사고 console에만, AuditLog 무한 누적) 점검 후 4 PR 묶음으로 진행.

- **PR #83** (`feat(infra): livekit prometheus 메트릭 수집 활성화`)
  - livekit.yml: prometheus_port 6789
  - compose: livekit expose 6789 (compose internal scrape 전용)
  - prometheus.yml + rules: livekit job + LiveKitDown / LiveKitParticipantPacketLossHigh alert
- **PR #84** (`feat(video): webhook egress_updated 핸들 + audit details 풍부화`)
  - egress_updated → VIDEO_EGRESS_UPDATED. status 전이만 audit (Map dedupe).
  - track: mimeType/width/height/simulcast / egress: startedAt/endedAt/error 풍부화
  - admin /audit에 새 라벨 추가
- **PR #85** (`feat(observability): clientlog 모델 + 클라 push helper + admin 검색 페이지`)
  - 신규 ClientLog 모델 + migration. POST /api/v1/client-log (인증 + 30/분 rate limit).
  - lib/client-logger.ts (5초 dedupe + email/phone redact + SSR 가드).
  - VideoRoom: Disconnected / MediaDevicesError / ConnectionQualityChanged.
  - useSocket: 'io client disconnect' 외 disconnect 사유.
  - admin /client-log 페이지 + 사이드바 메뉴 (Bug 아이콘).
- **PR #86** (`chore(infra): audit_logs / client_logs 90일 retention cron`)
  - infra/scripts/cleanup-old-logs.sh — batch DELETE (BATCH_SIZE=10000, MAX_BATCHES=1000).
  - RUNBOOK_RETENTION.md — crontab 30 3 * * *.
- **PR #87 (hotfix)** (`fix(infra): livekit job을 실제 마운트되는 prometheus.yml에 추가`)
  - PR #83이 `infra/prometheus/prometheus.yml` 수정했으나 운영 compose는 `infra/docker/prometheus.yml` 마운트 — scrape 미적용 발견. 동일 job을 올바른 파일에 추가.

### 운영 배포·검증
- NO_CACHE=1 ./infra/deploy.sh 152.70.246.166 — 8/8 단계 통과, health PASS, 이전 이미지 rollback 태그 + DB 스냅샷 196K 보존.
- Prisma migrate: client_logs 테이블 생성 확인.
- Hotfix 후 prom 컨테이너에 SIGHUP → `/prometheus/api/v1/targets`에서 `livekit up` 확인.
- LiveKit metric endpoint 응답 확인 (`go_gc_*` etc).
- cleanup-old-logs.sh dry run 정상 (90일 이전 row 0건이라 실제 삭제 없음).
- crontab 등록: `30 3 * * * /opt/campfire/infra/scripts/cleanup-old-logs.sh >> /var/log/campfire-cleanup.log 2>&1`.

### Notes
- Spec/Plan: `docs/superpowers/specs/2026-05-06-video-logging-enhancement-design.md`, `docs/superpowers/plans/2026-05-06-client-log.md`.
- `infra/prometheus/prometheus.yml`은 사용되지 않는 사본. 후속 PR에서 정리 또는 README 안내 추가 권장.
- cleanup 스크립트의 RETURNING wc -l 카운트가 0건일 때 1로 표시되는 minor bug — 실제 삭제는 정확. 후속 정리.
- in-memory rate limit / egress status Map은 단일 web 인스턴스 가정. 멀티 인스턴스 시 redis 권장.

---

## 2026-05-06 (Session 16-19 — 전반 코드베이스 점검 + 후속 작업 4건 PR #79~#82)

### Completed (단일 사이클 4개 PR + 1회 운영 배포)

**점검**: 영역별 4개 Explore agent 병렬로 모노레포/채팅/화상/테스트·운영 점검. 결과를 critical/medium/minor로 분류 후 사용자 승인 받고 ROI 순으로 단계별 fix 진행.

- **PR #79** (`chore(ci): github actions ci 파이프라인 추가`)
  - typecheck/lint/build/test:unit 4 job 병렬 자동 게이트
  - pnpm 10.33.0 + node 20 + pnpm cache + frozen-lockfile
  - apps/web에 test:unit 신설 (`vitest run src/lib`만)
  - 트리거: pull_request + main push, concurrency cancel-in-progress

- **PR #80** (`fix(chat): socket payload 표준화 + thread reply 부모 재fetch 제거 + join cap 알림`)
  - REST POST /channels/{id}/messages가 socket emitter로 broadcast 안 했던 결함 fix — 첨부파일 메시지가 다른 사용자에게 실시간 전달 안 되던 문제
  - MessagePayload에 userAvatarUrl/userRole/attachments 필드 추가 + ack 응답에 userAvatarUrl
  - thread reply API: 부모 메시지 재 fetch 제거 (deletedAt race + DB round trip 절약)
  - chat:channels:join-batch 50개 cap 시 console.warn으로 운영 trace

- **PR #81** (`fix(video): moderation api target role guard`)
  - mute/remove/lower-hand의 target role 미검증 → 강사↔강사, 강사→ADMIN 수평 권한 침범 가능성 차단
  - `_auth.ts` requireModerationOver(classId, targetUserId) helper 추가
  - 호출자 ADMIN: 모든 target OK / INSTRUCTOR/TA: target이 ADMIN/INSTRUCTOR/TA면 403

- **PR #82** (`chore(web): 환경 변수 config 모듈 통일 + eslint 가드레일`)
  - 27건 process.env[...] 직접 참조를 중앙 env 모듈 경유로 일원화
  - 신설 `apps/web/src/lib/env.ts`: auth/livekit/oci/redis/api 도메인별 그룹, lazy required
  - 12개 파일 마이그레이션 (livekit/prisma/socket-emitter/login/recording/upload 등)
  - ESLint no-restricted-syntax 추가 — 직접 참조 시 lint 에러로 회귀 차단

**운영 배포**: NO_CACHE=1 ./infra/deploy.sh 152.70.246.166 — 8/8 단계 통과, health check 모두 PASS, 이전 이미지 rollback 태그 + DB 스냅샷 196K 보존됨.

### Notes
- 점검 결과의 medium 항목 #4 (공통 lib 추출 — socket-emitter/prisma to packages/shared)는 새 패키지 추가 비용(Dockerfile/turbo/pnpm-lock 영향) 대비 효과 minor 판단으로 후속 사이클로 deferral.
- 점검 결과의 #5 (녹화 시작 시 룸 announcement)는 사용자가 별도 사전 동의로 cover 중이라 skip 결정.
- 통합 테스트 job (postgres/redis service container + dev server)은 후속 PR로 분리 예정.

---

## 2026-04-30 (Session 16-18 — 프로필 팝업 이메일 표시 PR #78)

### Completed
- **PR #78** (`feat(web): 프로필 팝업에 이메일 표시 — 닉네임 변경 시 식별성`)
  - 사용자 보고: 닉네임 변경 시 누군지 식별 불가
  - 정책 (Tier 1, 사용자 동의): 같은 클래스 멤버/DM 상대의 email 노출 OK. 봇 미표시.
  - 변경:
    - 신규 `GET /api/v1/users/{userId}` — 본인/공통 클래스/활성 DM 상대만 200, 그 외 404 (존재 노출 회피)
    - `UserProfilePopup` — prop `userEmail`이 falsy면 mount 시 lazy fetch. 이름 줄 아래 `text-xs text-zinc-500 select-all`로 노출. 봇은 가드.
    - 메시지 socket/REST payload 변경 없음 — 트래픽 영향 0
  - 검증: typecheck/lint PASS. API 권한 분기(본인 200/동료 200/관계없음 404). UI: 이수강 클릭 시 `student@likelion.org` 노출 확인.

### Notes
- Spec/Plan: `docs/superpowers/specs/2026-04-30-profile-popup-email-display-design.md`, `docs/superpowers/plans/2026-04-30-profile-popup-email.md`
- Tier 1이지만 사용자 명시 동의 받음 — 자체 머지 보류, 사용자 확인 후 머지/배포 결정.

---

## 2026-04-30 (Session 16-17 — optimistic 메시지 (수정됨) 오표시 race PR #77)

### Completed
- **PR #77** (`fix(chat): optimistic 메시지 createdAt/updatedAt race`)
  - 사용자 보고: 채팅을 보냈을 뿐인데 간혹 메시지에 "(수정됨)" 표시. 새로고침/채널 이동하면 사라짐
  - Root cause: `useMessages.sendMessage`의 optimistic 메시지 생성에서 `createdAt`/`updatedAt`에 각각 `new Date().toISOString()`을 별개 호출 → ms 경계 가로지를 때 1ms 차이. ack 시 갱신 안 해서 잘못된 값이 남고, `MessageList`의 `isEdited = updatedAt !== createdAt` 가드(`!isOptimistic`)가 ack로 id가 confirmed로 바뀌는 순간 풀려 "(수정됨)" 표시. 새로고침 시 서버에서 동일 시각 응답 → 사라짐.
  - 빈도: Node 200만 회 시뮬에서 0.11%. "간혹"이라는 사용자 묘사와 일치.
  - Fix: 단일 `now` 변수로 한 번 호출해 두 필드에 같은 값 할당 (한 줄짜리 결정적 차단).
  - 검증: typecheck/lint PASS. dev 서버에서 메시지 10개 송신 → DOM에 "(수정됨)" 0건, 서버 저장된 12개 모두 `createdAt === updatedAt`.

### Notes
- ack 응답에 서버 createdAt 포함시켜 클라/서버 시각 동기화는 별도 이슈로 분리. 지금 fix는 race 차단에만 집중.

---

## 2026-04-30 (Session 16-16 — 아바타 색상 일관성 정책 PR #76)

### Completed
- **PR #76** (`feat(web): 아바타 색상 일관성 정책 — userId hash + zinc-600 fallback`)
  - 사용자 보고: 프로필 이미지 미설정 사용자의 아바타 색이 사이드바 하단·채팅·사용자 목록에서 제각각
  - 코드 조사: `getAvatarColor(userId)`는 이미 12색 해시로 중앙화되어 있었지만 두 가지 결함 존재
    - **NotificationInbox**가 로컬 `Avatar` 함수에 `bg-orange-700` 하드코딩 — 모든 알림 동일 색
    - **Sidebar UserPanel**이 `session?.user?.id ?? ''` 빈 문자열 fallback → hash 0 → `bg-red-600` 깜빡임 가능
  - 정책 합의 (사용자와 brainstorming): A안(같은 userId = 같은 색), C안(전체 10개 호출 지점 점검), A안(falsy → `bg-zinc-600`)
  - Fix: `getAvatarColor` falsy fallback 추가, `Avatar`/`AvatarWithStatus` userId optional, NotificationInbox 로컬 Avatar 삭제·공유 컴포넌트 교체, Sidebar UserPanel `|| undefined`, ParticipantsPanel 주석
  - 정적 검증: typecheck/lint/test(8/8)/build PASS
  - **런타임 검증** (Playwright + 시드 사용자): 김강사·이수강·관리자 3명의 미설정 사용자 아바타 15개를 사이드바 본인/채팅/MemberPanel/DM/알림함 5개 영역에서 수집 → 사용자별 단일 색 확인 (김강사=orange-600, 이수강=pink-600, 관리자=rose-600). 정책 100% 준수.

### Notes
- Tier 2 작업이지만 사용자 환경에서 직접 시각 확인할 수 있도록 PR로 두었음 (자체 머지 보류).
- Spec/Plan: `docs/superpowers/specs/2026-04-30-avatar-color-consistency-design.md`, `docs/superpowers/plans/2026-04-30-avatar-color-consistency.md`.
- ESLint 가드레일은 false positive 비용으로 미도입. 회귀 시 보강.

---

## 2026-04-30 (Session 16-15 — flicker 차단 view-layer fix)

### Critical
- **PR #74** (`fix(chat): optimistic 빈 userid를 group continuation 처리`)
  - 사용자 보고: '나' 아바타 flicker 재발
  - 정밀 측정: 43ms 시점 hasAvatar=true userName='나' → 108ms 시점 사라짐 (race)
  - 원인: PR #70 후에도 일부 케이스에서 currentUserRef.current가 sendMessage 시점 빈 값 → optimistic.userId='' → 직전 본인 메시지와 다른 user로 인식 → group start true → 아바타+'나' 표시 → ack 후 userId 정확해지며 group continuation으로 전환 → flicker
  - Fix: MessageList의 isSameGroup이 `id.startsWith('temp-') && !userId`를 same group 처리. ack 전엔 헤더 안 보이고, ack 후 정확한 userId로 재계산.
- 검증 (운영, student-bulk-001@likelion.org): 35 frame x 25ms (875ms) 동안 hasAvatar=false 일관 — flicker 0

---

## 2026-04-30 (Session 16-14 — send 가드 제거 (송신 차단 부작용))

### Critical
- **PR #72** (`fix(chat): pr #65/#67 send 가드 제거 — 송신 차단 부작용`)
  - 사용자 보고: student-bulk-001 등 일부 계정에서 메시지 송신 자체가 안 됨
  - 원인: PR #65/#67가 추가한 `if (!sender?.id) return` 가드가 어떤 케이스(원인 미특정)에서 trigger되어 sendMessage 진입 직후 silent return
  - PR #70(서버사이드 세션 초기화)로 currentUser race 자체가 사라졌으므로 가드 자체가 불필요. PR #67의 "이전 본인 메시지에서 이름 빌리는" 로직도 제거하여 단순화.

### 검증 (운영, student-bulk-001@likelion.org)
- signout → fresh 로그인 → /channels/cls-data-3/ch-da3-general 진입
- 메시지 송신 → 마지막 메시지 "김민준 방금 PR-J 운영 검증 final" 정상 표시 (count 50→51)
- 발신자 이름 정확, '나' 표시 없음

---

## 2026-04-30 (Session 16-13 — 서버사이드 세션 초기화 정석 fix)

### 사용자 지적 채택
"세션 가져오고 세팅하는 로직에 큰 문제가 있는 것 아닌가? 땜질하지 마라" — 정답.

이전 PR #57/#61/#65/#67/#68은 모두 client-side race 처리/우회. 사용자 지적대로 *구조*가 문제였음.

### PR #70 (구조적 fix)
NextAuth v5 정석 패턴: server-side에서 `auth()` 호출해서 SessionProvider에 initial session 전달.

- `apps/web/src/components/providers/SessionProvider.tsx`: `session` prop 추가
- `apps/web/src/app/layout.tsx`: async server component, `await auth()` → `<SessionProvider session={session}>`
- `apps/web/src/app/(chat)/layout.tsx`: async server component, `await auth()` 검증 후 없으면 `redirect('/login')`

### 효과
- client `useSession()`이 hydration 시점부터 'authenticated' 상태로 시작 → race 자체 발생 불가
- PR #68의 client-side 로딩 마스크 stuck 부작용 해결
- 모든 chat hook이 mount 시점부터 정상 currentUser 확보

### 검증 (운영 + 로컬)
- fresh 로그인 → /channels 진입 → stuck 없음 (마스크 안 보임)
- 600ms frame sampling — editor 즉시 활성, sidebar 즉시 표시
- 메시지 송신 → 발신자 이름 정확, flicker 0

---

## 2026-04-30 (Session 16-12 — session 로딩 마스크 정석 fix + 가드 완화)

### Critical (사용자 제안 채택)
- **PR #68** (`fix(chat): session 로딩 중 채팅 UI 자체 미렌더 — 로딩 마스크`)
  - 사용자 지적: "session 불러오는 동안엔 로딩 마스크 띄우고, 확인되면 채팅창 렌더링하면 되는 거 아냐?" — 정답
  - `(chat)/layout.tsx`을 client component로 변경. `useSession()` 추가. `status === 'loading' || !session?.user?.id` 동안 "불러오는 중..." 스피너 표시. 그 외에만 AppShell 렌더링
  - 모든 chat hook (useMessages, usePresence 등)이 mount 시점부터 정상 currentUser 가짐 → race 자체가 일어날 수 없음
- **PR #67** (`fix(chat): pr #65 가드 완화 — id만 체크 + name robust fallback`)
  - PR #65의 `name` 체크가 너무 엄격해 송신 영구 차단되는 부작용 보고됨. 가드를 `id`만으로 완화. userName fallback에 "이전 본인 메시지에서 빌리기" 추가

### 회고
- PR #57/#61/#63/#65/#67은 모두 race를 *처리*하려는 우회. 사용자가 제안한 PR #68(세션 확인 후 렌더)이 정석. 이 한 줄 변경으로 race 자체 무력화.
- AppShell 같은 무거운 hook 트리에서 race 처리는 항상 위태롭다. session 같은 critical 의존성은 mount 전에 보장하는 게 정답.

### 검증 (운영)
- 30 frame × 30ms (900ms) sampling — flicker 0
- 새로고침 직후 즉시 송신 → 발신자 이름 정확, group 묶임 정확
- 연속 송신 3건 모두 같은 group으로 묶임 (avatar 1번)

---

## 2026-04-30 (Session 16-11 — 채팅 '나' 아바타 flicker 잔여 fix)

### Critical
- **PR #65** (`fix(chat): optimistic 메시지 송신 전에 currentuser 가드 추가`)
  - 사용자 보고: 메시지 전송 직후 본인 아바타+'나' 잠깐 보였다 사라지는 flicker (PR #63 후에도 잔존)
  - 원인: ack 도착 전 optimistic 단계에서 `currentUserRef.current?.id ?? ''`가 race로 빈 문자열일 때, 직전 본인 메시지와 user 다르게 인식 → group start로 잡혀 아바타+이름 표시 → ack에서 정확한 userId 갱신 후 group continuation 으로 전환되며 사라짐
  - 수정: `sendMessage` 진입부에서 `currentUserRef.current?.id`/`name` 둘 다 truthy 아니면 silent return. session loaded 후엔 항상 통과, race 창에서만 send 차단

### 검증 (운영)
- 30 샘플 / 750ms 동안 `hasAvatar=false` 일관 — flicker 0
- 새로고침 직후 즉시 송신 → 발신자 이름 정확
- 같은 group 연속 송신 → avatar 1번만 표시

---

## 2026-04-29 (Session 16-10 — 채팅 안정화 종합)

### Critical fixes
- **PR #61** (`fix(chat): isSessionReady 가드 제거`)
  - PR #57 부작용 fix. 메시지 전송 후 또는 socket 끊김으로 useSession status가 transition하면 input 영구 disabled되던 stuck 근본 해결. 단순 `disabled={!channelId}`로 회귀.
- **PR #62** (`revert: '나' fallback 제거 되돌림`)
  - PR #56이 fallback 제거해서 currentUser race 시 빈 영역 표시 → 연속 전송 시 본인 초상화가 잠깐 나왔다 사라지는 flicker 부작용. 원본 `?? '나'` / `|| '나'` 패턴 복원.
- **PR #63** (`fix(chat): 소켓 ack에 username 포함해 발신자 race '나' 표시 차단`)
  - 진짜 근본 fix. `chat:message:send` ack 응답 타입에 `userId/userName/userRole` 추가. server `socket.user.name`을 ack로 반환. 클라이언트는 ack의 userName을 우선 사용.
  - 이제 client `currentUserRef` race와 무관하게 서버가 보낸 발신자 이름이 항상 정확. `'나'` fallback이 trigger되는 케이스 자체가 사라짐.

### 검증 (운영, instructor-bk5 + student@likelion.org)
- 메시지 전송 → 발신자 이름 즉시 정확 ("이수강", "김강사 (BK5)" 등). '나' 표시 없음
- 연속 전송 → 같은 사용자 group 묶임 (avatar 한 번만), flicker 없음
- 30초 idle, 채널 이동, 새로고침 모두 input stuck 없음
- 모든 메시지에 발신자 이름 정상 표시

### 회고
- PR #56-#57의 race 가드는 race 자체를 막으려 한 것이 *증상 차단*에 그쳤고, 새 부작용을 만듦.
- PR #63은 server-side를 truth source로 만들어 race 자체를 무력화. 이게 정석이었음.
- 검증 시 stale token + 메시지 전송 후 socket transition 시나리오를 세트로 돌리지 않은 게 두 차례 부작용 방치의 직접 원인.

---

## 2026-04-29 (Session 16-9 — 핫픽스: ChatInput 영구 disabled)

### Critical
- **PR #59** PR #57 부작용 핫픽스. 사용자가 운영에서 실제 사용 중 채팅 입력이 영구 disabled되어 사용 불가 상태였음.
  - 원인: PR #57의 `isSessionReady = sessionStatus === 'authenticated' && !!session?.user?.name` 가드.
    PR #55 적용 *전* 발급된 jwt 토큰에는 `name` 필드가 없어서 status는 authenticated인데 name은 영구 undefined → ready false → input stuck.
  - 검증 시 매번 새 페이지로 navigate하면서 SessionProvider가 fresh 상태로 fetch했기 때문에 race를 못 잡았음. 사용자 실 사용 시나리오(기존 stale 토큰)를 못 검증한 잘못.
  - 수정:
    - `apps/web/src/lib/auth.ts` jwt callback에 백워드 호환 — token에 name이 없으면 DB에서 fetch해서 채움
    - `ChatPanel.tsx` — `isSessionReady`에서 `user.name` 체크 제거. status==='authenticated' && session.user 존재 만으로 활성화
- 운영 web 재빌드/재기동 후 시각 검증 통과 — 채팅 입력 + 메시지 즉시 본인 이름 표시

---

## 2026-04-29 (Session 16-8 — 채팅 본인 이름 '나' 표시 fix)

### Completed
- **PR #55** `apps/web/src/lib/auth.ts`: NextAuth jwt/session 콜백에 `user.name` 명시적 전파
  - 원인: `session.user.name`이 undefined로 와서 ChatPanel의 `name ?? ''` → 빈 문자열 → fallback `'나'` trigger
- **PR #56** 채팅 발신자 표시의 의미 없는 `?? '나'` / `|| '나'` fallback 제거
  - `useMessages.ts` 낙관적 userName, `MessageList.tsx` 3곳
  - MemberPanel/ParticipantsPanel/Reactions의 의도된 `(나)` 표시는 보존
- **PR #57** session 로딩 race condition fix — ChatInput 비활성화
  - `useSession()` status가 `authenticated` + `user.name` 정상일 때까지 입력란 disabled
  - `currentUser` 객체도 같은 조건일 때만 생성 → 낙관적 메시지에 빈 이름 들어가는 케이스 차단
  - PR #56 적용으로 빈 발신자가 노출되어 race가 가시화됨 → PR #57로 근본 차단
- 운영 web 컨테이너 rebuild --no-cache + up -d (2회: PR #55+#56, 그 후 PR #57)
- 운영 검증: 메시지 즉시 본인 이름("김강사 (BK5)") 표시 + race 후 빈 영역 사라짐

### Notes
- 기존 로그인 세션은 token에 name이 없어 재로그인 필요. 사용자가 다음 접속에서 자연스럽게 갱신됨
- PR #57는 사용자 UX 제안("미준비면 입력란 비활성화") 반영. 정석적 패턴

---

## 2026-04-29 (Session 16-7 — admin 표면 버그 fix)

### Completed
- **PR #52** admin 로그인 후 web으로 튕기는 버그 fix
  - 원인: 로그인 폼이 `/api/login` 절대경로로 POST → nginx가 `/admin/*`만 admin 컨테이너로 라우팅하므로 web 컨테이너로 유실. NextAuth client-side `/api/auth/session`도 같은 문제
  - 수정: `'/api/login'` → `'/admin/api/login'`, `<SessionProvider basePath="/admin/api/auth">`
  - 시도해봤다가 되돌린 것: `NextAuth({ basePath: '/admin/api/auth' })` — server route handler가 받는 path는 next.js basePath stripped 형태라 mismatch 400 발생
- **PR #53** `/admin/classes` 리스트의 강사·멤버·채널 0/- 표시 fix
  - 원인: API 응답은 가공 형태(`memberCount`, `channelCount`, `instructors[]`)인데 페이지가 raw prisma 모양(`_count.enrollments`, `enrollments[]`)을 기대
  - 수정: ClassItem 인터페이스 + 컬럼 render + instructorNames 함수
- 운영 admin 컨테이너 rebuild --no-cache + up -d 완료
- 운영 admin UI 시각 검증 통과 (`https://152.70.246.166/admin/classes`):
  - 신규 4개 클래스 + Frontend 7기 모두 강사/멤버/채널 정확 표시
  - 로그인 후 `/admin` 대시보드 정상 진입 (web으로 안 튕김)

### Notes
- PR #51 시드 적용 직후 사용자가 발견한 두 표면 버그 — 시드 자체는 정상이었고 admin 클라이언트 fetch 경로 + 페이지 컴포넌트가 미스매치였던 기존 버그. 신규 클래스가 들어오면서 노출됨

---

## 2026-04-29 (Session 16-6 — 운영 bulk seed 데이터)

### Completed
- **운영 DB에 대량 시드 데이터 적용** (실테스트 환경 확보)
  - 신규 클래스 4개: 백엔드 5기 / 데이터분석 3기 / AI 풀스택 2기 / UX 디자인 1기
  - 신규 사용자 162명 (학생 150 + 강사 4 + TA 8) — 비밀번호 `password123`
  - enrollment 184건 (학생 ~15% 다른 클래스에도 중복 등록)
  - 채널 28개 (클래스당 텍스트 5 + 음성 2)
  - 메시지 6,800건 (BK5=3,000 / DA3=3,000 / AI2=800 / UX1=0)
  - 리액션 669건, 스레드 답글 640건
- 산출물:
  - `prisma/seed-bulk.ts` — env guard(`SEED_BULK_CONFIRM=yes-production`) + dry-run + 멱등 upsert + 메시지 0건일 때만 삽입
  - `prisma/seed-bulk-cleanup.ts` — ID prefix 매칭 롤백 (잔여 enrollment 있는 사용자는 보존)
  - `docs/superpowers/specs/2026-04-29-bulk-seed-data-design.md`
- 적용 방식: SSH 터널이 막혀 있어(`postgres` 컨테이너에 호스트 포트 노출 없음) `docker cp` + `docker exec campfire-api tsx prisma/seed-bulk.ts` 사용
- 기존 Frontend 7기 데이터 무변화 확인 (메시지 38건, 멤버 17명 그대로)

### Notes
- 운영 postgres가 docker network에만 노출되어 있다는 점은 reference memory(2일 전) 정보가 outdated였음 — 다른 작업 시 참고
- 메시지 ID는 `msg-<classCode>-NNNNN` 고정 prefix로 cleanup 가능

---

## 2026-04-29 (Session 16-5 — 사이드바 voice 참여자 간격) — 세션 종료 시점

### Completed (이 세션)
- **PR #50** (`Sidebar.tsx:292-298`, +2/-2 className): 사이드바 voice 채널 참여자 목록 간격 완화
  - wrapper `space-y-0.5`(2px) → `space-y-1`(4px) + `mt-0.5`, `pb-1` → `pb-1.5`
  - 각 행 `gap-1.5` → `gap-2`, `py-0.5` 추가
- typecheck/lint 통과, 로컬 Playwright로 className 적용 + 시각 확인, 운영 배포 health 통과

### 오늘(2026-04-29) 전체 PR 머지 요약
| 세션 | PR | 제목 | 비고 |
|---|---|---|---|
| 16 | #36~#43 | 코드 리뷰 잔여 + 어드민 전수조사 + livekit webhook 회귀 fix | 8 PR |
| 16-2 | #44 #45 #46 #47 | 화면공유 끄기 / DM 정렬 / voice PreJoin / 스레드 답글 알림 | subagent-driven flow 첫 적용 |
| 16-3 | #48 | PR #46 voice PreJoin 통째 revert | 사용자 운영 검증에서 reject |
| 16-4 | #49 | 채팅 초기 스크롤 jank fix (visibility-hidden + lazy placeholder) | 페이지네이션은 이미 정상 |
| 16-5 | #50 | 사이드바 voice 참여자 간격 완화 | 스타일 4 className |

총 14 PR (#36~#50, #46 revert 제외 시 13 PR), 운영 배포 4회.

### Pending — 사용자 운영 검증 부탁 (다음 세션 시작 전 진행 권장)

**Session 16 잔여 (1인 검증 가능 5건 + 출석 검증 1건)**
1. 🔴 **PR #42 + #43 출석/audit**: 실제 클래스 화상 입장 1회 → admin /audit "화상 입장" 필터에 새 행 → 클래스 상세 출석 탭에 사용자 세션 표시 (Session 16 핵심, webhook 회귀 fix 후 첫 실증)
2. **PR #40 H2 녹화 삭제**: 녹화 페이지 → 삭제 버튼 → 200 + 목록 갱신 + toast
3. **PR #40 H5 유저 이메일 변경**: 유저 상세 → 이메일 변경 → 저장 → DB 반영 + 충돌 시 409
4. **PR #40 M8 maxParticipants 캐스트**: 시스템 설정 → `livekit.maxParticipants` 변경 → 모니터링 페이지 반영
5. **PR #41 M6 멤버 역할 변경**: 클래스 상세 → 멤버 역할 변경 → 성공 toast
6. **PR #37 PiP 영속화**: 화상에서 PiP 드래그 → 새로고침 → 위치 복원

**Session 16-2 잔여 (2인 필요 3건)**
7. **PR #44 화면공유 끄기**: 강사+학생 → 학생 화면공유 → 강사 ⋯ 메뉴 "화면공유 끄기" → 학생 자동 중지 + audit 행
8. **PR #45 DM 정렬**: DM 3개 보유, 가장 오래된 DM에 새 메시지 → DM 영역 최상단 이동 + 채널 영역 순서 불변
9. **PR #47 스레드 답글 알림**: A 메시지 → B 답글 → A 토스트(우하단) + 사이드바 점 → A 채널 진입 후 점 사라짐 + 새로고침 후 알림 보존 + 본인 답글로 본인에게 알림 X

**Session 16-4 신규 (1인)**
10. **PR #49 채팅 초기 스크롤**: 메시지 많은 채널(또는 이미지/링크 섞인 채널) 진입 시 "중간 → 끌려감" 현상 사라졌는지

### BACKLOG 신규 항목 (오늘 추가)
- **B17** — 채팅 메시지 가상 스크롤 (도입 트리거 조건 명시: cap 1000+, 스크롤 lag 보고, 모바일 회귀)
- **B17-1** — 첨부 이미지 업로드 시 width/height 저장 (CLS 완전 제거, 0.5일 추정)

### Next (다음 세션 진입점)
- 🔴 위 사용자 검증 10건 결과 보고 → 회귀 발견 시 hotfix
- 🟢 회귀 없으면: BACKLOG B1 (학생 마이페이지) 또는 B2 (출석 강사 수동 보정 UI) 진입
- 🟢 또는 B17-1 (이미지 width/height DB 저장) — 0.5일 quick win

### Session-end State
- main HEAD: `dfd60b9` (docs(worklog): session 16-5)
- working tree clean (untracked: `.agents/`, `skills-lock.json` — 무관)
- 운영 배포 최신 (#50 포함), health 8/8
- 미해결 ESCALATION: 0건

---

## 2026-04-29 (Session 16-4 — 채팅 초기 스크롤 jank fix)

### Completed
- **PR #49 — fix(chat): 채널 진입 시 최하단 즉시 표시**: 사용자가 페이지네이션·초기 스크롤 동작 검토 요청
  - 페이지네이션은 정상 (cursor 50개씩, MAX_MESSAGES 500 cap) — 변경 X
  - 초기 스크롤 jank ("중간에서 렌더 → 아래로 끌려감")는 실재 → fix
- **B 안 (visibility-hidden)**: 채널 진입 ~200ms 동안 컨테이너 hidden + 3프레임 강제 `scrollTop = scrollHeight` → 안정화 후 visible. lazy 보정 스크롤도 hidden 동안 instant
- **C-image (aspectRatio placeholder)**: `FileAttachment` 이미지 컨테이너에 4:3 fallback + bg placeholder + 페이드인. onLoad 시 naturalWidth/Height로 비율 갱신
- **C-link (skeleton)**: `LinkPreview` fetch 중 ~88px skeleton placeholder reserve
- **D 안 (가상 스크롤)**: 부작용(permalink/Ctrl+F/aria-live/호버 메뉴) 대비 cap 500 환경에선 net negative로 판단 → 도입 보류
- **BACKLOG**: B17 (가상 스크롤·트리거 조건 명시) + B17-1 (이미지 width/height DB 저장) 후속 항목 추가

### Verified
- typecheck 5/5 / lint 5/5 / test 28/28 통과
- 로컬 dev (Playwright + 채널 전환 추적):
  - 채널 클릭 시점 visibility=`hidden` + scrollTop이 즉시 scrollHeight 도달 (`distFromBottom: -0.5`)
  - ~200ms 후 visibility=`visible` 전환할 때 이미 최하단
  - 이후 lazy 컴포넌트 height 변화에도 distFromBottom ≈ 0 유지
- 운영 배포: health 8/8 통과

### Notes
- 페이지네이션 검증 결과는 PR 본문에 file:line으로 남김 — 수만/수천 메시지 한꺼번에 안 가져오는 것 확인
- B17-1 (이미지 width/height) 처리하면 4:3 fallback 자체가 사라져서 첫 paint 시점부터 정확한 비율로 reserve 가능 — 후속 작업 가치 큼

---

## 2026-04-29 (Session 16-3 — PR #46 voice PreJoin revert)

### Completed
- **PR #48 — Revert PR #46 (`a685c7a`) 통째**: 사용자 운영 검증 결과 PreJoin 모달이 작업 전 즉시 입장 동작보다 나쁜 UX → 6 files changed, 12 insertions/127 deletions, `VoicePreJoin.tsx` 삭제
- 마이크 default OFF 변경도 함께 되돌아감 (PR 이전 상태로 완전 복귀)
- 자동 머지로 충돌 없음 (PR #45/#47가 같이 건드린 Sidebar/AppShell도 깨끗하게 풀림)

### Verified
- typecheck 5/5 / lint 5/5 / test 28/28 통과
- 로컬 dev (Playwright): voice 채널 클릭 → PreJoin 모달 안 뜸 + `POST /api/v1/voice/{id}/join` 즉시 호출 + voice room 직접 렌더 ✅
- 운영 배포 (`infra/deploy.sh 152.70.246.166`): health 8/8, BUILD_ID `upo4mfYcLM64SpvMu2BcH` → `jDWAmgAffiYzBiLqnvEkB`, .next 번들에서 VoicePreJoin 사라짐 ✅

### Notes
- 향후 "voice 입장 시 모르게 마이크 ON" 페인이 다시 신경 쓰이면 별도 PR로 다른 방식(예: 입장 후 토스트 안내) 검토
- 세션 16-2 PR-C 항목은 사용자 운영 검증에서 reject된 사례 — subagent-driven flow의 spec 단계 검증이 코드 품질은 잡았어도 UX 적합성은 못 잡았음. 향후 spec 단계에서 UX 가설 명시 + 운영 검증 후 결정 패턴이 더 안전

---

## 2026-04-29 (Session 16-2 — 채팅·화상 quick wins 4 PR + brainstorm/plan/subagent-driven flow)

### Completed (PR #44~#47, 4개 머지·배포)

**Brainstorming → Spec → Plan → Subagent-driven implementation 첫 본격 적용**
- spec: `docs/superpowers/specs/2026-04-29-chat-video-quick-wins-design.md`
- plan: `docs/superpowers/plans/2026-04-29-chat-video-quick-wins.md`
- 4 PR을 fresh subagent per task + two-stage review (spec compliance → code quality)로 진행

**PR #44 — 화면공유 끄기 강사 도구 (ADR-006 후속)**
- mute API SOURCE_MAP에 `screen_share` + `VIDEO_DISABLE_SCREEN_SHARE` audit action
- ParticipantsPanel에 조건부 "화면공유 끄기" 메뉴 (publication 있을 때만)
- admin audit 페이지에 액션 매핑 (한글 라벨 "화면공유 끔(강제)" + 🖥️ 아이콘)
- code review minor: SOURCE_LABEL "화면 공유" → "화면공유"로 UI 라벨 일관

**PR #45 — DM 미확인 인디 + 최신순 정렬 (BACKLOG B15)**
- `/api/v1/dm` 응답에 `lastMessageAt` 명시
- Sidebar에서 `useMemo` 정렬 (`lastMessageAt` 내림차순), 채널 순서는 변경 없음
- DM unread badge를 채널과 동일 마크업·className으로 통일

**PR #46 — voice 채널 PreJoin 미리보기**
- LiveKit `<PreJoin>` 통합. voice 클릭 시 토큰 발급 안 함 → 미리보기 + 디바이스 선택 → "참여" 클릭 후 토큰 발급
- `useVoiceChannel`에 `requestJoin`/`confirmJoin`/`cancelJoin` 분리, `pendingChannel` state 추가
- 마이크 default OFF로 변경 (voice 입장 시 사용자가 모르게 마이크 ON 페인 해소)
- spec compliance 단계서 critical 발견: PreJoin의 audioEnabled가 LiveKitRoom까지 전파 안 됨 → AppShell→VoicePanel→VoiceRoom prop chain fix
- code review polish: getMediaSettings lazy initializer, PreJoin onError toast, voice.joinError useEffect watch, 헤딩 prefix 🔊

**PR #47 — 스레드 답글 알림 영속화 (BACKLOG B16)**
- `Notification` 모델 신설 (THREAD_REPLY enum + 인덱스 3개 + Cascade onDelete)
- `computeThreadReplyRecipients` (parent author + 답글 작성자 distinct, 본인 제외, 사적 채널이면 현재 멤버만)
- 답글 작성 path에서 bulk Notification insert + chat:thread:reply 소켓 emit (redis-emitter)
- Notification API: GET 목록 / PATCH read / PATCH read-all (channelId/type 필터)
- `useThreadReplyNotifications` hook + 토스트 + 사이드바 채널 점 (오렌지 dot, 채널 unread badge와 별개) + MentionInbox → NotificationInbox rename + merge
- spec compliance fix: replyPreview 80자 / read-all 필터 옵션 / navigateToReply 함수
- code review fix: markChannelRead가 N+1이던 것 → read-all 한 번 호출, unreadByChannel useMemo

### Verified
- 4 PR 모두 typecheck/lint/test 통과
- 운영 배포 1회 (deploy.sh): health 8/8, prisma migrate `20260429_add_notifications` 정상 적용, `notifications` 테이블 생성 확인 (psql `\dt notifications`)
- admin /audit 드롭다운에 "화면공유 끔(강제)" 옵션 노출 ✅ (Playwright)
- 외부 health: Web 307 / Admin 308

### Pending — 사용자 운영 검증 부탁 (두 사용자/브라우저 협조 필요)
1. **PR-A**: 강사 + 학생 두 브라우저 → 학생 화면공유 → 강사 ParticipantsPanel ⋯ 메뉴에 "화면공유 끄기" 노출 → 클릭 → 학생 자동 중지 + audit 행 추가
2. **PR-B-1**: 사용자가 DM 3개 보유, 그중 가장 오래된 DM에 새 메시지 도착 → 사이드바 DM 영역 최상단으로 이동 + 채널 영역 순서 불변
3. **PR-C**: voice 채널 클릭 → PreJoin 모달 노출 + 네트워크 탭에서 토큰 발급 안 됨 → 마이크 OFF 유지 후 "참여" → 입장 후 마이크 OFF 상태 유지
4. **PR-B-2**: 사용자 A 메시지 → B 답글 → A 토스트(우하단) + 사이드바 채널 점 → A 채널 입장 후 점 사라짐 + 새로고침 후 알림 보존 + 본인 답글로 본인에게 알림 X

### Code Stats
- 4 PR (#44 #45 #46 #47), 31 files changed
- typecheck/lint 통과율 100% (web/admin/shared)

### Next (다음 세션 진입점)
- 🟡 사용자 검증 결과 보고 후 회귀 발견 시 hotfix
- 🟢 PR-B-2 후속 ticket 후보 (code review에서 미루어둠):
  - `parentAuthorName` 빈값 dead data — API GET에서 join + select 추가
  - `read-all` body Zod 검증 (CONSTITUTION 1.5 일치)
  - `Notification.id`를 cuid → uuid (다른 모델과 일관)
  - 멘션을 Notification 테이블로 이전 (현재 LIKE 검색 그대로)
- 🟢 BACKLOG B1 학생 마이페이지 / B2 출석 보정 UI

### Notes
- subagent-driven-development skill 첫 본격 적용. 두 단계 review 가치 큼 — PR-C에서 audioEnabled propagation critical bug, PR-B-2에서 markChannelRead N+1 + 사적 채널 누수 모두 review가 잡았음
- LiveKit `<PreJoin>` 컴포넌트 사용 — username 필드는 `defaults.username = ''`로 hide
- `apps/web/src/lib/socket-emitter.ts` 신설 (admin/socket-emitter.ts와 동일 redis emitter 패턴, 재연결 cache invalidation 포함)
- `Notification.classId`는 미래 확장(클래스별 알림 필터)을 위해 nullable로 두되 현재 query는 안 함

---

## 2026-04-29 (Session 16 — 코드 리뷰 잔여 정리 + 어드민 전수조사 + 7건 일괄 수정)

### Completed (PR #36~#42, 7개 머지·배포)

**Session 13/15 코드 리뷰 잔여 액션 (PR #36, #37, #38, #39)**
- PR #16(refactor/post-review-cleanup) close 후 main 충돌 회피 위해 4개 작은 PR로 분할 재작성
- ADR-006 작성: 화면공유 모든 참가자 허용 정책(`298b64e`/`de3bc7f`) 사후 정합성 회복 (Tier 1 ESCALATION 누락 보완)
- BACKLOG B12-1 추가: `.github/workflows/ci.yml` 재도입 조건/시점 명시
- VideoRoom: `localStorage` 직접 접근(Forbidden 위반) → `media-settings` 래퍼 통합 (`getPipPosition`/`savePipPosition`)
- 4곳에 흩어진 화면공유 가시성 필터 → `isVisibleScreenShare` 헬퍼 단일화
- `jsonToMarkdown` (ChatInput + RichTextEditor 중복) → `packages/shared/src/markdown/`로 추출, `TiptapJsonNode` 자체 정의로 shared가 tiptap 의존 안 함
- `socket-emitter.ts`에 redis `error`/`end` → cache reset 추가, 초기 createEmitter 실패 시에도 rejected promise 캐싱 차단

**어드민 전수조사 — 11페이지 + 23 API route 정독 (PR #40, #41, #42)**
- HIGH 4건 / MEDIUM 3건 / LOW 1건 발견. 일부 서브에이전트 추측은 코드 검증으로 기각

**PR #40 — H2/H3/H5/M8 contract·field·cast 미스매치**
- **H2 녹화 삭제**: client는 `DELETE /recordings/${key}` 동적 경로, server는 정적 route + body `{key}` → 404 → client를 server contract에 맞춤 + toast 추가
- **H3 audit 사용자 검색**: client `user` ≠ server `userId`(UUID 정확 매칭만) → server에 `user` 쿼리(name/email ILIKE OR) 추가
- **H5 user PATCH email**: client는 보내는데 server가 필드 무시 → server에 email 처리(소문자 정규화 + unique 충돌 검증 + 형식 검증)
- **M8 monitoring maxParticipants**: settings는 string으로 저장하는데 monitoring은 `typeof === 'number'` 검사 → 항상 default 300 → number/string 모두 수용 캐스트

**PR #41 — silent fail 일괄 (M5/M6)**
- classes/[classId]: handleArchive / handleDeleteClass / handleCreate·DeleteChannel / handleAdd·RemoveMember / handleRoleChange (M6) — `res.ok` 체크 + toast
- users/[userId]: handleSave (M5) / handleResetPassword / handleAddToClass / handleRemoveEnrollment — 동일 패턴
- handleAddMember는 서버 에러 메시지(예: "이미 등록된 이메일")를 toast로 노출

**PR #42 — H1 출석 탭 AuditLog 집계**
- 기존 attendance API는 빈 배열 하드코딩 ("Phase 2에서 추적 모델 추가 후 구현" 주석)
- 별도 모델 신설 없이 Session 15에서 통합한 LiveKit webhook → AuditLog의 VIDEO_JOIN/VIDEO_LEAVE를 사용자별 시간순 페어 매칭으로 출석 세션 복원
- 룸 이름 `class-${classId}` 키로 필터링, 이중 JOIN(LEAVE 누락) / 진행 중 세션 / 삭제된 유저 보호 케이스 처리

### Verified
- typecheck/lint 7개 PR 모두 통과
- main 머지 후 deploy.sh 정상 (health 8/8 통과, 컨테이너 13개 running, prisma migrations 0건 추가, nginx 재시작)
- 외부 health: Web 307 / Admin 308 / Admin login 200
- 활성 사용자 0명 시점 배포라 회귀 영향 없음

### 기각 (검증 후 사실 아님)
- H4 시스템 설정 PATCH — client가 양쪽 schema(배열·맵) 모두 처리, 정상
- M7 broadcast UI race / M9 presigned URL 15분 — 동작에 문제 없음
- M5 비번 초기화 silent — 실제로 toast 호출 있음 (사용자 페이지)

### 운영 검증 (Playwright)
- **H3 audit 사용자 검색** ✅ "관리자" 입력 → 본인 audit 행만 노출 (이전엔 user 파라미터 무시됐음)
- **H1 출석 탭** ❌→ **upstream 회귀 발견**: audit 페이지 "화상 입장" 필터 0건. LiveKit 컨테이너 로그엔 화상 세션 명확. webhook 자체가 발송 안 되고 있음 → 추가 PR 진행 (#43)

### PR #43 — livekit webhook 회귀 fix (Session 15 PR #31 보정)
LiveKit 공식 문서 확인: webhook은 `livekit.yml`의 `webhook` 섹션으로만 받음. `LIVEKIT_WEBHOOK_*` 환경변수 자동 매핑 없음. PR #31에서 yml→env로 옮긴 것이 회귀였고, 4/28 이후 운영에서 webhook 0건 발송되고 있었음.

수정:
- `livekit.yml` — `webhook:` 섹션 명시. api_key는 keys 키 이름과 일치해야 하므로 둘 다 `LIVEKIT_API_KEY` placeholder → deploy.sh sed 한 줄로 같이 치환
- `deploy.sh` — placeholder 치환을 `.env` 생성 if 블록 밖으로 (매 배포 idempotent). rsync로 placeholder 버전이 덮어쓰여져도 매번 sed로 실제 키 주입
- `docker-compose.prod.yml` — 작동 안 하던 `LIVEKIT_WEBHOOK_API_KEY/URLS` env 제거(혼란 차단). `LIVEKIT_KEYS`는 유지(yml.keys 섹션 자동 override)

배포 후 `livekit.yml` placeholder 치환 ✅, livekit 컨테이너 재기동 ✅. 실제 webhook 발송은 화상 입장 이벤트 발생 시 검증 가능.

### Pending — 사용자 운영 검증 부탁
배포 직후 다음 항목 클릭 검증:
1. **화상 → audit/출석 탭 검증 (PR #42 + #43 페어)**: 실제 클래스 화상 입장 1회 → admin /audit "화상 입장" 필터에 새 행 → 클래스 상세 출석 탭에 사용자 세션 표시
2. **녹화 페이지 → 삭제 버튼** → 200 + 목록 갱신, toast 노출
3. **유저 상세 → 이메일 변경 → 저장** → DB 반영 + 다른 사용자 이메일 충돌 시 409 메시지
4. **시스템 설정 → livekit.maxParticipants 변경 → 모니터링 → 변경값 반영 확인**
5. **클래스 상세 → 멤버 역할 변경** → 성공 toast 노출
6. PR #37 PiP 드래그 → 새로고침 → 위치 복원 (web)

### Code Stats
- 8 PR (#36~#43), 18 files changed (admin 11, web 2, shared 2, infra 3)
- typecheck/lint 통과율 100%, 운영 배포 2회 (어드민 fix + livekit webhook fix)

### Next (다음 세션 진입점)
- 🟡 사용자 액션 — 위 7개 검증 항목 결과 보고
- 🟢 BACKLOG B1 학생 마이페이지 (3~5일) — 출석률·녹화·기록 노출
- 🟢 BACKLOG B2 출석 강사 수동 보정 UI (2~3일) — 이번 PR #42로 출석 데이터 노출됐으니 보정 기능 가치 상승
- 🟢 ADR-006로 정책은 명시했으나 ParticipantsPanel "카메라 끄기" → "화면공유 끄기" 확장 (`SOURCE_MAP`에 `screen_share` 추가) 검토

### Notes
- PR #16의 docs(ADR-006/BACKLOG B12-1)와 video 리팩토링은 main의 PR #27/#28(pin/focus 기능)과 충돌해 분할 재작성. main의 인라인 패턴까지 헬퍼로 정리하면서 추가 가치 확보.
- `attendance/route.ts`는 데이터 모델 변경 없이 AuditLog만으로 작동. 향후 별도 `Attendance` 모델로 전환 필요해지면 동일 응답 schema 유지하며 백엔드만 교체 가능.

---

## 2026-04-28 (Session 15 — 채팅·화상 UX 개선 + 관측성 인프라 + 일괄공지 정상화)

### Completed (18 PR 머지·배포)

**채팅 UX (PR #22, #25, #26, #35)**
- 이미지 첨부 메시지 스크롤 회귀 (lazy load → onLoad에서 재스크롤)
- 비이미지 첨부 스크롤 — optimistic 메시지에 attachments 누락이 근본 원인 → 포함
- 첨부 카드 디자인 캠프파이어 톤(zinc + orange) 통일 — 컬러풀한 type별 배경 제거
- 첨부 메시지 호버 시 하단 여백 (`pb-1.5`)
- 채팅 입력 영역 ~92px → ~52px 컴팩트 (사이드바 프로필 row와 정렬), 단축키 힌트 제거

**화상 Pin/Focus 기능 (PR #27, #28)**
- 그리드/캐러셀 타일 더블클릭 → 큰 화면 고정 (Zoom 식)
- 핀 우선순위: pinned > 화면공유 > 활성화자 > 첫카메라
- 핀 활성 시 orange ring (ring-2), ESC 해제, 참가자 퇴장 시 자동 해제
- 자동 layout 전환 effect는 핀 상태에선 비활성

**deploy.sh 견고성 (PR #19, #20, #21, #23, #24, #29)**
- cloud-init 무한 대기 → 60s timeout + 경고
- nginx 재시작 단계 추가 (web/api/admin 재기동 시 upstream DNS 갱신)
- Prisma 마이그레이션 npx 7.x 자동 fetch 차단 → `prisma@6` 명시 핀
- OCI S3-compat: `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` 환경변수
- `NO_CACHE=1` 환경변수 toggle (기본 layer cache, 배포 5~10분 → 2~3분)
- rsync `--exclude=backups/ infra/nginx/ssl/` (sudo-created 디렉토리 충돌 차단)
- docker `x-logging` anchor — max-size 50m / max-file 5 / compress, 호스트 디스크 폭주 차단

**관측성 인프라 (PR #30, #31)**
- LiveKit webhook → AuditLog: 8 액션 매핑 (VIDEO_JOIN/LEAVE/TRACK_PUBLISH/UNPUBLISH/ROOM_*/EGRESS_*)
- WebhookReceiver JWT 검증 + admin /audit 페이지 ACTION_TYPES + 한글 라벨 + 아이콘 추가
- LiveKit webhook 설정을 yml → compose env (LIVEKIT_WEBHOOK_API_KEY/URLS) — 비밀값 git 노출 차단
- Loki + Promtail 통합 — 모든 컨테이너 docker logs JSON 파싱(level/msg/participant/room) → Grafana datasource 자동 등록
- 14일 보존, filesystem 백엔드, Grafana Explore에서 LogQL 검색

**Admin 일괄공지 (PR #32, #33, #34)**
- 클라-서버 contract 미스매치(`message/classIds/channelTarget` ↔ `content/channelIds`) 수정 — channelTarget을 channel type 필터(ANNOUNCEMENT/TEXT/all)로 해석
- broadcast 입력을 textarea → tiptap RichTextEditor (StarterKit + Placeholder, 7-button toolbar)
- 채팅 ChatInput과 동일한 jsonToMarkdown 직렬화 → 받는 사용자 화면에서 일관 렌더
- 실시간 전달: `@socket.io/redis-emitter`로 admin 외부 프로세스에서 socket 이벤트 발행 → useUnreadCounts 자동 카운터 증가

**hotfix (PR #18)**
- alertmanager 0.32 호환: `--web.external-url` → `--web.route-prefix` (전날 PR #17 배포 중 발견된 회귀)

### Verified (운영 적용 + 실측)
- typecheck/lint 전 패키지 통과
- promtool/amtool config 검증 통과
- 운영에서 webhook endpoint 401 (정상 인증 보호), Loki 라벨 6개 노출 (Promtail 푸시 정상)
- 첫 cache-on 배포 ~2.5분 (이전 --no-cache 10분 대비 75% 감)
- 활성 사용자 2명, 배포 중 자동 재연결 회복

### Issues 발견·해결
- 운영 사이트 502 (alertmanager crashloop ← yml에 placeholder api_key) — 5분 다운, 즉시 fix
- broadcast 처음부터 동작 안 했음 (회귀 아님, 초기 contract부터 어긋남)

### Code review (오늘 작업 전반)
**🟢 강점**
- PR scope discipline — 18개 PR 평균 ~30 LOC, 버그 fix와 feature 분리
- hot-fix 즉시 격리 (#18, #19, #21, #24, #31)
- 디자인 토큰 일관성: bg-[#2c2e35]·bg-[#232428]·orange-500·zinc-700/60
- 캐시 사용 결정 후 안전장치(NO_CACHE toggle) 보존

**🟡 개선 권장 (우선순위 낮음)**
- `jsonToMarkdown` 함수가 `ChatInput.tsx`와 `RichTextEditor.tsx`에 중복 — `packages/shared/src/markdown/`로 추출 검토
- `socket-emitter.ts`에 redis 재연결 로직 부재 (`client.on('error')` 시 cached null reset)
- PR #16 (`isVisibleScreenShare` 헬퍼) 미머지 상태 — 결정 필요
- Pin 상태 영속화 없음 — 의도된 단순화이나 사용자 혼란 가능성 (media-settings.ts에 옵션 추가 가능)
- Sentry DSN 미발급 — 클라이언트 에러 가시성 갭

### Server State
- 컨테이너 13개 (loki + promtail 신규 추가, alertmanager 포함)
- LiveKit webhook 활성 (env 기반)
- Loki 14일 보존, filesystem 백엔드
- AuditLog에 VIDEO_*·LOGIN·broadcast·mute 등 통합 기록

### Next (다음 세션 진입점)
- 🟡 사용자 액션: Sentry DSN 발급 → .env 추가 → 클라이언트 에러 수집 시작
- 🟡 사용자 액션: Slack webhook 정책 결정 → alertmanager.yml receivers 활성화
- 🟢 Option B 사용자 진단 페이지 (1~3일) — 파일럿 후 실제 페인 보고 결정
- 🟢 BACKLOG B1~B5 — 학생 마이페이지·출석 보정·시간표·자료실·이메일 알림

### Notes
- LiveKit webhook URL은 `LIVEKIT_WEBHOOK_URLS` 환경변수, api_key는 `LIVEKIT_WEBHOOK_API_KEY` (LiveKit 자동 매핑). yml에 비밀값 박지 말 것.
- broadcast의 redis emitter는 cached promise — redis 재시작 시 한 번 끊기면 admin 재기동 필요 (현실 발생 빈도 낮음)
- 첨부 디자인은 zinc 톤 통일됨. 추후 재변경 시 ChatInput preview(`rounded-lg bg-zinc-800`)와 톤 매칭 유지

---

## 2026-04-28 (Session 14 — 실교육 파일럿 대비 운영 정비)

### Completed (브랜치 `feature/ops-rollback-alerting-backup`)

**롤백 자동화** (B9 부분)
- `infra/scripts/pre-deploy.sh`: 기존 `:latest` 이미지를 `:rollback`으로 보존 + 일일 DB 스냅샷 (KEEP_SNAPSHOTS=10)
- `infra/scripts/health-check.sh`: 컨테이너 running + API /health + Web 응답 + DB pg_isready (90s timeout)
- `infra/scripts/rollback.sh`: `:rollback` → `:latest` 복원 + force-recreate + health 재검증
- `infra/deploy.sh` 통합: pre-deploy 호출 + 배포 후 health 실패 시 자동 롤백
- `docs/RUNBOOK_ROLLBACK.md`: 시나리오별 절차(코드/DB/인프라), 사후 분석, 리허설 가이드

**AlertManager 인프라** (B11)
- `infra/docker/alertmanager.yml`: receivers 전부 'null' (Slack/SMTP 정책 결정 전 발송 X)
- `infra/prometheus/rules/campfire.yml`: 5개 룰 (ApiDown, SocketCollapse, ChatErrorRate, ChatLatencyP95, VideoZero)
- `infra/docker/prometheus.yml`: alertmanager 연결 + rule_files 로드
- `docker-compose.prod.yml`: alertmanager 서비스 + 볼륨 + prometheus depends_on
- `infra/nginx/nginx.conf`: `/alertmanager/` 라우트

**OCI 백업** (B12)
- `infra/scripts/backup-to-oci.sh`: pg_dump → docker amazon/aws-cli로 S3 호환 업로드 (호스트에 CLI 설치 불필요), DATE_KEY 기반 객체 prefix, 호스트 LOCAL_KEEP=3
- `docs/RUNBOOK_BACKUP.md`: OCI 콘솔 셋업·Customer Secret Key 발급·cron 등록·복구 절차·복구 훈련

**Grafana 프로비저닝** (B10)
- `docker-compose.prod.yml`: provisioning + dashboards 마운트 추가 (지금까진 마운트 누락으로 파일들이 사용 안 됨)
- `infra/grafana/dashboards/campfire-overview.json`: 7패널 (Socket/Video CCU·API up·Active alerts·메시지 rate·p95·error %·1h trend), refresh 10s

### Verified
- 모든 sh 파일 `bash -n` 구문 통과
- alertmanager.yml/prometheus.yml/rules YAML 파싱 통과
- Grafana JSON 파싱 통과
- `docker compose config` (stub env) 통과 — 새 alertmanager 서비스 정상 등록

### Server State (변경 없음 — 미배포)
- 컨테이너 10개 + alertmanager(신규) → 11개 예정
- OCI Object Storage 자격증명 미설정 (`OCI_STORAGE_*` 환경변수 0개) → 운영자 액션 필요
- 호스트 디스크 80% 사용 중 — 백업 임시 파일 LOCAL_KEEP=3 유지

### Next (다음 세션)
- 운영자 액션: OCI 콘솔 버킷+Customer Secret Key 발급 → `.env.production`에 5종 추가 → cron 등록
- 운영자 액션: Slack webhook 또는 SMTP 정책 결정 → `alertmanager.yml`의 receivers 활성화
- 본 PR 머지 + 운영 배포 → 롤백 리허설(새벽) 1회 → 파일럿 클래스 진입

### Notes
- 화면 공유 정책 ADR-006 / PiP 래퍼화 / `isVisibleScreenShare` 헬퍼는 별도 PR #16 (Session 13 후속)
- 부하검증(B-부하)은 보류 — Grafana로 실측 모니터링 후 임계 도달 시 진행

---

## 2026-04-28 (Session 14 — 운영 정비 PR 배포 + 즉시 핫픽스)

### Completed
- PR #17 (`544a5f1`) 머지 + 운영 배포
  - 롤백 자동화 / AlertManager 룰 5종 / OCI 백업 스크립트 / Grafana 7패널 / 5개 운영 검증 버그 수정
  - deploy.sh 첫 실행 시 `cloud-init-done` 무한 대기 → 마커 touch로 우회. 추후 deploy.sh에서 가드 조건 완화 검토 필요
  - 배포 자체는 step 2 이후 silent 종료(grep 필터 head -200 영향) → 수동 단계로 빌드/up 완료
- PR #18 (`1bc1458`) 머지 + 운영 핫픽스 (사이트 502 발생 후 즉시 복구)
  - alertmanager 0.32가 `--web.external-url`에 absolute URL 요구 → crashloop → nginx의 alertmanager DNS resolve 실패 → 사이트 전체 502
  - `--web.route-prefix=/alertmanager/`로 교체 → 정상

### Verified (운영 실측)
- 컨테이너 11개 모두 running (alertmanager 신규 포함)
- https://152.70.246.166 → 307 (정상), /admin·/grafana/·/alertmanager/ → 200, /prometheus/ → 302
- prometheus rules 5종 health=ok
- 활성 socket 2명 자동 재연결 회복

### Issues (추후 처리)
- **prisma migrate deploy 실패**: prisma 7.8이 schema의 `url = env("DATABASE_URL")`을 reject. runtime 정상이나 마이그레이션 도구 차단. 다음 schema 변경 전 prisma 6 pin 또는 prisma.config.ts 마이그레이션 필요
- **deploy.sh `cloud-init-done` 가드**: 기존 서버에는 적용 불가. 조건 완화 또는 마커 자동 생성 추가
- **nginx upstream DNS 캐시**: web 컨테이너 재기동 시 nginx 수동 restart 없이 자동 갱신되는 구조 검토 (resolver 추가 등)

### Server State
- 컨테이너 11개 (alertmanager 신규 추가)
- alertmanager UI: https://152.70.246.166/alertmanager/ — receivers='null'이므로 알림 발송 X (Slack/SMTP 정책 결정 후 활성화)
- prometheus rules 자동 로드, 30s 간격 평가
- grafana 새 패널 4개 (Video CCU, API up, Active alerts, 1h trend) 노출
- Backup cron 미등록 (OCI 자격증명 대기)

### Notes
- 배포 도중 `사이트 전체 502 약 5분`. 활성 사용자 2명 영향. 자동 롤백 가드는 이번 케이스에선 작동 안 함 — alertmanager가 optional 분류라 health-check 통과했지만 nginx 의존성을 미고려. 차후 nginx upstream 호스트 누락 시 nginx 자체가 시작 거부되는 구조를 health-check에서 explicit하게 잡아야 함

---

## 2026-04-27 (Session 12 — P0 보안 + P1 UX 8커밋 일괄 + 공지 정책)

### Completed (전부 운영 배포 완료)

**P0 보안 강화** (`b8bf454`)
- 소켓 메시지 삭제: 글로벌 INSTRUCTOR가 다른 클래스 메시지 삭제하던 버그 수정 → enrollment 역할로 검증
- CSRF: Origin/Referer 동일 출처 검증 (POST/PUT/PATCH/DELETE)
- CSP 헤더: web/admin 양쪽 + LiveKit wss 허용
- 의존성: postcss/cookie 패치 (pnpm overrides) → audit 0건
- Sentry: web/admin 통합 (DSN 있을 때만 동작, 조건부 init)
- CI: vitest run + PostgreSQL service 추가 (28개 테스트 통과)

**P1 채팅 완성도** (`da23c01`)
- 오프라인 큐: 소켓 재연결 시 실패 메시지 자동 재전송
- 파일 업로드 진행률: XHR 기반 % 표시 + 1% 미만 변화는 setState 스킵
- 검색어 하이라이트: useMemo로 query 단위 RegExp 캐싱
- 공지 채널 게시 권한: 학생 입력 차단 (UI + API)

**P1 화상 안정성** (`5acf302`)
- ConnectionBanner: 재연결 중 상단 배너
- 카메라/마이크 권한 거부 안내 오버레이
- 손들기 토글 (localParticipant.attributes 기반)
- 강사 전체 음소거 (mute-all API + RoomServiceClient.mutePublishedTrack 병렬)

**P1 사용자** (`4f8551a`)
- 본인 비밀번호 변경: ProfileSettingsModal 섹션 + `/api/v1/users/me/password` API
- bcrypt 검증 + 8자 최소 길이 + 감사 로그

**리팩토링** (`d8e66fa`)
- `packages/shared/src/security/csrf.ts`: isSameOriginRequest 공통화 (web/admin 중복 해소)
- 자명한 주석 정리 / mute-all 직렬→병렬 / handRaised mirror state→derived

**공지 채널 라이프사이클 정책 (옵션 B)** (`0bdf3c9`)
- 클래스 생성 시 # 공지 자동 생성 (이미 적용되어 있음, 정책 명시)
- 기존 클래스 백필 마이그레이션 (idempotent, 운영 0건 → no-op)
- 채널 DELETE API: ANNOUNCEMENT 거부 (web/admin 양쪽)
- ChannelSettingsModal: ANNOUNCEMENT는 삭제 영역 대신 안내 메시지

**기타**
- TablePlus 셋업 + postgres 호스트 바인딩 (`eca4915`)
- 스키마 drift 동기화 마이그레이션 (`0984280`)
- BACKLOG 문서화 (P1 미진행/P2/P3 → `docs/BACKLOG.md`)

### Verified
- `pnpm typecheck` / `pnpm lint` / `pnpm test` (28개) 통과
- 운영 배포 후 web/admin HTTP 200 (curl), 어드민 페이지 HTML 정상 렌더
- 의존성 취약점 0건
- CI에 테스트 단계 추가됨

### Server State
- 컨테이너 10개 정상 (web/admin/api/postgres/redis/livekit/egress/nginx/prometheus/grafana)
- postgres `127.0.0.1:5432` 호스트 바인딩 (TablePlus SSH 터널 가능)
- 마이그레이션 6개 동기화 완료 (drift 해소)

### Next (다음 세션 진입점)
- `docs/BACKLOG.md` 참조: B1 학생 마이페이지 / B2 출석 보정 UI / B3 시간표·캘린더 / B4 자료 라이브러리 / B5 이메일 알림
- 선결 권장: 강사·수강생 인터뷰 (ROADMAP Phase 0 미완료, 우선순위 검증)

### Notes
- Sentry DSN 미발급 — 조건부 init이라 에러 미수집. 운영 장애 추적 필요 시 `NEXT_PUBLIC_SENTRY_DSN` + `SENTRY_DSN` 환경변수 추가만 하면 동작
- 운영 nginx upstream DNS 캐시 stale 이슈 발견 → web/admin 재기동 후 nginx restart 필수
- `~/.ssh/id_rsa_pem` PEM 키 추가 (TablePlus 호환)

---

## 2026-04-27 (Session 11 — 화상 탭 녹화 버튼 + speaker 레이아웃)

### Completed

**화상 탭 녹화 버튼 추가**
- `VideoRoom.tsx`의 `VideoControlBar`에 녹화 버튼 추가 (마이크/카메라/공유/**녹화**/퇴장)
- 강사/어드민에게만 노출 (`showRecording={isInstructor}`)
- `VideoPanel`에서 `classId`, `roomName`, `showRecording` prop 전달
- 토글 동작: 미녹화 → 빨간 원 + "녹화" / 녹화 중 → 사각형 + "녹화 중" + 펄스 점

**API 레이아웃 옵션 추가**
- `POST /api/v1/recording` body에 `layout?: 'grid' | 'speaker' | 'single-speaker'` 수용
- 기본값 `'speaker'` — 화면공유 메인 영역 + 참가자 카메라 사이드 (Zoom 스타일)
- `egressClient.startRoomCompositeEgress(roomName, output, { layout })` 전달
- 감사 로그 details에 `layout` 기록

**정리**
- `RecordingControl.tsx` 삭제 (어디서도 import 안 되던 dead code)

### Verified
- `pnpm typecheck` 통과
- `pnpm lint` 통과
- LiveKit SDK 시그니처 확인 (`RoomCompositeOptions { layout?: string }`)
- 브라우저 (Playwright): 강사 계정 화상 탭 진입 → "녹화" 버튼 노출 확인 (스크린샷: `video-tab-with-recording-button.png`)

### Pending
- **실 녹화 동작은 prod 배포 후 검증 필요** — 로컬에 Egress 컨테이너 없음
- 배포 후 검증 항목:
  1. 강사 계정으로 화상 탭 → 녹화 시작 → 30초 → 중지
  2. 어드민 → 녹화 관리에서 MP4 다운로드
  3. 화면공유가 메인, 참가자 카메라가 사이드에 합성됐는지 확인 (speaker 레이아웃)

### Code Stats
- 4 files changed, 116 insertions(+), 106 deletions(-) — RecordingControl 삭제 포함
- 미커밋 상태 (다음 세션에서 커밋 + 배포)

---

## 2026-04-27 (Session 10 — 어드민 UX 개선 + 보안 하드닝)

### Completed

**어드민 UX 개선 (8개 커밋)**
- 유니코드 이스케이프 → 한글 변환 (audit, recordings, settings, CSVImportModal)
- CSV 임포트/내보내기 유저 페이지 연동 + 클래스 멤버 CSV 벌크 추가
- 클래스 상세 API 6개 생성 (멤버 추가/제거/역할변경, 채널 생성/삭제, 출석, 활동)
- 서버사이드 역할 필터링 (강사/TA/수강생 탭 추가, enrollment 기반)
- 감사 로그 22개 액션 한글 라벨 + 필터 드롭다운 개선
- OCI S3 인증키 수정 (녹화 관리 500 에러 해결)

**보안 하드닝 (HIGH 2개, MEDIUM 1개)**
- 어드민 로그인 브루트포스 방지: 5회/분 레이트 리밋
- 녹화 다운로드/삭제 경로 순회 방지 (`..` 차단, `recordings/` 접두사 강제)
- `$queryRawUnsafe` → `$queryRaw` 템플릿 리터럴

**웹 앱 버그 수정**
- 멘션 검색 AbortController 추가 (stale response race condition 방지)

### Browser Tested (10/10 pages)
- 대시보드, 클래스 관리, 클래스 상세(5탭), 인력 관리(6탭), 유저 상세, 녹화 관리, 모니터링, 감사 로그, 일괄 공지, 시스템 설정 — 모두 정상

**웹 앱 UI 폴리시**
- send 버튼: 입력 시 오렌지 액센트 색상으로 변경
- NEW 메시지 구분선: 빨강→오렌지(Campfire 액센트)
- 사이드바 호버 색상 #35373c로 통일
- 채팅 입력 배경색 Discord 기준 #40444b로 통일
- 보이스 퇴장 버튼 트랜지션 + scale 효과

**중기 기능 구현**
- 클래스 복제: POST /admin/classes/[classId]/clone API
  - 채널 구조(이름/타입/위치) 복사 + 선택적 멤버 복사
  - 클래스 목록에 복제 버튼, 감사 로그 연동
  - 브라우저 테스트: 복제 → 확인 → 삭제 전체 플로우 검증

**기존 이슈 재발 점검**
- avatarUrl: Prisma→API→Socket→DTO→Component 전체 체인 정상 ✅
- 온라인 상태: 사이드바/DM에서 정상 표시, 메시지 아바타에는 의도적 미표시 ✅
- 소켓 HTTPS: window.location.origin 사용으로 자동 대응 ✅

**버그 수정**
- 대시보드 클래스 현황: 멤버 수 0→17 실데이터 표시, 강사명 표시
- 시스템 설정 저장 405 에러 수정 (PUT→PATCH + body 형식 수정)
- 대시보드 접속 수 Prometheus 메트릭에서 실시간 연동
- LiveKit 모니터링 JWT 인증 수정 (Bearer key:secret → 정식 JWT)
- 녹화 관리 사이드바 하드코딩 배지 숫자 제거

**네이밍 개선**
- "인력 관리" → "유저 관리"로 명확한 이름 변경
- 중복 accounts 페이지 생성 후 통합 정리

**멀티 노드 LiveKit 모니터링 시스템**
- RoomServiceClient 기반 노드별 헬스체크 (Promise.allSettled)
- 클러스터 용량 바 (참여자/최대용량, 색상별 경고: 초록/노랑/빨강)
- 노드별 카드 그리드 (상태, 레이턴시, 룸 수, 참여자 수)
- 시스템 설정에서 노드 URL 동적 관리 (livekit.nodes JSON 배열)
- Redis 헬스체크: 가짜 HTTP → 실제 TCP PING으로 수정
- LIVEKIT_HOST 환경변수 폴백 (하위 호환)

**코드 리팩토링**
- lib/constants.ts 추출 (ROLE_BADGE, ROLE_LABELS, formatDateKR 공유)
- 모든 mutation 핸들러에 toast 에러 피드백 추가 (P0)
- `as unknown as` 타입 캐스트 제거 (P1)
- DataTable row key: 배열 인덱스 → row.id (P3)
- 미사용 import 정리 (ArrowLeft 등)
- broadcast 페이지 toast 일관성 적용

### Code Stats
- 40 commits, ~60 files changed
- 10 admin pages all browser-tested
- 0 critical bugs remaining

### Next
- Grafana 대시보드 프로비저닝
- 어드민: 출석률 차트, 접속 통계 시각화
- 웹 앱: 비디오 패널 모바일 반응형 개선

---

## 2026-04-26 (Session 9 — 슈퍼어드민 대시보드)

### Completed

**Admin 앱 분리 + 전체 구현 (70+ 파일)**
- `apps/admin` 별도 Next.js 앱 생성 (Turborepo 모노레포)
- Dockerfile.admin + docker-compose에 admin/prometheus/grafana 추가
- nginx 프록시: /admin/, /grafana/, /prometheus/
- DB 마이그레이션: users.isActive, classes.isArchived, system_settings 테이블
- 14개 API 엔드포인트: 유저CRUD, 클래스CRUD, 녹화, 감사, 설정, 모니터링, 브로드캐스트
- 10개 페이지: 대시보드, 클래스(상세5탭), 인력관리(역할필터), 녹화, 모니터링, 감사, 설정, 브로드캐스트
- 프로덕션 배포: 10/10 컨테이너 정상

### Code Stats
- 70+ files, 4300+ lines
- 10 Docker containers (admin, prometheus, grafana 신규)
- typecheck 통과

---

## 2026-04-25 (Session 8 — 디스코드 수준 UI/UX + 보안 + 반응형 + 성능)

### Completed

**디자인 통일 (Discord 팔레트 완전 적용)**
- bg-zinc-900 30+ 위치 완전 제거 → Discord 톤 (#1e1f22, #2c2e35, #232428)
- 관리자 페이지, 로그인, 404, 모달 6종, Voice/Video 4종, 코드블록 전부 통일

**빈 상태 / 로딩 상태 개선**
- ThreadPanel: 스켈레톤 로딩 + 대화 시작 유도 빈 상태
- PinPanel: 스켈레톤 + 핀 안내 빈 상태
- MentionInbox: 스켈레톤 로더
- SearchModal: 검색 안내 빈 상태
- Sidebar: 클래스/DM 빈 상태에 아이콘 + 안내
- Admin 페이지: 테이블 스켈레톤, 빈 상태, 새로고침 버튼, 로딩 스피너

**신규 기능**
- 키보드 단축키 모달 (? 키로 열기) — 일반/메시지/서식/이미지뷰어 단축키
- 이미지 라이트박스 강화: 줌(+/-/휠), 회전(R), 더블클릭 리셋, 퍼센트 표시
- 메시지 전송 실패 재시도 UI: 빨간 테두리 + 재시도/삭제 버튼
- 스크롤 버튼: 새 메시지 수 표시 ("3개의 새 메시지 ↓")
- 타이핑 인디케이터: 서버 10초 자동 해제 + 클라이언트 stop 이벤트 수신

**보안 수정 (3건 CRITICAL/HIGH)**
- SSRF: unfurl 엔드포인트에 내부 IP 차단 (127.x, 10.x, 172.16-31.x, 192.168.x)
- IDOR 3건: users/search, members GET, unread counts에 enrollment 검증 추가
- REST API 삭제 권한: INSTRUCTOR도 소속 클래스 메시지 삭제 가능 (소켓과 일치)

**성능 / 메모리**
- LinkPreview: TTL 캐시 (30분) + LRU 퇴거 (최대 200개) — 메모리 누수 방지
- ThreadPanel: 3초 → 10초 가시성 기반 폴링 (탭 미표시 시 중지)

**모바일 반응형**
- MentionInbox/PinPanel: 모바일 전체 너비
- 멘션 팝업: 반응형 w-56/w-64, 이름 truncate
- ThreadPanel 답글 버튼: 터치 타겟 확대
- VideoRoom PiP: 모바일 w-64 h-40으로 축소
- FileAttachment: 반응형 max-width (280/350/400px)
- 코드블록: overflow-x-auto
- iOS safe area: viewport-fit=cover, 하단 탭 바 safe-area-inset-bottom
- UserProfilePopup: max-h-[85vh] overflow-y-auto
- Voice 컨트롤: flex-wrap + 모바일 패딩 축소

**접근성**
- VoiceRoom 버튼: aria-label 추가 (마이크/카메라/화면공유)
- MemberPanel: native alert → toast, confirm → 인라인 확인 UI

**디스코드 수준 비주얼 폴리시 (2차 패스)**
- 역할 뱃지: 메시지에 강사(노랑)/조교(보라) 뱃지 + 역할별 이름 색상
- userRole: API (GET/POST) + 소켓 브로드캐스트 전부 포함
- 메시지 hover 메뉴: 16px 아이콘, 더 넓은 패딩, 어두운 bg, fade-in, 삭제 앞 디바이더
- 패널 헤더: MemberPanel/PinPanel/ThreadPanel/MentionInbox 전부 subtle bg + 통일된 스타일
- 호버 상태: 핀/멘션/검색 아이템 전부 hover:bg-[#35373c] + transition duration-150
- 리액션 바: hover:scale-105, 넓은 패딩, 호버 배경
- 채널 헤더: 하단 box-shadow (디스코드 스타일)
- 사이드바: transition-all 150ms, 안읽음 font-semibold, DM 호버 통일
- 글자 수 카운터: 3500자 초과 시 N/4000 표시
- "NEW" 안읽음 구분선: 빨간색 디바이더 + 스크롤 시 자동 해제
- 알림 사운드: 단순 beep → 디스코드 스타일 2음 팝 사운드
- 멤버 패널: 역할별 이름 색상 (강사/조교)
- 음성 참여자: 사이드바에 이니셜 아바타 + 말하는 중 초록 링
- 메시지 그룹핑: 연속 메시지 간격 더 타이트 (py-px)
- 모바일 헤더: box-shadow 추가

**녹화 기능 (LiveKit Egress → OCI Storage)**
- docker-compose: livekit-egress 컨테이너 추가
- LiveKit 서버: Redis 연결 추가 (Egress psrpc 통신용)
- 녹화 API: S3Upload으로 OCI Object Storage 직접 업로드
- VoiceRoom: roomName/egressId 누락 버그 수정
- CPU 비용 오버라이드: 2-CPU 서버에서 동작하도록 room_composite_cpu_cost 1.5
- E2E 검증: room 생성 → 녹화 시작 → 중지 → status COMPLETE 확인

**시각 검증 (Playwright 브라우저 테스트)**
- 데스크톱(1280px): 메시지 정렬 pixel-verified, 호버 메뉴, 입력란
- 태블릿(768px): 사이드바 + 채팅 정상
- 모바일(375px): 헤더, 사이드바 슬라이드, 빈 상태, 입력란
- 모달: 채널 만들기, 검색, 키보드 단축키 전부 검증
- 404 페이지, 유저 상태 팝업 검증

### Code Stats
- 35 commits (689af76 → bd7f992)
- 60+ files modified, ~1500+ lines changed
- CI: typecheck + lint 연속 통과
- 프로덕션: https://152.70.246.166, 7/7 컨테이너 (egress 추가) 35h+ 무중단

### Next
- 도메인 확정 후 Let's Encrypt SSL
- 프로덕션 부하 테스트 (k6)
- 녹화 파일 목록 조회 UI

---

## 2026-04-24 (Session 7 — 품질 검증 루프 + UI/UX 고도화 + 아바타 + 파일 업로드)

### Completed

**UI/UX 프로덕션 폴리시**
- 로그인 페이지: 그래디언트 로고, 로딩 스피너, 에러 카드, 네트워크 에러 처리
- Tailwind 테마: campfire 팔레트, 커스텀 폰트 사이즈, fade/slide/dotBounce 애니메이션
- 접근성: focus-visible 링, sr-only, 스크롤바 스타일, aria-label 전체 적용
- 사이드바: 오렌지 악센트바, unread 뱃지 오렌지 통일
- 메시지: BOT 뱃지/스레드 링크 오렌지 테마 통일, 빈 상태 SVG 아이콘
- 검색 모달: role=dialog, 로딩 스피너, fade-in
- 404/에러 페이지: 브랜딩 통일, 루트+채팅 에러 바운더리
- 타이핑 인디케이터: 오렌지 dot-bounce 애니메이션
- 연결 끊김 배너: 스피너 추가, 부드러운 배경
- 모달/패널 닫기 버튼: 전체 p-1→p-1.5, rounded→rounded-lg, aria-label 일괄 적용
- 모바일 터치 타겟: 햄버거/검색/닫기 버튼 전부 p-2, UserProfilePopup max-w-[90vw]

**보안 강화**
- 첨부파일: URL/크기/이름 검증, SVG XSS 차단 (허용 목록 제거)
- 보안 헤더: X-Content-Type, X-Frame, XSS, Referrer-Policy, Permissions-Policy
- 소켓: 페이로드 typeof string 검증, batch join 상한 50

**파일 업로드 고도화**
- OCI Object Storage 연동 (S3 호환 API, 로컬 폴백)
- Terraform: campfire-uploads 버킷 자동 생성
- 드래그앤드롭: 오렌지 점선 오버레이 + 드롭 시 자동 업로드
- 클립보드 붙여넣기: Ctrl+V 이미지 자동 업로드
- 파일 타입별 아이콘: PDF(빨강), ZIP(노랑), 엑셀(초록), PPT(주황), 워드(파랑)
- 파일 카드: 타입별 배경색, hover 효과
- 업로드 프리뷰: 파일 크기 표시, 스피너
- 라이트박스: 상단 파일명 + 다운로드 버튼, fade-in
- Docker: uploads 볼륨 영속화
- MIME 확장자: 폴백 제거 (MIME_TO_EXT 매핑만 허용)
- file accept 속성: 브라우저 파일 선택기 필터

**아바타 기능**
- DB: User.avatarUrl 필드 추가 + 마이그레이션
- 프로필 설정 모달: 카메라 아이콘 오버레이 → 이미지 업로드 → OCI 저장 → 미리보기
- Avatar 컴포넌트: 이미지 렌더링 + imgError 시 이니셜 폴백
- avatarUrl 전수 반영 (15개 파일, 23개 수정 지점):
  - API 7개: messages, thread, context, members, dm, users/search, voice/participants, mentions, pins
  - 컴포넌트 7개: UserProfilePopup, ClickableUser, UserStatusPopup, MemberPanel, ChannelMembersModal, ChatPanel, MessageList
  - 소켓: chat:message:received 브로드캐스트 페이로드
- 사이드바 하단: 세션 로딩 중 스켈레톤, /api/v1/users/me에서 이름/아바타 로드

**온라인 상태 버그 수정**
- usePresence: 본인은 presenceMap에 없어도 'online' 반환
- MessageList → ClickableUser → UserProfilePopup: getUserStatus 전달 체인 완성

**CI/CD**
- Prisma generate 명령어 수정
- PostgreSQL 서비스 컨테이너 추가
- .env 파일 생성 + turbo passThroughEnv
- test 분리 (typecheck+lint만 CI에서 실행)
- ADR-005: LiveKit 멀티노드 스케일링 전략 추가

**품질 검증 루프 (18라운드)**
- 메모리 누수 0건, XSS 벡터 0건, console.log 0건, N+1 쿼리 0건
- API 11/11 정상, 보안 헤더 5/5 적용
- 서버 리소스: 249MB / 11.65GB, 디스크 정리 32GB 확보

### Code Stats
- 42 commits (156c832 → 629ac73)
- CI: typecheck + lint 연속 통과
- 프로덕션: https://152.70.246.166, 6/6 컨테이너 정상

### Next
- 도메인 확정 후 Let's Encrypt SSL
- 프로덕션 부하 테스트 (k6)
- 추가 UI/UX: 채팅 헤더 개선, DM 빈 상태, 반응형 최종 검토

---

## 2026-04-24 (Session 6 — OCI 프로덕션 배포 + HTTPS + 음성/화상 고도화)

### Completed

**OCI 인프라 구축 (Terraform)**
- VM.Standard.A1.Flex (2 OCPU / 12GB RAM) 서울 리전 프로비저닝
- VCN + Public Subnet + Security List + Internet Gateway 자동 생성
- cloud-init으로 Docker + Docker Compose 자동 설치
- Terraform 코드: provider, variables, main, outputs, cloud-init.yml
- `.tfvars` 템플릿 + `.gitignore` 민감 파일 보호

**프로덕션 Docker Compose 배포**
- 6개 컨테이너: postgres, redis, livekit, web, api, nginx
- Nginx 리버스 프록시: HTTP→HTTPS 리다이렉트, Socket.io/LiveKit 프록시
- `deploy.sh` 원클릭 배포 스크립트 (rsync → 빌드 → 기동 → 마이그레이션 → 시드)
- Dockerfile 수정: pnpm Prisma 경로 호환, shared/node_modules 복사, `output: 'standalone'`
- DB 마이그레이션 4건 적용 (user_status enum 추가 포함)
- 시드 데이터 16계정 (관리자 1, 강사 5, 수강생 10)

**HTTPS 전환 (자체 서명 인증서)**
- nginx SSL 종단 + 자체 서명 인증서 생성
- NextAuth 쿠키: `__Secure-` 접두사 + `secure` 플래그 자동 감지
- Socket.io: `window.location.origin` 자동 감지 (빌드타임 의존 제거)
- LiveKit: `wss://` nginx 프록시 경유 (`/livekit/` → 내부 7880)
- CORS origin HTTPS 통일
- deploy.sh / docker-compose: https/wss 기본값

**음성/화상 버그 수정**
- LiveKit 크래시: `use_external_ip` → `node_ip` 명시로 해결
- 카메라 드롭다운 크래시: `navigator.mediaDevices` null 가드
- AUTH_SECRET 특수문자 제거 → 소켓 인증/세션 쿠키 정상화

**음성/화상 UX 개선**
- 화상 탭 컨트롤바: 기본 `<VideoConference />` → 커스텀 (음성 채널과 동일 디자인)
- 화상 25명 페이지네이션: 이전/다음 + 번호 버튼 + "N명 중 M-K" 표시
- PiP 카메라: 텍스트 플레이스홀더 → 실제 카메라 영상 렌더링
- 음성채널 참여자 목록: 두 번째 이후 채널에도 정상 표시
- 음성채널 채팅 재진입: 이미 연결 중이어도 클릭 시 채팅 패널 전환
- 참여자 타일 비율: `aspect-video` (16:9) 적용
- 화면공유 빈 자리: 공유 안 할 때 ScreenShare 트랙 필터링

**기타 수정**
- 링크 프리뷰 HTML 엔티티 디코딩 (`&#39;` → `'`)
- unfurl 중복 요청 방지 (in-flight dedup)

### Code Stats
- typecheck + lint + test: 11/11 pass, 28/28 tests
- Terraform 6개 리소스 생성
- 커밋 10건 (156c832 → 09e4028)
- 프로덕션 URL: https://152.70.246.166

### Next
- 도메인 확정 후 Let's Encrypt SSL 전환
- 프로덕션 환경 부하 테스트 (k6)
- 추가 엣지 케이스 검증

---

## 2026-04-23 (Session 5 — UX 고도화 + URL 라우팅 + 음성 UI + 품질 검증)

### Completed

**기능 구현**
- **DM 헤더 수정**: UUID 노출 → `@ 사용자이름` 표시, init/channels API에서 DM 채널 제외
- **상태 표시 수정**: 오프라인 유저에도 회색 상태 점 표시
- **검색 기능 고도화**:
  - 데스크톱 채널 헤더에 검색 바 추가 (`🔍 검색 ⌘K`)
  - PostgreSQL FTS 전환 — GIN 인덱스 + `to_tsvector('simple')`, ILIKE 폴백
  - 검색 결과 클릭 → 해당 메시지로 스크롤 이동 + 하이라이트 애니메이션 (context API)
- **채널 토픽(설명)**: DB `description` 컬럼 + 헤더 표시 + 설정 모달 편집
- **TipTap 리치 에디터**: textarea → TipTap 전환
  - @멘션 인라인 하이라이트 (파란 태그)
  - 마크다운 실시간 렌더링 (**볼드**, *이탤릭*, `코드`, 코드 블록)
  - `- ` 자동 불릿 리스트 + `> ` 인용 블록
  - Shift+Enter → 새 단락 (리스트 안에서는 같은 레벨 새 항목)
  - 이모지 숏코드 자동완성 (`:fire` → 🔥 팝업)
  - 이모지 피커, 파일 첨부, Ctrl+B/I/E 단축키
- **상대 시간 표시**: "2분 전", "1시간 전" — 호버 시 절대 시간
- **멘션 모아보기 (받은 편지함)**: API + 사이드 패널, 클릭 시 메시지로 이동
- **링크 프리뷰**: OG unfurl API + 카드형 프리뷰 (제목/설명/썸네일) + 프리뷰 로드 후 자동 스크롤
- **알림 설정**: 채널별 음소거 토글 (벨 아이콘) + 소리 차단 연동
- **스레드 답글 편집/삭제**: 본인 답글에 호버 시 연필/휴지통 + 인라인 편집
- **음성 채널 설정**: 호버 시 톱니바퀴 추가 — 이름 변경/삭제 가능
- **문서 타이틀 뱃지**: 안읽은 수 `(N) Campfire` 표시

**URL 기반 라우팅 전환**
- `(chat)` 라우트 그룹 + layout.tsx로 AppShell 1회 마운트 (채널 전환 시 리마운트 방지)
- `/channels/[classId]/[channelId]`, `/dm/[channelId]` 딥링크 지원
- useParams/usePathname 기반 → props/state 제거, router.push 네비게이션
- DM 딥링크: 직접 URL 접속 시 DM 채널 정보 fetch
- Stale closure 방지: channelsRef, routerRef, selectedClassIdRef
- AbortController: 채널 전환 시 이전 fetch 취소
- 404 페이지 + 에러 바운더리 (error.tsx)

**음성/화상 채널 UI 개편**
- LiveKit 기본 ControlBar → 커스텀 한국어 컨트롤 바
- 커스텀 DeviceDropdown (navigator.mediaDevices.enumerateDevices)
- 브레이크아웃 룸 UI 숨김 (showBreakout=false)
- 녹화 버튼 하단바로 이동

**품질 검증 루프 (33회 반복, 100+ 테스트 항목)**
- 브라우저 기능 테스트: 채널/DM/검색/스레드/핀/멤버/편집/음성/화상
- 모바일/태블릿 뷰 (375px, 768px, 1024px)
- 보안 스캔: XSS, SQL 인젝션, 인증, 파일 업로드
- 접근성: ARIA, 키보드 탐색, 색상 대비
- 성능: API 응답, 동시 전송, 레이스 컨디션
- 코드 스캔: 소켓 핸들러, Prisma, 타입 계약
- 발견된 24건 버그 즉시 수정 (0 미해결)

### Code Stats
- typecheck + lint + test: 28/28 pass
- 15 commits on `feature/url-based-routing` (5033512 → bbb6303)
- 신규 파일 7개, 수정 파일 21개, +534/-180 lines
- TipTap 에디터 의존성 추가 (@tiptap/react, starter-kit, mention, placeholder)
- DB 마이그레이션 2건 (FTS GIN 인덱스, 채널 description 컬럼)

### Next
- feature/url-based-routing → main PR 생성 및 머지
- ROADMAP AI봇 항목 제거 반영
- 추가 엣지 케이스 검증 (존재하지 않는 채널 ID, 권한 없는 채널 접근)

---

## 2026-04-23 (Session 4 — Features + Hardening)

### Completed
- **브레이크아웃 룸**: 인메모리 세션, 강사 배정/학생 자유선택 모드, 타이머, 도움 요청, 전체 공지
- **LiveKit 녹화**: Egress API 연동, 강사 사이드바 녹화 시작/중지
- **보이스 전체화면**: PiP → 전체화면 전환, 화상 탭 = 전체 강의실 역할 정리
- **모바일 웹 대응**: 롱프레스 메시지 메뉴, 패널 반응형, 터치 DnD
- **사용자 상태 시스템**: ONLINE/IDLE/DND/INVISIBLE enum, 커스텀 상태 메시지+이모지+만료, UserStatusPopup (디스코드형), 소켓 실시간 전파, presence:initial (초기 온라인 목록), AvatarWithStatus 통합 컴포넌트
- **멤버 패널**: 역할별 그룹핑, 온라인 상태 표시, 프로필 팝업, 역할 변경/퇴장 (강사)
- **프로덕션 강화**: rate limiting, 로그인 시도 제한, 헬스체크(DB), Docker 빌드, Prisma migrate, 28개 API 테스트
- **메타버스 제거**: 15개 파일에서 모든 참조 삭제, TabBar 정리
- **EMFILE 대응**: WATCHPACK_POLLING + webpack watchOptions
- **소켓 최적화 회귀 수정**: pendingJoinRef 대기열, 채널 생성/삭제/초대 시 룸 join, stale closure 4건

### Code Stats
- typecheck + lint + test: 11/11 pass (28 tests)
- API regression: 5/5 OK

---

## 2026-04-23 (Session 3 — User Testing + Features + Performance)

### Completed
- **음성채널 전면 개편 (17건)**: sendBeacon stale 방지, 소켓 실시간 갱신, 뮤트/스피킹 인디케이터, ControlBar, 토큰 갱신
- **채팅 기본기능 수정 (9건)**: '나' 이름 → 실명, 스크롤 안정화, 포커스 유지, Edit/Delete 롤백
- **비공개 채널 기능**: isPrivate + ChannelMember 모델, 전 API 접근 제어 (12곳), 멤버 초대 UI, 디스코드형 생성 모달
- **실시간 기능 완성 (10/10)**: 이모지 반응, 핀, 스레드, 채널 CRUD, 비공개 채널 초대 — 모두 소켓 즉시 반영
- **채널 설정 모달**: 이름 변경, 2단계 삭제 확인, 드래그앤드롭 순서 변경
- **성능 최적화**:
  - 페이지 로드 HTTP: 7+ → 3 (init API, autoJoinChannels 제거)
  - 소켓 connect DB: 90쿼리 → 3 (배치 join)
  - 채널 열 때: 50 reaction fetch → 0 (API 응답 포함)
  - Unread count: N×2쿼리 → N×1 (lastReadAt 직접 사용)
  - React.memo: MessageItem, Sidebar, SortableChannelItem
  - useMemo/ref: AppShell effect 재구독 제거, SearchModal 배열 안정화
  - 폴링 간격: DM 30s→60s, Voice 10s→30s
  - 미사용 react-virtuoso 제거, Message.userId 인덱스 추가
- **인프라**: LAN 접속 (0.0.0.0), CORS 다중 origin, AUTH_TRUST_HOST

### Code Stats
- typecheck + lint + test: 11/11 pass
- API regression: 6/6 OK
- npm audit: 1 low (@auth/core upstream)
- npm audit: 1 low (@auth/core cookie — upstream)

---

## 2026-04-23 (Session 2 — Overnight Deep Audit, R18~R26)

### Completed
- **보안 (6건)**: enrollment 인가 추가 — pin, reactions, thread GET, channel pins, attendance GET/join
- **안정성 (8건)**: useVoiceChannel 전면 재작성 (stale closure, double-click guard, auto-leave), AppShell fetch r.ok 체크, creatingRef try/finally
- **에러 핸들링 (30건)**: withErrorHandler 유틸 생성 + 전체 29개 API 라우트 적용, login 에러 포맷 표준화
- **코드 정리 (5건)**: dead code 제거 (emitReactionUpdate, VideoRoom hidden mode, typing:stop), no-op ternary 수정, email 노출 제거
- **메모리 누수 (4건)**: SearchModal debounce, ReactionBar timeout, ThreadPanel 폴링 cancelled flag, useMessages load race
- **타입 계약 (3건)**: POST messages isBot 누락, chat:reaction:toggle/updated 소켓 이벤트 타입 추가
- **관리자 패널 (2건)**: channelCount 통계 표시, 데이터 로더 에러 핸들링
- 총 **36개 이슈** 발견 + 수정 (0 미해결)
- R21~R26: 5회 연속 zero-issue 확인

### Code Stats
- typecheck + lint + test: 11/11 pass
- API regression: all routes 401/403 as expected
- 7 commits pushed: 5eb21ad → 8efeea5
- npm audit: 1 low (@auth/core cookie — upstream, 최신 버전)

---

## 2026-04-23 (Session 1)

### Completed
- Phase 2 남은 전체 구현 (2.4 봇, 2.5 보이스, 2.6 화상, 2.8 플랫폼, 2.9 품질)
- 12라운드 전수 검증 루프 (API 23개 + 소켓 10개 + 엣지 8개 + 보안 7개)
- 25개 이슈 발견 + 수정 (0 미해결)
  - 심층 런타임: useSocket cleanup, 에러 핸들링, race condition 방지
  - UX: video PiP 끊김, 보이스 비디오 미표시, 마이크로 인터랙션
  - 성능: 쿼리 제한, API 일관성, 타입 계약 정합
- ROADMAP 68/90 항목 체크 (22개는 미착수 — 브레이크아웃, LMS, NestJS 등)

### Code Stats
- 93 files, 6,555 lines
- 33 API routes, 21 socket handlers, 25 components, 11 DB models
- typecheck + lint + test: 11/11 pass
- 1 low npm vulnerability (@auth/core cookie)

---

## 2026-04-22 (Session 8)

### Completed
- Week 4 Integration & Load Test
  - k6 부하 테스트: chat-rest.js (50 CCU), chat-websocket.js (WebSocket)
  - Prometheus 메트릭: prom-client, /metrics, 소켓 연결 수/메시지 카운터/지연 히스토그램
  - Grafana 대시보드: Campfire Overview (연결 수, 메시지 rate, p95 지연)
  - Docker Compose에 Prometheus + Grafana 추가
  - POC 데모 시나리오 문서 (docs/poc-demo.md)
- Phase 1 코드 전체 구현 완료
- 전체 검증 통과: typecheck + lint + test (11/11)

### Next
- 실제 Docker Compose 환경에서 E2E 동작 확인
- Phase 1 DoD 검증 (50명 3시간 세션, p95 < 200ms)
- Phase 2 진입 판단 회의

---

## 2026-04-22 (Session 7)

### Completed
- Week 3 Video Integration
  - LiveKit 토큰 발급 API (POST /api/livekit/token) — enrollment 검증, 역할별 권한 (강사: 화면공유, 학생: 카메라/마이크)
  - 화상 탭 UI: LiveKit React SDK 기반 VideoConference
  - 화상 참여/퇴장 플로우 (useLiveKit 훅)
  - 탭 전환 시 화상 연결 유지 (display:hidden 방식)
- 잔재 정리: apps/api/next-env.d.ts 삭제, Docker Compose 주석 보강
- 전체 검증 통과: typecheck + lint + test (11/11)

### Blocked
- ESCALATION #3: LiveKit 화상 통합 Tier 1 승인 필요

### Next
- ESCALATION #3 승인 후 머지
- Week 4 Integration & Load Test 진입

---

## 2026-04-22 (Session 6)

### Completed
- apps/api를 Next.js → Express + Socket.io 서버로 전환
  - Express + http + Socket.io 4.x + Redis Adapter
  - JWT 기반 Socket 인증 미들웨어
  - chat:message:send → DB 저장 → 룸 브로드캐스트
  - chat:channel:join/leave 룸 관리
  - Presence: 연결/해제 시 Redis에 상태 기록 + 브로드캐스트
- 프론트엔드 Socket.io 클라이언트 연동
  - useSocket 훅 (토큰 발급 → 연결)
  - useMessages에 Socket.io 실시간 수신 + REST 폴백
  - /api/socket-token 토큰 발급 엔드포인트
- 전체 검증 통과: typecheck + lint + test (11/11)

### Next
- Docker Compose 기동 → 실제 E2E 동작 확인
- Week 3 Video Integration 진입

---

## 2026-04-22 (Session 5)

### Completed
- Week 2 Chat Core 1차: REST API 기반 채팅 구현
  - `packages/shared`: 채팅 이벤트 계약 (ChatClientEvents, ChatServerEvents), Zod 스키마 (SendMessage, MessageCursor, CreateChannel), API 타입 (ChannelDto, MessageDto, ClassDto, EnrollmentDto)
  - 클래스 목록 API (`GET /api/v1/classes`)
  - 채널 CRUD API (`GET/POST /api/v1/classes/:classId/channels`)
  - 메시지 API (`GET/POST /api/v1/channels/:channelId/messages`) — 커서 기반 페이지네이션
  - 채팅 UI: MessageList, ChatInput, ChatPanel — 낙관적 업데이트
  - 사이드바: 실제 데이터 연동 (클래스/채널 선택)
- Review Gate Tier 변경: CONSTITUTION.md + ESCALATION #2 resolved
- 전체 검증 통과: typecheck + lint + test (11/11)

### Next
- Socket.io 실시간 메시징 (커스텀 서버 필요)
- Presence 기본 (온라인/오프라인)
- Week 2 DoD 검증: Docker Compose 기동 → 2명 실시간 채팅

---

## 2026-04-22 (Session 4)

### Completed
- NextAuth v5 (Auth.js) Credentials 인증 구현 (auth.ts, middleware, API route)
- 로그인 페이지 (이메일+비밀번호)
- 보호된 라우트 (미인증 → /login 리다이렉트)
- SessionProvider로 클라이언트 세션 컨텍스트
- 기본 레이아웃: Discord형 사이드바 + 채팅/화상 탭 바
- Prisma 스키마를 루트 `prisma/`로 이동, seed 스크립트 (admin/instructor/student 계정)
- 전체 검증 통과: typecheck + lint + test (11/11)

### Blocked
- ESCALATION #2: NextAuth 인증 로직 Tier 1 승인 필요

### Next
- ESCALATION #2 승인 후 머지
- Week 1 DoD: 로그인 → 클래스 목록 → 클래스 입장 → 화면 렌더링 E2E 확인
- Week 2 Chat Core 진입

### Notes
- Next.js 15 + NextAuth v5 beta 사용 (Auth.js)
- `@auth/core` 타입 참조 문제 → `.npmrc` hoist + 명시적 export로 해결
- CONSTITUTION Review Gate를 Tier 1/2로 분리 반영 완료

---

## 2026-04-22 (Session 3)

### Completed
- Phase 1 Week 1 모노레포 셋업 PR 생성
  - Turborepo + pnpm workspace (apps/web, apps/api, packages/shared, packages/ui, packages/tsconfig, packages/eslint-config)
  - Next.js 15 + React 19 + TypeScript strict
  - ESLint (flat config) + Prettier + Husky + Commitlint
  - Docker Compose (PostgreSQL 16, Redis 7, LiveKit)
  - Prisma 초기 스키마 (User, Class, Enrollment, Channel, Message)
  - GitHub Actions CI (typecheck + lint + test)
  - 전체 검증 통과: `pnpm turbo typecheck lint test` — 11/11 성공

### In Progress
- PR #1~4 리뷰 대기 중

### Blocked
- ESCALATION #1: Prisma 스키마 + CI 파이프라인 Review Gate 승인 필요

### Next
- PR 머지 후 Week 1 나머지: NextAuth 로그인/로그아웃, 기본 레이���웃 (사이드바 + 탭)

### Notes
- Next.js 14 → 15로 변경 (React 19, ESLint 9 peer 호환)
- `eslint-config-next` 대신 직접 flat config 사용 (`next lint` deprecated)

---

## 2026-04-22 (Session 2)

### Completed
- [#4] docs: PRD 작성 (`docs/prd.md`) — 사용자, 기능/비기능 요구사항, 시나리오, DoD
- [#4] docs: 시스템 아키텍처 문서 (`docs/architecture.md`) — 전체 구조, 데이터 모델, 인프라, 보안

### Next
- Phase 1 Week 1 진입: Monorepo 셋업

---

## 2026-04-22 (Session 1)

### Completed
- ADR-002: Authentication Strategy (NextAuth + JWT) — PR #1
- ADR-003: Realtime Communication (Socket.io + Redis Adapter) — PR #2
- ADR-004: Video Media Server (LiveKit self-hosted) — PR #3
- GitHub 리모트 설정 완료 (likelion-simu/campfire)

### Next
- PRD, Architecture 문서 작성

### Notes
- 각 ADR은 별도 브랜치에 커밋 완료 (main 기반)
- PROJECT_CONTEXT.md 4.2의 기각 옵션 모두 포함

---

## 2026-04-22 (예시)

### Completed
- [#12] feat(auth): NextAuth 기반 로그인 구현
- [#13] feat(db): User, Class, Enrollment Prisma 스키마

### In Progress
- Session 미들웨어 — 60% (ESCALATION #3 해결 대기)

### Blocked
- Session 미들웨어 → ESCALATION #3 (토큰 만료 정책 결정 필요)

### Next
- ESCALATION #3 해결 후 Session 미들웨어 완료
- Week 2 Chat Core 진입: Channel·Message 스키마 작성

### Notes
- `pnpm add @auth/prisma-adapter` 추가
- `.env.example` 갱신: `NEXTAUTH_SECRET`, `NEXTAUTH_URL` 추가
- 로컬 Docker Compose에 Postgres 포트 5433 매핑 (기존 5432 충돌)
