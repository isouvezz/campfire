import { compare, hash } from 'bcryptjs';

// 사용자 부재·비밀번호 없음일 때도 동일 비용의 bcrypt 비교를 수행하기 위한 더미 해시.
// 이게 없으면 존재하지 않는 이메일은 compare를 건너뛰어 빨리 응답 → 응답시간 차이로
// 계정 존재 여부를 추측하는 timing enumeration(M2)이 가능하다.
// 실제 어떤 비밀번호와도 일치하지 않는다(bcryptjs.hashSync('campfire-timing-guard', 10)).
const DUMMY_HASH = '$2b$10$gyOxSDeNuA6tzDMq.qjQNuIT97CYkoMAXkqo01mMX6zOW2qk7dquy';

/**
 * 비밀번호를 해시와 비교한다. hash가 없으면(사용자 부재·SSO 전용 계정 등) 더미 해시로
 * 비교해 항상 false를 반환하되 동일한 bcrypt 비용을 소모한다 → 응답시간 균일화(M2).
 */
export async function verifyPassword(
  password: string,
  hash: string | null | undefined,
): Promise<boolean> {
  if (!hash) {
    await compare(password, DUMMY_HASH);
    return false;
  }
  return compare(password, hash);
}

/** 비밀번호를 bcrypt로 해싱(cost 10). 회원가입·비번설정 경로에서 사용. */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, 10);
}
