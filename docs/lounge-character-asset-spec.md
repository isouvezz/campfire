# 라운지 캐릭터 Sprite Atlas 생성 가이드

> 다른 AI(이미지 생성 모델·디자이너)에게 라운지용 캐릭터 atlas를 요청할 때 그대로 붙여넣어 쓸 수 있는 spec입니다.
>
> 기준 분석 대상: `apps/web/public/lounge/characters/doux.png` (576×24, 24-frame). 신규 캐릭터도 이 양식과 정확히 호환되어야 라운지 캔버스에서 정상 애니메이션됩니다.

---

## 1. 파일 spec (변경 금지)

| 항목 | 값 |
|---|---|
| 포맷 | **PNG (8-bit RGBA, 투명 배경)** |
| 전체 크기 | **576 × 24 px** |
| Frame 크기 | **24 × 24 px** (정사각) |
| Frame 개수 | **24 frame, 한 줄(horizontal strip)로 정렬** |
| Frame 간격 | **0 px** (gap 없이 인접한 frame을 곧바로 이어 붙임) |
| 색 영역 | sRGB |
| 파일명 | 영문 소문자 (예: `cat.png`) |

> ⚠ Atlas는 grid가 **균등**해야 합니다. doux 양식과 단 1픽셀이라도 다르면 frame 경계가 어긋나 캐릭터가 잘려 보입니다.

## 2. Frame index 매핑

| Index | 그룹 | 용도 | 현재 코드 사용 여부 |
|---|---|---|---|
| **0~3** | **IDLE — 정면** | 정면을 바라본 채 미세 호흡·꼬리 흔들기 등 4-frame 루프 | ✅ 사용 중 (`IDLE_FRAMES`) |
| **4~9** | **WALK — 정면** | 정면을 향한 채 걷는 6-frame 루프 (다리·팔 swing) | ✅ 사용 중 (`WALK_FRAMES`) |
| **10~13** | RUN — 정면 | 정면을 향한 채 달리는 4-frame 루프 (걷기보다 더 큰 보폭·역동적) | ⚠ 예약 (향후 구현 예정) |
| **14~17** | EMOTE — 정면 액션 | 손 흔들기·인사·기쁨 표현 등 4-frame 1회성 액션 | ⚠ 예약 |
| **18~21** | IDLE — 측면 | 우측을 바라본 채 idle 4-frame (없어도 됨 — 정면을 좌우 flip해 대체 가능) | ⚠ 예약 |
| **22~23** | EXTRA | 점프·등록 등 자유 액션 2-frame | ⚠ 예약 |

> ✅ **필수**: index 0~9 (IDLE + WALK). 이것만 있으면 라운지에서 일단 정상 동작합니다.
> ⚠ **권장**: 10~23도 채워두면 추후 코드 확장 시(달리기·이모트 등) 추가 디자인 의뢰 없이 바로 사용 가능합니다.
> ❌ **금지**: 빈 frame을 단순 백색으로 두지 마세요. 빈 칸이 필요하면 완전 투명으로 두세요.

## 3. 캐릭터 디자인 가이드

### 캐릭터 자체
- **시점**: 정면 ¾(quarter view) 또는 정면. 너무 사이드면 walk 애니메이션 가독성 떨어짐.
- **크기**: 24×24 frame 안에서 **캐릭터 본체가 약 18~22 px 차지**. 위·아래·좌·우 1~3 px 여유. 너무 크면 다리/팔 swing이 frame 밖으로 나감.
- **머리·몸 비율**: doux 기준 약 1:1.2 (머리가 약간 큰 chibi/SD 비율). 데포르메 가독성 우선.
- **윤곽선**: 1 px 또는 안티엘리어싱 약하게. 24×24에서 그라데이션은 흐리게 보이니 색 면을 단순화.

### 애니메이션 디테일
- **IDLE (0~3)**: 1~2 px 정도의 미세 호흡 + 꼬리/머리 살짝 움직임. 캐릭터 위치는 frame 중앙 고정.
- **WALK (4~9)**: 6 frame으로 1 cycle. 다리 swing 좌→가운데→우→가운데→… + 머리/몸 1 px 위아래 bobbing.
- **RUN (10~13)**: WALK보다 다리 swing 더 큼, 몸이 살짝 앞으로 기울어짐. 4 frame 1 cycle. 캐릭터가 frame을 가로지르지 않고 제자리에서 달리는 모션.

### 색상·스타일
- doux/mort/targ/vita 컬러 팔레트 참고 (단순 채도 높은 면 + 검은 외곽).
- 그림자·하이라이트는 1~2 색 정도만. 픽셀이 작아 디테일이 뭉개짐.
- 배경은 **완전 투명** (alpha=0). 흰색 배경 안 됨.

