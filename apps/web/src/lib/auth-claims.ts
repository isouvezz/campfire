/**
 * JWT claim 갱신 로직 (auth.ts jwt 콜백의 순수 부분).
 *
 * NextAuth JWT는 로그인 시점 값으로 동결되어, DB에서 표시이름(name)·권한(role)을
 * 바꿔도 해당 사용자가 재로그인하기 전까지 반영되지 않았다. (강의/음성/소켓 토큰이
 * session.user.name을 쓰므로 옛 이름으로 표시되던 버그.)
 *
 * 여기서 TTL(기본 5분) 기반으로 DB 값을 주기적으로 다시 읽어 동기화한다.
 * jwt 콜백은 매 요청 실행되므로, TTL로 DB 조회를 5분에 1회 수준으로 제한한다.
 *
 * NextAuth 초기화(env 의존)와 분리해 단위테스트가 가능하도록 별도 모듈로 둔다.
 */

/** 표시이름·권한을 DB와 재동기화하는 주기. 변경이 최대 이 시간 내 세션에 반영된다. */
export const JWT_CLAIM_TTL_MS = 5 * 60 * 1000;

export interface JwtClaims {
  id?: string;
  role?: string;
  name?: string | null;
  /** 마지막으로 DB와 동기화한 시각(ms). 없으면 stale로 간주(백워드 호환). */
  refreshedAt?: number;
  /** 발급 시점의 세션 버전. DB 값과 불일치하면 무효화(비번 변경 후 세션 폐기, M1). */
  sessionVersion?: number;
}

export interface ClaimUser {
  id: string;
  role?: string | null;
  name?: string | null;
  sessionVersion?: number;
}

export interface ClaimDbUser {
  name: string;
  globalRole: string;
  isActive: boolean;
  sessionVersion: number;
}

/**
 * @param token  현재 토큰 claim (mutate 후 반환)
 * @param user   로그인 직후에만 전달되는 인증 사용자 (이후 호출은 undefined)
 * @param now    현재 시각(ms) — 테스트 주입용
 * @param fetchUser  id로 DB 사용자 조회 (의존성 주입 — 테스트/prisma 분리)
 * @returns 갱신된 claim, 또는 세션 무효화 시 null(삭제·비활성 사용자)
 */
export async function resolveJwtClaims(
  token: JwtClaims,
  user: ClaimUser | undefined,
  now: number,
  fetchUser: (id: string) => Promise<ClaimDbUser | null>,
): Promise<JwtClaims | null> {
  // 로그인: authorize가 이미 DB를 거쳤으므로 그대로 채우고 동기화 시각 기록.
  if (user) {
    token.id = user.id;
    token.role = user.role ?? undefined;
    token.name = user.name ?? undefined;
    token.sessionVersion = user.sessionVersion;
    token.refreshedAt = now;
    return token;
  }

  // 기존 세션: name 부재(옛 토큰) 또는 TTL 초과 시 DB와 재동기화.
  if (token.id) {
    const stale = !token.name || now - (token.refreshedAt ?? 0) > JWT_CLAIM_TTL_MS;
    if (stale) {
      const dbUser = await fetchUser(token.id);
      // 삭제(null)·비활성 사용자 → 세션 무효화. null을 받은 jwt 콜백이 NextAuth에 null을
      // 반환하면 세션 쿠키가 폐기되어 최대 30일짜리 좀비 세션이 끊긴다(H2). 또한 매 요청
      // DB 재조회(thrash)도 무효화로 끝난다.
      if (!dbUser || !dbUser.isActive) {
        return null;
      }
      // 비밀번호 변경/리셋으로 DB 세션 버전이 올라가 토큰의 발급시점 버전과 다르면 무효화(M1).
      // 옛 토큰(sessionVersion 없음)은 백워드 호환으로 통과 — 재로그인/만료 시 버전을 갖게 됨.
      if (typeof token.sessionVersion === 'number' && token.sessionVersion !== dbUser.sessionVersion) {
        return null;
      }
      token.name = dbUser.name;
      token.role = dbUser.globalRole;
      token.refreshedAt = now;
    }
  }

  return token;
}
