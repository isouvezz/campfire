# RUNBOOK: STT 슬롯 일별 정리 (고아 슬롯 누수 안전망)

## 배경 / 문제

STT 슬롯 반환(`releaseSlot`)은 **LiveKit `room_finished` webhook** 과 **`/api/v1/stt/upload-complete`** 에서만 호출된다. 그래서 다음 경우 `stt:slots:{dagloId}` SET에 **고아 슬롯이 누적**된다:

- 부하테스트 룸(`loadtest-*`, `pintest-*`) — LiveKit webhook을 안 거침
- 비정상 종료(크래시·네트워크) — `room_finished`가 안 옴
- 코스의 daglo 이동(failover, 또는 sticky 수동 삭제 후 재배정) — **옛 daglo 슬롯이 안 빠짐**

→ 같은 코스가 여러 daglo 슬롯을 점유 → 풀이 실제보다 일찍 `POOL_FULL`.

(실측 2026-06-10: `cls-loadtest-1`이 `stt:slots:daglo-1`·`stt:slots:daglo-5` 양쪽에 잔존.)

## 해결 — 매일 KST 04:00 정리

`infra/scripts/stt-slot-cleanup.sh`가 STT의 **ephemeral state**(`stt:slots:*` / `stt:assignment:*` / `stt:segment-seq:*`)를 비운다. **풀 정의(`stt:pool`)는 보존**(다음 사용 시 env로 재seed).

- **안전**: slot SET 삭제는 진행 중 전사(활성 WS)에 영향 없음 — 재연결 시 sticky/풀이 재배정. KST 04:00은 강의 0 시간대라 더욱 안전.
- 멱등. 수동 실행도 가능: `bash infra/scripts/stt-slot-cleanup.sh`

## 설치 (web 호스트 crontab, 시스템 TZ=UTC)

```cron
0 19 * * * /opt/campfire/infra/scripts/stt-slot-cleanup.sh >> /var/log/campfire-stt-cleanup.log 2>&1 # campfire-stt-slot-cleanup
```

- **UTC 19:00 = KST 04:00.** (backup `0 18` UTC / cleanup-old-logs 와 함께 새벽 배치)
- `sudo crontab -e`로 추가. 로그: `/var/log/campfire-stt-cleanup.log`.

## 검증

```bash
# 수동 1회 실행
bash /opt/campfire/infra/scripts/stt-slot-cleanup.sh
# 정리 후 — slots/assignment 비고, pool은 남아야
docker exec campfire-redis redis-cli KEYS 'stt:slots:*'        # (비어야)
docker exec campfire-redis redis-cli GET stt:pool             # (보존돼야 — 또는 다음 사용 시 재seed)
```

## 근본 개선 (후속, 선택)

이 cron은 안전망이다. 근본적으로는 `releaseSlot` 호출 경로를 늘리거나(예: 세션 토큰 만료/하트비트 기반 reaper), daglo 재배정 시 옛 슬롯을 명시 release하면 누수 자체가 준다. 현재는 일별 정리로 충분.
