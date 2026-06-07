import { describe, it, expect } from 'vitest';
import { maskProfanity, scanProfanity, formatProfanitySlackPayload, PROFANITY_WORDS } from './profanity-filter';

describe('maskProfanity', () => {
  it('기본 한국어 비속어를 같은 길이 *로 마스킹한다', () => {
    expect(maskProfanity('시발 진짜')).toBe('** 진짜');
  });
  it('매칭 구간만 치환하고 주변 텍스트는 보존한다', () => {
    expect(maskProfanity('이 병신아 그만해')).toBe('이 **아 그만해');
  });
  it('글자 사이 공백 우회를 마스킹한다', () => {
    expect(maskProfanity('시 발')).toBe('***');
  });
  it('글자 사이 숫자/특수문자 우회를 마스킹한다', () => {
    expect(maskProfanity('시1발')).toBe('***');
    expect(maskProfanity('시.발')).toBe('***');
  });
  it('자음 약어를 마스킹한다', () => {
    expect(maskProfanity('ㅅㅂ 뭐야')).toBe('** 뭐야');
  });
  it('영문 욕설을 대소문자 무시하고 마스킹한다', () => {
    expect(maskProfanity('Fuck you')).toBe('**** you');
  });
  it('한 문장 내 여러 비속어를 모두 마스킹한다', () => {
    expect(maskProfanity('시발 병신')).toBe('** **');
  });
  it('비속어를 부분 포함하는 정상어는 가리지 않는다 (false positive)', () => {
    expect(maskProfanity('출발 준비 끝')).toBe('출발 준비 끝');
    expect(maskProfanity('병실로 가세요')).toBe('병실로 가세요');
  });
  it('빈 문자열과 일반 문장은 원문 그대로 반환한다', () => {
    expect(maskProfanity('')).toBe('');
    expect(maskProfanity('안녕하세요 반갑습니다')).toBe('안녕하세요 반갑습니다');
  });
  it('주입된 목록을 사용한다 (주입형 설계)', () => {
    expect(maskProfanity('금칙어 테스트', ['금칙어'])).toBe('*** 테스트');
  });
  it('빈 목록을 주입하면 원문 그대로 반환한다', () => {
    expect(maskProfanity('시발', [])).toBe('시발');
  });
});

describe('scanProfanity', () => {
  it('비속어가 있으면 masked와 matches를 함께 반환한다', () => {
    const result = scanProfanity('시발 진짜');
    expect(result.masked).toBe('** 진짜');
    expect(result.matches).toEqual(['시발']);
  });
  it('여러 비속어를 모두 matches에 담는다', () => {
    const result = scanProfanity('시발 병신');
    expect(result.matches).toEqual(['시발', '병신']);
  });
  it('정상 문장은 matches가 빈 배열이고 원문 보존', () => {
    const result = scanProfanity('안녕하세요');
    expect(result.masked).toBe('안녕하세요');
    expect(result.matches).toEqual([]);
  });
});

describe('PROFANITY_WORDS', () => {
  it('비어있지 않다', () => {
    expect(PROFANITY_WORDS.length).toBeGreaterThan(0);
  });
});

describe('확장 목록 — 카테고리별 매칭', () => {
  // 각 카테고리에서 대표 비속어가 마스킹되는지 (목록 보강 회귀 방지)
  it.each([
    ['시발 짜증나', '욕설'],
    ['개새끼야', '인격비하'],
    ['존나 빡친다', '강조욕설'],
    ['미친놈아', '인격비하'],
    ['한남충 진짜', '젠더비하'],
    ['틀딱충 꺼져', '세대비하'],
    ['빨갱이래', '정치혐오'],
    ['좌좀 수꼴', '정치혐오'],
    ['쪽바리 깜둥이', '인종차별'],
    ['전라디언', '지역차별'],
    ['ㅅㅂ 뭐야', '자음약어'],
    ['fuck you', '영문'],
  ])('"%s" (%s)에서 비속어가 마스킹된다', (sentence) => {
    expect(scanProfanity(sentence).matches.length).toBeGreaterThan(0);
  });
});

describe('확장 목록 — false positive 방어 (정상 문장은 변형되지 않는다)', () => {
  // 부분매칭 방식이라 일상어·동사활용형과의 충돌을 회귀 테스트로 봉인한다.
  it.each([
    '출발 준비 끝',
    '병실로 가세요',
    '3개년 계획을 세웠습니다',
    '강아지가 새끼를 낳았어요',
    '오늘은 일찍 자지마',
    '그 영상 보지마세요',
    '껌을 씹어도 되나요',
    '곤충의 변태 과정을 배웠다',
    '시바견은 정말 귀엽다',
    '한남동에서 만나요',
    '급식이 충분히 나왔어요',
    '설명 충분히 들었습니다',
    '홍어무침은 별미다',
    '짜장면 곱빼기 시켰다',
    '충전기 좀 빌려주세요',
    '진지하게 충고해줄게',
    '안녕하세요 반갑습니다',
    '회의 자료 정리했습니다',
    '프로젝트 진행 상황 공유합니다',
    '오늘 발표 자료 보내드릴게요',
  ])('"%s"는 원문 그대로 반환된다', (sentence) => {
    expect(maskProfanity(sentence)).toBe(sentence);
  });
});

describe('formatProfanitySlackPayload', () => {
  const info = {
    authorName: '홍길동',
    channelName: '일반',
    original: '시발 진짜',
    matches: ['시발'],
    link: 'https://campfire.likelion.net/c/cls1/chat/ch1?msg=m1',
  };

  it('작성자·채널·원문·걸린단어·딥링크가 본문에 포함된다', () => {
    const { text } = formatProfanitySlackPayload(info);
    expect(text).toContain('홍길동');
    expect(text).toContain('일반');
    expect(text).toContain('시발 진짜');
    expect(text).toContain('시발');
    expect(text).toContain('https://campfire.likelion.net/c/cls1/chat/ch1?msg=m1');
  });
});
