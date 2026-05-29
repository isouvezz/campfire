import jwt from 'jsonwebtoken';

/** 핸드오프 토큰 검증 실패. 사유는 로깅용으로만 쓰고 사용자에겐 노출하지 않는다. */
export class HandoffTokenError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'HandoffTokenError';
  }
}

export interface LikelionHandoffClaims {
  /** likelion userId (외부 식별자) */
  sub: string;
  email: string;
  name: string;
  /** 입장할 campfire class id (선택) */
  classId?: string;
  /** likelion role (선택, 매핑용) */
  role?: string;
  iat: number;
  exp: number;
  /** 1회용 보장용 토큰 id */
  jti: string;
}

/**
 * likelion 핸드오프 토큰을 HS256으로 검증하고 claim을 반환한다.
 * 서명·만료(exp)·형식·필수 claim을 모두 확인한다. jti 1회용 소비는 별도(jti-store).
 *
 * @param token  ?t= 로 전달된 JWT
 * @param secret 공유 시크릿 (env.sso.likelionSecret())
 * @param nowMs  현재 시각(ms) — 테스트 주입용. jsonwebtoken에는 초 단위로 전달.
 */
export function verifyLikelionToken(token: string, secret: string, nowMs: number): LikelionHandoffClaims {
  let decoded: unknown;
  try {
    decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: Math.floor(nowMs / 1000),
    });
  } catch (err) {
    throw new HandoffTokenError(err instanceof Error ? err.message : 'verify failed');
  }

  if (typeof decoded !== 'object' || decoded === null) {
    throw new HandoffTokenError('payload is not an object');
  }
  const c = decoded as Record<string, unknown>;
  const sub = typeof c['sub'] === 'string' ? c['sub'] : typeof c['sub'] === 'number' ? String(c['sub']) : undefined;
  if (!sub) throw new HandoffTokenError('missing sub');
  if (typeof c['email'] !== 'string' || c['email'].length === 0) throw new HandoffTokenError('missing email');
  if (typeof c['name'] !== 'string' || c['name'].length === 0) throw new HandoffTokenError('missing name');
  if (typeof c['jti'] !== 'string' || c['jti'].length === 0) throw new HandoffTokenError('missing jti');
  // exp 필수: jsonwebtoken은 exp가 없으면 만료 검증을 건너뛴다. exp 없는 토큰은 jti 1회용
  // TTL이 만료된 뒤 무기한 재사용 가능하므로(replay) 반드시 요구한다.
  if (typeof c['exp'] !== 'number') throw new HandoffTokenError('missing exp');

  return {
    sub,
    email: c['email'],
    name: c['name'],
    classId: typeof c['classId'] === 'string' ? c['classId'] : undefined,
    role: typeof c['role'] === 'string' ? c['role'] : undefined,
    iat: typeof c['iat'] === 'number' ? c['iat'] : 0,
    exp: c['exp'],
    jti: c['jti'],
  };
}
