#!/usr/bin/env python3
"""dmg 스테이플 후 바뀐 바이트에 맞춰 latest-mac.yml의 dmg sha512/size를 갱신.

electron-builder가 생성한 latest-mac.yml은 .app만 공증된 dmg 기준으로 해시를
적어둔다. CI에서 dmg를 notarytool 제출+stapler staple하면 dmg 바이트가 바뀌므로
피드의 dmg 항목(files[].sha512/size, 최상위 path가 dmg면 그 sha512)을 다시 계산해
일치시킨다. (mac 자동업데이트는 zip을 쓰므로 zip 항목은 건드리지 않는다.)

사용: patch_mac_feed.py <latest-mac.yml 경로> <release 디렉터리>
"""
import sys
import glob
import os
import hashlib
import base64

yml_path, rel_dir = sys.argv[1], sys.argv[2]

info = {}
for p in glob.glob(os.path.join(rel_dir, "*.dmg")):
    data = open(p, "rb").read()
    info[os.path.basename(p)] = (
        base64.b64encode(hashlib.sha512(data).digest()).decode(),
        len(data),
    )

cur = None          # files[] 항목 중 현재 dmg url (다음 sha512/size가 이것 소속)
top_dmg = None      # 최상위 path가 dmg면 그 이름 (다음 최상위 sha512 갱신)
out = []
for ln in open(yml_path).read().splitlines():
    s = ln.strip()
    if s.startswith("- url: "):
        name = s[len("- url: "):].strip()
        cur = name if name in info else None
        out.append(ln)
    elif cur and s.startswith("sha512:"):
        out.append(ln[: len(ln) - len(ln.lstrip())] + f"sha512: {info[cur][0]}")
    elif cur and s.startswith("size:"):
        out.append(ln[: len(ln) - len(ln.lstrip())] + f"size: {info[cur][1]}")
        cur = None
    elif s.startswith("path: "):
        name = s[len("path: "):].strip()
        top_dmg = name if name in info else None
        out.append(ln)
    elif top_dmg and not ln.startswith(" ") and s.startswith("sha512:"):
        out.append(f"sha512: {info[top_dmg][0]}")
        top_dmg = None
    else:
        out.append(ln)

open(yml_path, "w").write("\n".join(out) + "\n")
print("patched dmg feed entries:", sorted(info))
