#!/usr/bin/env python3
# 현재 LiveKit 참가자 수만 출력 (정리 확인용). 실패 시 -1.
import json, urllib.request
try:
    r = json.load(urllib.request.urlopen(
        "https://campfire.likelion.net/prometheus/api/v1/query?query=sum(livekit_participant_total)",
        timeout=10))["data"]["result"]
    print(int(float(r[0]["value"][1])) if r else 0)
except Exception:
    print(-1)