## 4. 출력 형식 — 다른 AI에 줄 최종 prompt (예시)

> 아래 prompt를 그대로 복사해서 이미지 생성 AI(예: ChatGPT 4o image, Sora, Midjourney + ControlNet 등)에 던지면 됩니다. `{캐릭터 묘사}` 자리에만 원하는 캐릭터 설명을 채우세요.

```text
Create a sprite atlas PNG with EXACT specs below.

OUTPUT FORMAT (strict):
- Single PNG file, 576 × 24 pixels, RGBA, transparent background
- 24 frames laid out in ONE horizontal strip (no gaps between frames)
- Each frame is EXACTLY 24 × 24 pixels (equal grid)
- Pixel-art style, 1-pixel outline, limited palette

CHARACTER:
- {캐릭터 묘사 — 예: "검은 고양이, 큰 눈, chibi/SD 비율, 머리 약간 큼"}
- Centered within each 24×24 cell, leaving 1-3 px margin top/bottom/sides
- All frames use IDENTICAL character (same colors, same proportions)

FRAME LAYOUT (left to right, 0-indexed):
- Frame 0-3 — IDLE, front view: subtle breathing animation, character faces camera, 4-frame loop
- Frame 4-9 — WALK, front view: walking in place facing camera, leg/arm swing visible, 6-frame loop
- Frame 10-13 — RUN, front view: running in place, larger leg swing, slight forward lean, 4-frame loop
- Frame 14-17 — EMOTE, front view: greeting/waving/joy animation, front-facing, 4-frame one-shot
- Frame 18-21 — IDLE, side view (facing right): same breathing as IDLE-front but profile, 4-frame loop
- Frame 22-23 — EXTRA: jump-up + land, front view, 2 frames

REQUIREMENTS:
- Transparent background (alpha=0) — NOT white
- All 24 cells filled with character animation; do NOT leave any cell blank or white
- Frame boundaries are EXACTLY every 24 px starting at x=0
- No padding, no spacing between frames
- Save as PNG with alpha channel
```

## 5. 검수 체크리스트

캐릭터 atlas를 받으면 다음을 확인:

- [ ] PNG 파일이고 정확히 **576 × 24 px**인가 (`sips -g pixelWidth -g pixelHeight cat.png`)
- [ ] 배경이 **완전 투명**인가 (흰색이 섞이지 않았는가)
- [ ] **24개 frame이 균등하게** 들어가 있는가 (x=0, 24, 48, 72, …, 552에서 frame 시작)
- [ ] 정면 IDLE (0~3), 정면 WALK (4~9)가 자연스럽게 루프되는가
- [ ] 캐릭터가 frame 가운데에 있고 잘리지 않는가
- [ ] 24개 모두 동일 캐릭터·동일 색상인가
- [ ] 빈 frame이 흰색이 아닌 투명인가

검수 통과 후 `apps/web/public/lounge/characters/<id>.png` 위치에 저장. 함께 24×24 frame 0을 nearest-neighbor로 48×48로 확대한 `<id>_preview.png`도 같이 만들면(또는 atlas 자체에서 추후 추출 가능) 캐릭터 선택 UI에서 곧바로 사용 가능합니다.

## 6. 코드 등록 위치

검수 통과한 png를 `apps/web/public/lounge/characters/`에 넣은 뒤, `apps/web/src/features/lounge/lib/lounge-presets.ts`의 `CHARACTER_PRESETS` 배열에 항목 추가:

```ts
{
  id: '<영문 id>',
  label: '<한국어 라벨>',
  spritePath: '/lounge/characters/<id>.png',
  previewPath: '/lounge/characters/<id>_preview.png',
},
```

라운지 캐릭터 선택 UI에서 자동으로 새 캐릭터가 노출됩니다.

## 부록 — 분석 출처

이 가이드는 기존 `doux.png`(576×24, 24-frame, 정면 IDLE + 정면 WALK + 측면 walk 패턴) atlas의 frame layout과 코드의 `IDLE_FRAMES`/`WALK_FRAMES` 상수(`apps/web/src/features/lounge/lib/animation-state.ts`)를 기준으로 작성되었습니다. 코드가 사용하지 않는 frame 10~23 영역의 용도는 향후 확장 가능성을 고려해 RUN·EMOTE·측면 idle·EXTRA로 권장 매핑한 것이며, 실제 코드 사용 시점에는 `animation-state.ts`에 해당 인덱스 상수를 추가하면 됩니다.
