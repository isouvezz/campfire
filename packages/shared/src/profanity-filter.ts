/**
 * 비속어 마스킹 + 감지 (서버전용, 채팅 메시지 본문).
 * 목록 주입형 순수함수 — words 생략 시 내부 정적 목록 사용.
 * 향후 어드민 DB 관리형으로 확장 시 호출부에서 words를 주입하도록만 바꾼다.
 */

// 보수적으로 큐레이션된 정적 목록.
//
// ⚠️ 매칭은 "부분 문자열" 방식(단어 경계 없음)이다. 따라서 비속어가 정상어/동사
// 활용형의 부분으로 들어가면 오탐(false positive)한다. 단어를 추가할 때는 반드시
// 일상어와 겹치지 않는지 확인할 것. 아래 단어들은 충돌 때문에 "의도적으로 제외"했다:
//   보지/자지(→ "보지마"/"자지마"), 씹(→ "씹다"), 따먹(→ "따먹다"),
//   변태(→ 곤충 변태), 시바(→ 시바견), 한남(→ 한남동), 개년(→ "N개년"),
//   짱깨·홍어(→ 음식명), 급식충·설명충(→ "급식/설명 충분히"),
//   충/새끼/미친 단독(→ 곤충·새끼손가락·감탄 용법)
// 이들을 거르려면 단어 경계를 구분하는 매칭 개선이 필요하다(후속 과제).
export const PROFANITY_WORDS: string[] = [
  // 욕설 (핵심)
  '시발', '씨발', '시팔', '씨팔', '씨발놈', '시발놈', '씨발년', '시발년',
  '씨바', '시벌', '씨벌', '쉬발', '슈발', '개시발',
  '좆', '좆같', '좆까', '존나', '존나게', '졸라',
  '지랄', '지랄났', '개지랄', '닥쳐', '닥치고', '꺼져', '꺼지라', '엿같', '엿먹어',
  // 인격 비하
  '개새끼', '개색끼', '개세끼', '개쉐이', '개자식', '개놈', '개소리', '개수작', '개차반', '개망나니',
  '이새끼', '저새끼', '그새끼', '니새끼', '쌍놈', '쌍년', '잡놈', '잡년', '호로새끼', '후레자식',
  '병신', '븅신', '빙신', '병신새끼', '미친놈', '미친년', '미친새끼', '또라이', '돌아이',
  '등신', '머저리', '저능아', '정신병자', '애자',
  // 자음 약어
  'ㅅㅂ', 'ㅆㅂ', 'ㅄ', 'ㅂㅅ', 'ㅈㄴ', 'ㅈㄹ', 'ㄲㅈ', 'ㄷㅊ', 'ㅁㅊ', 'ㄱㅅㄲ',
  // 젠더/세대 비하
  '김치녀', '된장녀', '김치남', '한남충', '한녀', '맘충', '틀딱', '틀딱충', '보슬아치',
  // 커뮤니티/정치 혐오
  '일베', '일베충', '메갈', '메갈리아', '워마드', '빨갱이', '좌빨', '좌좀', '수꼴', '꼴통', '종북', '토착왜구', '개돼지',
  // 지역/인종 차별
  '쪽바리', '쪽발이', '깜둥이', '떼놈', '되놈', '짱골라', '전라디언', '똥남아', '코쟁이',
  // 성적 비속어 (저충돌만)
  '강간', '야동', '씹새', '씹창', '씹할', '씹새끼',
  // 영문
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bullshit', 'bitch',
  'asshole', 'bastard', 'dick', 'pussy', 'cunt', 'nigger', 'retard', 'faggot',
];

// 글자 사이에 끼어드는 흔한 우회문자(공백·숫자·일부 특수문자) 0개 이상 허용.
// 문자 클래스 내부라 대부분 리터럴이며, '-'는 마지막에 두어 범위로 해석되지 않게 한다.
const SEPARATOR = '[\\s\\d._*~^-]*';

function escapeRegExp(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPattern(words: string[]): RegExp | null {
  const valid = words.filter((w) => w.length > 0);
  if (valid.length === 0) return null;
  const alternatives = valid.map((word) =>
    word
      .split('')
      .map((ch) => escapeRegExp(ch))
      .join(SEPARATOR),
  );
  return new RegExp(`(${alternatives.join('|')})`, 'gi');
}

// 기본 목록 정규식은 모듈 로드 시 1회만 컴파일(핫패스 성능).
const DEFAULT_PATTERN = buildPattern(PROFANITY_WORDS);

export interface ScanResult {
  masked: string;
  matches: string[];
}

export function scanProfanity(text: string, words?: string[]): ScanResult {
  if (!text) return { masked: text, matches: [] };
  const pattern = words ? buildPattern(words) : DEFAULT_PATTERN;
  if (!pattern) return { masked: text, matches: [] };
  const matches: string[] = [];
  // 전역 정규식이지만 String.replace는 매 호출 lastIndex를 리셋하므로 재사용해도 안전.
  const masked = text.replace(pattern, (match) => {
    matches.push(match);
    return '*'.repeat(match.length);
  });
  return { masked, matches };
}

export function maskProfanity(text: string, words?: string[]): string {
  return scanProfanity(text, words).masked;
}

export interface ProfanitySlackInfo {
  authorName: string;
  channelName: string;
  original: string;
  matches: string[];
  link: string;
}

export function formatProfanitySlackPayload(info: ProfanitySlackInfo): { text: string } {
  const text = [
    ':warning: *비속어 감지*',
    `• 작성자: ${info.authorName}`,
    `• 채널: ${info.channelName}`,
    `• 걸린 단어: ${info.matches.join(', ')}`,
    `• 원문: ${info.original}`,
    `• 바로가기: ${info.link}`,
  ].join('\n');
  return { text };
}
