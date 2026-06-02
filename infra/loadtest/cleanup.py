#!/usr/bin/env python3
# 봇 4대의 모든 lk perf job을 agent API로 정리 (loadtest-1에서 SSH 없이 동작).
# 사용: LOADTEST_AGENT_SECRET=... python3 cleanup.py
import json, os, urllib.request
SECRET = os.environ.get("LOADTEST_AGENT_SECRET", "")
BOTS = {"loadtest-1": "10.0.1.171", "loadtest-2": "10.0.1.214",
        "loadtest-3": "10.0.1.212", "loadtest-4": "10.0.1.254"}
def call(ip, path, method="GET"):
    req = urllib.request.Request(f"http://{ip}:8080{path}", method=method,
                                 headers={"Authorization": f"Bearer {SECRET}"})
    return urllib.request.urlopen(req, timeout=5)
total = 0
for name, ip in BOTS.items():
    try:
        st = json.load(call(ip, "/status"))
        jobs = st.get("runningJobs", [])
        for j in jobs:
            try:
                call(ip, f"/jobs/{j['id']}", "DELETE").read(); total += 1
            except Exception as e:
                print(f"  {name} {j['id']} 삭제실패: {e}")
        print(f"{name}: {len(jobs)} jobs 정리")
    except Exception as e:
        print(f"{name}: 접속실패 {e}")
print(f"총 {total} jobs DELETE")
