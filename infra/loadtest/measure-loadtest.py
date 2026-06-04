#!/usr/bin/env python3
# 부하 테스트 측정 — prometheus에서 핵심 지표 시계열 출력.
# 인터넷 되는 곳(맥/봇VM) 어디서나: python3 measure-loadtest.py [분, 기본 15]
# 결과: 시각별 참가자/IN·OUT손실/NACK/Quality/CPU + 피크 요약.
import sys, time, json, urllib.request, urllib.parse, datetime

BASE = "https://campfire.likelion.net/prometheus/api/v1/query_range"
MINS = int(sys.argv[1]) if len(sys.argv) > 1 else 15

def qr(expr, start, end, step=30):
    u = BASE + "?" + urllib.parse.urlencode({"query": expr, "start": start, "end": end, "step": step})
    try:
        r = json.load(urllib.request.urlopen(u, timeout=25))["data"]["result"]
    except Exception as e:
        print("쿼리 실패:", e); return {}
    out = {}
    for s in r:
        for ts, v in s["values"]:
            try: fv = float(v)
            except: continue
            if fv != fv: continue
            out[ts] = max(out.get(ts, fv), fv)
    return out

def kst(ts):
    return (datetime.datetime.utcfromtimestamp(ts) + datetime.timedelta(hours=9)).strftime("%H:%M:%S")

end = int(time.time()); start = end - MINS * 60
# 2노드 대응: 참가자/방=클러스터 합산(sum), CPU=가장 바쁜 노드(max by instance), egress=총합.
M = {
    "part": qr("sum(livekit_participant_total)", start, end),
    "rooms": qr("sum(livekit_room_total)", start, end),
    "in":  qr('histogram_quantile(0.95, sum by(le)(rate(livekit_packet_loss_percent_bucket{direction="incoming"}[1m])))', start, end),
    "out": qr('histogram_quantile(0.95, sum by(le)(rate(livekit_packet_loss_percent_bucket{direction="outgoing"}[1m])))', start, end),
    "nack": qr("sum(rate(livekit_nack_total[1m]))", start, end),
    "q10": qr('histogram_quantile(0.10, sum by(le)(rate(livekit_quality_score_bucket[2m])))', start, end),
    "cpu": qr('max(100-(avg by(instance)(rate(node_cpu_seconds_total{mode="idle",role="livekit"}[1m]))*100))', start, end),
    "eg": qr('sum(rate(node_network_transmit_bytes_total{role="livekit"}[1m]))*8/1e6', start, end),
}

print(f"=== 최근 {MINS}분 (참가자>30 구간) ===")
print(f"{'시각':>9} {'참가':>5} {'방':>4} {'IN%':>5} {'OUT%':>6} {'NACK/s':>7} {'Q.p10':>6} {'CPU%':>5} {'egMbps':>7}")
def g(d, ts): return d.get(ts)
for ts in sorted(M["part"]):
    p = M["part"][ts]
    if p < 30: continue
    def f(k, fmt):
        v = M[k].get(ts)
        return (fmt % v) if v is not None else "-"
    print(f"{kst(ts):>9} {p:>5.0f} {f('rooms','%.0f'):>4} {f('in','%.1f'):>5} {f('out','%.2f'):>6} {f('nack','%.0f'):>7} {f('q10','%.2f'):>6} {f('cpu','%.0f'):>5} {f('eg','%.0f'):>7}")

def peak(k):
    items = [(M[k][t], t) for t in M[k] if M["part"].get(t, 0) >= 100]
    return max(items, default=(0, 0))
op, ot = peak("out"); ip, it = peak("in"); np_, nt = peak("nack")
mp = max((M["part"][t] for t in M["part"]), default=0)
print("\n=== 피크 요약 (참가자>=100 구간) ===")
print(f"  최대 참가자:      {mp:.0f}")
print(f"  OUT(downlink) 손실 p95 피크: {op:.2f}% @ {kst(ot)}  ← 실유저 체감 손실")
print(f"  IN(uplink) 손실 p95 피크:    {ip:.2f}% @ {kst(it)}  (높으면 봇 생성기 한계)")
print(f"  NACK/s 피크:      {np_:.0f} @ {kst(nt)}")
print("  * OUT은 0~1% 안정 / 3%+ 반복이면 망 나쁜 사용자 버벅 / IN 높으면 측정 아티팩트")
