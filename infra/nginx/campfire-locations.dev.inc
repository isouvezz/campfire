# Campfire DEV location 정의 — nginx.dev.conf의 LE/selfsigned server block 양쪽에서 include.
# prod campfire-locations.inc 기반, dev 차이:
#   - /livekit/ 제거 — LiveKit는 전용 NLB(campfire-rtc.dev) 직결, nginx 경유 안 함
#   - /prometheus/, /alertmanager/ 제거. /grafana/는 유지(WITH_MONITORING 기본 기동).
#     (정적 호스트명 proxy_pass라 컨테이너 없으면 nginx 起動 실패하므로 반드시 제거)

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

# 정적 파일 캐싱 — web 레플리카 LB
location /_next/static/ {
    set $web_backend web:3000;
    proxy_pass http://$web_backend;
    proxy_cache_valid 200 365d;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

# dev 모니터링: grafana는 deploy-dev.sh가 grafana/prometheus를 기본 기동(CORE_SERVICES).
location /grafana/ {
    proxy_pass http://campfire-grafana:3000/grafana/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
