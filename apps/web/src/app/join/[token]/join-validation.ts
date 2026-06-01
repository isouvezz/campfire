// 초대링크 가입 폼 클라이언트 검증 — 순수 함수로 분리해 단위테스트.
// 서버(accept route) 규칙과 정렬: 이름 1~30자, 이메일 형식, 비밀번호 8자+.
export const JOIN_MESSAGES = {
  name: '이름을 입력해주세요.',
  nameTooLong: '이름은 30자 이하로 입력해주세요.',
  email: '올바른 이메일 주소를 입력해주세요.',
  passwordShort: '비밀번호는 8자 이상이어야 해요.',
  passwordMismatch: '비밀번호가 일치하지 않아요.',
  passwordMatch: '비밀번호가 일치해요.',
} as const;

export interface JoinFormInput {
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
}

export type JoinFormErrors = Partial<Record<'name' | 'email' | 'password' | 'passwordConfirm', string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateJoinForm(input: JoinFormInput): JoinFormErrors {
  const errors: JoinFormErrors = {};
  const name = input.name.trim();
  if (name.length === 0) errors.name = JOIN_MESSAGES.name;
  else if (name.length > 30) errors.name = JOIN_MESSAGES.nameTooLong;
  if (!EMAIL_RE.test(input.email.trim())) errors.email = JOIN_MESSAGES.email;
  if (input.password.length < 8) errors.password = JOIN_MESSAGES.passwordShort;
  if (input.passwordConfirm !== input.password) errors.passwordConfirm = JOIN_MESSAGES.passwordMismatch;
  return errors;
}

export const hasJoinFormErrors = (errors: JoinFormErrors): boolean => Object.keys(errors).length > 0;
