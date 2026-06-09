/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['@campfire/shared', '@campfire/ui'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
      { protocol: 'http', hostname: 'localhost' },
    ],
  },
  async headers() {
    const isDev = process.env.NODE_ENV !== 'production';
    const connectSrc = isDev
      ? "connect-src 'self' ws: wss: http: https:"
      : "connect-src 'self' wss: https:";
    const csp = [
      "default-src 'self'",
      // 'wasm-unsafe-eval' / cdn.jsdelivr.net — @livekit/track-processors가 사용하는 MediaPipe wasm 로드용
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      // https: — OCI Object Storage presigned URL(녹화 영상) 재생 허용. img-src와 동일 패턴.
      // 없으면 캡처 모니터링/녹화 탭의 <video>가 CSP에 차단돼 재생이 안 됨(admin은 동일 사유로 기수정).
      "media-src 'self' blob: data: https:",
      "font-src 'self' data:",
      "worker-src 'self' blob:",
      connectSrc,
      "frame-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
          { key: 'Content-Security-Policy', value: csp },
        ],
      },
    ];
  },
};

export default nextConfig;
