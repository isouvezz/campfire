# 플랜: Grafana LiveKit 노드 부하 대시보드 (Stat 카드 + 추세)

> 작성 2026-06-03 / 목표: livekit-1·2(및 향후 N대) 노드별 부하를 Grafana에서 **한눈에 비교** + 추세 관측

---

## 현황 (이미 갖춰진 것 — 새로 안 만들어도 됨)

- `infra/grafana/dashboards/livekit-cluster.json` — 17개 패널(노드별 room/참가자/CPU/대역폭/패킷손실/RTT/jitter 등), `host` 라벨로 노드 분리.
- Prometheus `livekit` job — `file_sd_configs`(`/etc/prometheus/targets/livekit-*.json`), 30초 자동 reload, 포트 6789 방화벽 허용(subnet).
- 대시보드는 JSON 코드 관리 + Grafana provisioning 자동 로드.

## 갭 (이번에 메울 것)

1. **livekit-2가 Prometheus targets에 미등록** → 지금 Grafana엔 livekit-1만 보임. (livekit-2는 떠 있어 메트릭은 6789로 노출 중, target만 추가하면 즉시 수집)
2. **"부하 한눈에" 요약 뷰 부재** → 기존 17패널은 추세 그래프(상세 분석용). 노드별 현재 부하를 색상으로 즉시 비교하는 Stat 카드가 없음.

---

## 작업 1 — Prometheus targets에 livekit-2 등록

> targets JSON은 `.gitignore`(운영 IP 보호)라 **서버에서 직접 수정**. livekit-2 정상 동작 중이라 분산 완성과 무관하게 **지금 적용 가능**.

web-1(`152.70.246.166`)의 `/opt/campfire/infra/prometheus/targets/` 3개 파일에 livekit-2(priv `10.0.1.157`) 엔트리 추가:

**`livekit-livekit.json`** (포트 6789)
```json
[
  {"targets": ["10.0.1.188:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}},
  {"targets": ["10.0.1.157:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}
]
```
**`node-exporter-livekit.json`** (포트 9100) / **`cadvisor-livekit.json`** (포트 8080) — 동일 패턴으로 두 노드 엔트리.

반영:
```bash
# 편집 후 (또는 scp), Prometheus가 30초 내 자동 reload. 즉시 원하면:
ssh ubuntu@152.70.246.166 'docker exec campfire-prometheus kill -HUP 1'
# 확인: Targets에 livekit-2 UP, Grafana 기존 17패널에 campfire-livekit-2 시리즈 등장
```

⚠️ **host 라벨 명명 일관성**: 기존이 `campfire-livekit-1`이면 2번도 `campfire-livekit-2`로. (LiveKit 메트릭 자체엔 node 라벨이 없어 Prometheus target의 `host` 라벨이 유일한 구분자)

---

## 작업 2 — Stat 카드 요약 행 추가 (`livekit-cluster.json` 상단)

기존 대시보드 **맨 위에 Row("노드 부하 한눈에")** 추가. 각 Stat 패널은 `by (host)` 멀티시리즈라 노드 수만큼 타일 자동 분할 + 임계색.

### 패널 4개 spec

| 패널 | PromQL | 단위 | 임계(thresholds) |
|------|--------|------|-----------------|
| **CPU per node** | `rate(process_cpu_seconds_total{job="livekit"}[2m]) * 100` | percent | 🟢0 / 🟡70 / 🔴85 |
| **참가자 per node** | `livekit_participant_total{job="livekit"}` | short | 🟢0 / 🟡150 / 🔴180 (max 200) |
| **대역폭 per node** | `sum by (host) (rate(livekit_packet_bytes{job="livekit"}[2m])) * 8` | bps | 🟢0 / 🟡350M / 🔴450M (≈500M 한계) |
| **Active Rooms per node** | `livekit_room_total{job="livekit"}` | short | 정보성(🟢) |

공통 Stat 패널 옵션:
- `legendFormat: "{{host}}"`, reduceOptions `calcs: ["lastNotNull"]`, `values: false`(노드별 1타일)
- `colorMode: "value"` 또는 `"background"`(배경색으로 더 눈에 띄게), `graphMode: "area"`(미니 스파크라인)
- `orientation: "horizontal"`

> 임계값은 ADR-005/기존 패널 기준치(CPU 70%, 참가자 200/노드, 대역폭 ~500Mbps)에서 가져옴. 운영하며 조정.

### 반영 방법 (전체 재배포 불필요)
Grafana는 provisioning 경로를 watch하므로 **JSON만 서버에 반영하면 자동 로드**:
```bash
scp infra/grafana/dashboards/livekit-cluster.json ubuntu@152.70.246.166:/opt/campfire/infra/grafana/dashboards/
# (compose가 해당 경로를 grafana 컨테이너에 마운트 → 수십 초 내 반영)
```
→ `deploy.sh` 전체 재배포가 아니라 **이 파일만 scp**라, 5시간 테스트 중에도 livekit-1에 영향 없이 안전.
→ JSON은 git에도 커밋(코드 관리 원칙).

---

## 순서 & 검증

1. (지금 가능) 작업 1 — targets 3파일에 livekit-2 추가 → reload → Grafana에 livekit-2 시리즈 확인
2. (지금 가능) 작업 2 — `livekit-cluster.json`에 Stat Row 추가 → scp → Grafana 상단 카드 확인 (테스트 무관)
3. 검증: Stat 카드에 **livekit-1·2 두 타일**, 임계색 정상. 추세 그래프에도 2노드 라인.
4. git 커밋: `livekit-cluster.json` 변경 (targets JSON은 gitignore라 제외)

## 주의
- 작업 1·2 모두 **읽기/모니터링 추가**라 운영 트래픽·테스트에 영향 없음 (livekit 재시작 불필요).
- 분산 완성(STEP 1.5 db 통일) 전이라도 적용 가능 — 오히려 적용해두면 db 통일 후 **부하가 두 노드로 분배되는 과정**을 이 대시보드로 관측 가능.
- LiveKit 메트릭의 정확한 라벨/존재는 실제 `curl http://10.0.1.157:6789/metrics`로 검증 후 PromQL 확정 권장(특히 `livekit_packet_bytes` direction 라벨 유무).
