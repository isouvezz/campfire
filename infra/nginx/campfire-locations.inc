# Campfire location 정의 — nginx server block(LE 도메인 + selfsigned fallback) 양쪽에서 include.

# Next.js 프론트엔드 — web 레플리카 LB(도커 DNS 변수 proxy_pass, 매 요청 재해석)
location / {
    set $web_backend web:3000;
    proxy_pass http://$web_backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 86400;
}

# Socket.io API 서버
location /socket.io/ {
    proxy_pass http://api/socket.io/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 86400;
    proxy_send_timeout 86400;
    # WebSocket frame 즉시 전달 — buffering 시 burst에서 backpressure로 연결 끊김 발생
    proxy_buffering off;
    proxy_request_buffering off;
    tcp_nodelay on;
}

# LiveKit WebSocket 프록시 (wss → ws).
# upstream livekit_backend 블록의 server 라인은 deploy.sh가 .env의 LIVEKIT_PRIVATE_IPS
# (콤마 구분 multi-node) 또는 LIVEKIT_PRIVATE_IP (단일 노드 backward-compat)로 치환.
# LiveKit Redis가 room→node sticky를 처리하므로 nginx는 단순 round-robin OK.
# 변경 누락 시 nginx 시작 실패 (resolve 안됨). 의도적 fail-fast.
location /livekit/ {
    proxy_pass http://livekit_backend/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 86400;
    proxy_send_timeout 86400;
    # 50+ publisher signaling burst에서 buffering이 backpressure 유발 → 연결 끊김.
    # WebSocket frame은 buffer 거치지 않고 즉시 전달해야 안정.
    proxy_buffering off;
    proxy_request_buffering off;
    tcp_nodelay on;
}

# Admin Dashboard
location /admin {
    proxy_pass http://campfire-admin:3002;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

# Grafana
location /grafana/ {
    proxy_pass http://campfire-grafana:3000/grafana/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

# Prometheus (internal only — consider restricting access)
location /prometheus/ {
    proxy_pass http://campfire-prometheus:9090/prometheus/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}

# AlertManager UI (internal only — Slack/email 정책 결정 전엔 알림 미발송)
location /alertmanager/ {
    proxy_pass http://campfire-alertmanager:9093/alertmanager/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}

# 정적 파일 캐싱 — web 레플리카 LB
location /_next/static/ {
    set $web_backend web:3000;
    proxy_pass http://$web_backend;
    proxy_cache_valid 200 365d;
    add_header Cache-Control "public, max-age=31536000, immutable";
}
