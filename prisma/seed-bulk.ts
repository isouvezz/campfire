/**
 * Bulk seed for staging/production realism testing.
 *
 * Spec: docs/superpowers/specs/2026-04-29-bulk-seed-data-design.md
 *
 * Usage:
 *   pnpm tsx prisma/seed-bulk.ts --dry-run
 *   SEED_BULK_CONFIRM=yes-production pnpm tsx prisma/seed-bulk.ts
 */
import { PrismaClient, GlobalRole, ClassRole, ChannelType, Prisma } from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

// ─── Configuration ─────────────────────────────────────

type ClassSpec = {
  classCode: string;
  id: string;
  name: string;
  description: string;
  studentCount: number;
  generalMessageCount: number;
};

const CLASS_SPECS: ClassSpec[] = [
  {
    classCode: 'bk5',
    id: 'cls-backend-5',
    name: '백엔드 부트캠프 5기',
    description: 'Java/Spring 기반 백엔드 부트캠프 5기 과정입니다.',
    studentCount: 45,
    generalMessageCount: 3000,
  },
  {
    classCode: 'da3',
    id: 'cls-data-3',
    name: '데이터분석 과정 3기',
    description: 'Python·SQL 기반 데이터 분석 과정 3기입니다.',
    studentCount: 40,
    generalMessageCount: 3000,
  },
  {
    classCode: 'ai2',
    id: 'cls-ai-2',
    name: 'AI 풀스택 2기',
    description: 'LLM·풀스택 통합 트랙 2기입니다.',
    studentCount: 35,
    generalMessageCount: 800,
  },
  {
    classCode: 'ux1',
    id: 'cls-ux-1',
    name: 'UX 디자인 부트캠프 1기',
    description: '사용자 경험 디자인 부트캠프 1기입니다.',
    studentCount: 30,
    generalMessageCount: 0,
  },
];

const CHANNEL_SPECS: Array<{ key: string; name: string; type: ChannelType; position: number }> = [
  { key: 'general', name: '일반', type: ChannelType.TEXT, position: 0 },
  { key: 'announce', name: '공지', type: ChannelType.ANNOUNCEMENT, position: 1 },
  { key: 'questions', name: '질문', type: ChannelType.TEXT, position: 2 },
  { key: 'free', name: '자유', type: ChannelType.TEXT, position: 3 },
  { key: 'assignment', name: '과제', type: ChannelType.TEXT, position: 4 },
  { key: 'voice-class', name: '강의실', type: ChannelType.VOICE, position: 5 },
  { key: 'voice-study', name: '스터디룸', type: ChannelType.VOICE, position: 6 },
];

const STUDENT_NAMES = [
  '김민준', '이서연', '박지호', '최예린', '정도윤', '강하은', '윤시우', '임하린',
  '한주원', '조은우', '오서아', '신유준', '송다윤', '권태민', '황지유', '안로아',
  '서지안', '홍이안', '문수아', '배예준', '백시현', '유주아', '남도현', '구윤서',
  '심지율', '곽재이', '노아인', '장리아', '전하준', '고서진', '주은채', '석민서',
  '하리원', '민서윤', '류재이', '진예원', '봉지환', '원시온', '도해린', '명지우',
  '천이루', '편지환', '함소율', '소민찬', '추하윤', '제유나', '명하린', '독고은우',
  '복지환', '독지유',
];

// 보조강사·매니저·멘토 — 5종 ClassRole 분포를 위해 클래스마다 3명을 배치
const HELPER_NAMES = {
  ASSISTANT: ['김보조', '이조교', '박조교', '최보조', '정보조'],
  MANAGER: ['윤매니저', '강매니저', '한매니저', '서매니저'],
  MENTOR: ['최멘토', '정멘토', '오멘토', '임멘토'],
} as const;
const INSTRUCTOR_NAMES = ['김강사', '이교수', '박강사', '최강사'];

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🎉', '🤔', '🙌', '🔥', '👀'];

// 한국어 메시지 풀 — 자연스러운 길이 분포
const MESSAGE_POOL: string[] = [
  '안녕하세요! 오늘도 화이팅입니다 💪',
  '오늘 강의 너무 좋았어요',
  '이 부분 어떻게 푸시나요?',
  '에러가 안 잡히는데 도와주세요 ㅠㅠ',
  '저도 그랬어요, 같이 해결해봐요',
  '스터디 모집합니다! 관심 있으신 분 댓글 주세요',
  '오늘 7시 voice 채널에서 만나요',
  '과제 제출 마감이 언제까지인가요?',
  '레퍼런스 공유드립니다',
  '이거 보세요. 너무 신기해요',
  '드디어 풀었습니다... 4시간 걸렸네요',
  '혹시 비슷한 에러 겪으신 분 계신가요?',
  '코드 리뷰 부탁드려요',
  '금요일 회식 가실 분?',
  '다들 어디까지 진행하셨어요?',
  '저는 아직 1주차 과제 하고 있습니다 ㅠ',
  '강사님 답변 감사합니다!',
  '문서 다시 정독해야겠어요',
  '오늘 컨디션이 별로네요',
  '커피 한 잔의 여유...',
  '이번 주말에 해커톤 있어요',
  '같이 프로젝트 하실 분 있나요?',
  '깃허브 푸시했습니다 확인 부탁드려요',
  '버그 재현이 안 되네요',
  'PR 머지 됐어요 다들 pull 받으세요',
  '환경 세팅에서 막혔습니다',
  'docker compose up -d 했는데 안 떠요',
  'M1 맥에서는 다른 이미지 써야 한다네요',
  '혹시 노션 정리하신 분 계신가요?',
  '파일 첨부하려고 하는데 안 올라가요',
  '오늘 zoom 링크 좀 다시 알려주세요',
  '강의자료 어디 있나요?',
  'TIL: 오늘은 캐싱에 대해 배웠다',
  '제 생각에는 여기서 useMemo 써도 될 것 같은데요',
  '리액트 hook 너무 어렵네요',
  'TypeScript strict mode 진짜 빡세요',
  'VSCode 설정 공유해주실 분?',
  '단축키 외우는 게 빠르네요',
  '터미널 셋업 부탁드립니다',
  '맥북 사양이 슬슬 부족한 것 같아요',
  '점심 뭐 드세요?',
  '저는 도시락이요 ㅎㅎ',
  '오늘 운영진 회식 있다네요',
  '다음 주 발표 누가 하시나요?',
  '발표자료 공동 편집 링크 올립니다',
  '템플릿 사용하시면 편해요',
  '이미지 사이즈가 너무 커서 압축 필요',
  '리프레시 했는데 안 되네요',
  '캐시 비우고 다시 해보세요',
  '와 진짜 됐어요 감사합니다 🙏',
  '이번 챕터는 좀 어렵네요',
  '복습하고 올게요',
  '쉬는 시간이에요',
  '스터디룸 voice 들어와주세요',
  '회의록 공유드립니다',
  '액션 아이템 정리했어요',
  '다음 주 일정 캘린더에 등록 부탁',
  'github actions 설정 도와주실 분?',
  'CI 빨간불이에요',
  '롤백할까요?',
  'main 브랜치 보호 규칙 설정해야겠어요',
  'staging 배포 완료했습니다',
  '운영 반영은 내일 오전으로 잡아주세요',
  '로그 모니터링 부탁드립니다',
  'grafana 알람 떴어요',
  '알람 false positive 같은데 확인 중',
  'redis 메모리 사용량 정상 범위',
  'DB 마이그레이션 충돌 났어요',
  '머지 컨플릭트 도와주세요',
  '소나타입에서 보안 이슈 잡혔어요',
  '의존성 업데이트 PR 올렸습니다',
  '리뷰어 지정해주세요',
  '오늘 세미나 너무 좋았어요',
  '강의록은 언제 올라오나요?',
  '녹화본 공유 부탁드립니다',
  '마이크 음질이 좀 안 좋네요',
  '공유 화면이 안 보입니다',
  '발표자분 음소거 되어 있어요',
  '카메라 켜주세요!',
  '다음 분 발표 준비해주세요',
  'Q&A 시간입니다',
];

// ─── Args / Guards ─────────────────────────────────────

function parseArgs() {
  const argv = process.argv.slice(2);
  return {
    dryRun: argv.includes('--dry-run'),
  };
}

function assertConfirm(dryRun: boolean) {
  if (dryRun) return;
  const confirm = process.env.SEED_BULK_CONFIRM;
  if (confirm !== 'yes-production') {
    throw new Error(
      '안전 가드: SEED_BULK_CONFIRM=yes-production 환경 변수가 필요합니다. ' +
        '또는 --dry-run 으로 시뮬레이션만 실행하세요.',
    );
  }
}

// ─── Random helpers (deterministic via seedrandom-lite) ──

let rngState = 1234567;
function rand() {
  // mulberry32
  let t = (rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randInt(minInclusive: number, maxExclusive: number) {
  return Math.floor(rand() * (maxExclusive - minInclusive)) + minInclusive;
}
function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length)]!;
}
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(0, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// ─── Logger ────────────────────────────────────────────

type Stats = {
  usersCreated: number;
  usersExisting: number;
  classesCreated: number;
  classesExisting: number;
  enrollments: number;
  channels: number;
  channelMembers: number;
  messages: number;
  reactions: number;
};

const stats: Stats = {
  usersCreated: 0,
  usersExisting: 0,
  classesCreated: 0,
  classesExisting: 0,
  enrollments: 0,
  channels: 0,
  channelMembers: 0,
  messages: 0,
  reactions: 0,
};

function log(...args: unknown[]) {
  // eslint-disable-next-line no-console
  console.log(...args);
}

// ─── Step 1: Users ─────────────────────────────────────

type UserRecord = {
  id: string;
  email: string;
  name: string;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
};

async function ensureUsers(dryRun: boolean): Promise<{
  studentPool: UserRecord[];
  instructors: Map<string, UserRecord>;
  helpers: Map<string, UserRecord[]>;
}> {
  const passwordHash = await hash('password123', 12);

  // Total student count = sum of class studentCounts
  const totalStudents = CLASS_SPECS.reduce((acc, c) => acc + c.studentCount, 0);

  const studentPool: UserRecord[] = [];
  for (let i = 1; i <= totalStudents; i++) {
    const num = String(i).padStart(3, '0');
    const email = `student-bulk-${num}@likelion.org`;
    const name = STUDENT_NAMES[(i - 1) % STUDENT_NAMES.length] + (i > STUDENT_NAMES.length ? `${Math.floor((i - 1) / STUDENT_NAMES.length) + 1}` : '');
    studentPool.push({ id: `usr-bulk-stu-${num}`, email, name, role: 'STUDENT' });
  }

  const instructors = new Map<string, UserRecord>();
  // helpers = 강사 외 관리/지원 역할 그룹 (ASSISTANT, MANAGER, MENTOR)
  const helpers = new Map<string, UserRecord[]>();

  // 사용자 표시명에는 클래스 코드 suffix를 붙이지 않는다.
  // 클래스 컨텍스트는 Enrollment + admin UI의 별도 className 컬럼으로 충분히 노출되며,
  // 멘션/멤버 패널 등 채팅 UI에서 "(BK5)" 같은 잡음이 사용자명에 나오지 않게 한다.
  // 이메일/ID로는 여전히 클래스별 disambiguation 가능.
  for (const spec of CLASS_SPECS) {
    const idx = CLASS_SPECS.indexOf(spec);
    instructors.set(spec.classCode, {
      id: `usr-bulk-ins-${spec.classCode}`,
      email: `instructor-${spec.classCode}@likelion.org`,
      name: INSTRUCTOR_NAMES[idx % INSTRUCTOR_NAMES.length]!,
      role: 'INSTRUCTOR',
    });
    // 클래스마다 ASSISTANT 1명, MANAGER 1명, MENTOR 1명 → 5종 enum 분포 확보
    helpers.set(spec.classCode, [
      {
        id: `usr-bulk-asst-${spec.classCode}`,
        email: `assistant-${spec.classCode}@likelion.org`,
        name: HELPER_NAMES.ASSISTANT[idx % HELPER_NAMES.ASSISTANT.length]!,
        role: 'ASSISTANT',
      },
      {
        id: `usr-bulk-mgr-${spec.classCode}`,
        email: `manager-${spec.classCode}@likelion.org`,
        name: HELPER_NAMES.MANAGER[idx % HELPER_NAMES.MANAGER.length]!,
        role: 'MANAGER',
      },
      {
        id: `usr-bulk-mentor-${spec.classCode}`,
        email: `mentor-${spec.classCode}@likelion.org`,
        name: HELPER_NAMES.MENTOR[idx % HELPER_NAMES.MENTOR.length]!,
        role: 'MENTOR',
      },
    ]);
  }

  const allUsers: UserRecord[] = [
    ...studentPool,
    ...Array.from(instructors.values()),
    ...Array.from(helpers.values()).flat(),
  ];

  if (dryRun) {
    stats.usersCreated = allUsers.length;
    log(
      `[dry-run] 사용자 ${allUsers.length}명 upsert 예정 ` +
        `(학생 ${studentPool.length} + 강사 ${instructors.size} + ` +
        `보조/매니저/멘토 ${[...helpers.values()].flat().length})`,
    );
    return { studentPool, instructors, helpers };
  }

  for (const u of allUsers) {
    const result = await prisma.user.upsert({
      where: { email: u.email },
      update: {}, // 멱등 — 기존 사용자는 변경 안 함
      create: {
        id: u.id,
        email: u.email,
        name: u.name,
        passwordHash,
        globalRole: GlobalRole.USER,
      },
    });
    if (result.id === u.id) {
      // best-effort 카운트 (createdAt 비교 대신 단순 누적)
      stats.usersCreated++;
    } else {
      stats.usersExisting++;
    }
  }
  log(`✓ 사용자 처리: 생성/유지 ${allUsers.length}건`);
  return { studentPool, instructors, helpers };
}

// ─── Step 2: Classes ───────────────────────────────────

async function ensureClasses(dryRun: boolean) {
  if (dryRun) {
    stats.classesCreated = CLASS_SPECS.length;
    log(`[dry-run] 클래스 ${CLASS_SPECS.length}개 upsert 예정`);
    return;
  }

  for (const spec of CLASS_SPECS) {
    const existing = await prisma.class.findUnique({ where: { id: spec.id } });
    await prisma.class.upsert({
      where: { id: spec.id },
      update: {}, // 멱등
      create: {
        id: spec.id,
        name: spec.name,
        description: spec.description,
      },
    });
    if (existing) stats.classesExisting++;
    else stats.classesCreated++;
  }
  log(`✓ 클래스 처리: 생성 ${stats.classesCreated} / 기존 ${stats.classesExisting}`);
}

// ─── Step 3: Enrollments ───────────────────────────────

async function ensureEnrollments(
  dryRun: boolean,
  studentPool: UserRecord[],
  instructors: Map<string, UserRecord>,
  helpers: Map<string, UserRecord[]>,
): Promise<Map<string, UserRecord[]>> {
  // Map<classCode, members[]>
  const classMembers = new Map<string, UserRecord[]>();
  // 학생 풀을 클래스별로 나누어 할당 (랜덤 셔플 후 순차 할당)
  const shuffled = shuffle(studentPool);
  let cursor = 0;
  for (const spec of CLASS_SPECS) {
    const slice = shuffled.slice(cursor, cursor + spec.studentCount);
    cursor += spec.studentCount;
    classMembers.set(spec.classCode, [...slice]);
  }

  // ~15% 학생을 추가 클래스에 중복 등록
  for (const spec of CLASS_SPECS) {
    const others = CLASS_SPECS.filter((s) => s.classCode !== spec.classCode);
    const myStudents = classMembers.get(spec.classCode)!;
    const overlapCount = Math.floor(myStudents.length * 0.15);
    for (let i = 0; i < overlapCount; i++) {
      const student = pick(myStudents);
      const otherClass = pick(others);
      const list = classMembers.get(otherClass.classCode)!;
      if (!list.find((u) => u.id === student.id)) list.push(student);
    }
  }

  if (dryRun) {
    let total = 0;
    for (const spec of CLASS_SPECS) {
      const members = classMembers.get(spec.classCode)!;
      const helperList = helpers.get(spec.classCode)!;
      total += 1 + helperList.length + members.length; // INSTRUCTOR + helpers(ASST/MGR/MENTOR) + students
    }
    stats.enrollments = total;
    log(`[dry-run] enrollment ${total}건 upsert 예정`);
    return classMembers;
  }

  for (const spec of CLASS_SPECS) {
    const ins = instructors.get(spec.classCode)!;
    const helperList = helpers.get(spec.classCode)!;
    const students = classMembers.get(spec.classCode)!;

    // INSTRUCTOR
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId: ins.id, classId: spec.id } },
      update: {},
      create: { userId: ins.id, classId: spec.id, role: ClassRole.INSTRUCTOR },
    });
    // ASSISTANT / MANAGER / MENTOR (helper.role 그대로 사용)
    for (const helper of helperList) {
      await prisma.enrollment.upsert({
        where: { userId_classId: { userId: helper.id, classId: spec.id } },
        update: {},
        create: { userId: helper.id, classId: spec.id, role: helper.role as ClassRole },
      });
    }
    // STUDENT
    for (const stu of students) {
      await prisma.enrollment.upsert({
        where: { userId_classId: { userId: stu.id, classId: spec.id } },
        update: {},
        create: { userId: stu.id, classId: spec.id, role: ClassRole.STUDENT },
      });
    }
    stats.enrollments += 1 + helperList.length + students.length;
  }
  log(`✓ enrollment 처리: ${stats.enrollments}건`);
  return classMembers;
}

// ─── Step 4: Channels ──────────────────────────────────

async function ensureChannels(dryRun: boolean): Promise<Map<string, Map<string, string>>> {
  // Map<classCode, Map<channelKey, channelId>>
  const channelMap = new Map<string, Map<string, string>>();

  for (const spec of CLASS_SPECS) {
    const inner = new Map<string, string>();
    for (const ch of CHANNEL_SPECS) {
      const channelId = `ch-${spec.classCode}-${ch.key}`;
      inner.set(ch.key, channelId);
      if (!dryRun) {
        await prisma.channel.upsert({
          where: { id: channelId },
          update: {},
          create: {
            id: channelId,
            classId: spec.id,
            name: ch.name,
            type: ch.type,
            position: ch.position,
          },
        });
      }
      stats.channels++;
    }
    channelMap.set(spec.classCode, inner);
  }
  log(dryRun ? `[dry-run] 채널 ${stats.channels}개 upsert 예정` : `✓ 채널 ${stats.channels}개 처리`);
  return channelMap;
}

// ─── Step 5: Messages ──────────────────────────────────

function generateTimestamps(count: number, daysSpan = 30): Date[] {
  // 평일 가중, 9~22시 가중
  const now = Date.now();
  const start = now - daysSpan * 24 * 60 * 60 * 1000;
  const times: number[] = [];
  while (times.length < count) {
    const t = start + Math.floor(rand() * (now - start));
    const d = new Date(t);
    const day = d.getDay(); // 0=Sun,6=Sat
    const hour = d.getHours();
    // 주말은 50% 확률로 drop
    if ((day === 0 || day === 6) && rand() < 0.5) continue;
    // 야간(22~9) 70% drop
    if ((hour < 9 || hour >= 22) && rand() < 0.7) continue;
    times.push(t);
  }
  return times.sort((a, b) => a - b).map((t) => new Date(t));
}

function pickAuthor(
  members: UserRecord[],
  instructors: Map<string, UserRecord>,
  helpers: Map<string, UserRecord[]>,
  classCode: string,
): UserRecord {
  // 강사/보조/매니저/멘토가 ~15% 발신
  if (rand() < 0.15) {
    if (rand() < 0.4) return instructors.get(classCode)!;
    return pick(helpers.get(classCode)!);
  }
  return pick(members);
}

async function ensureMessages(
  dryRun: boolean,
  channelMap: Map<string, Map<string, string>>,
  classMembers: Map<string, UserRecord[]>,
  instructors: Map<string, UserRecord>,
  helpers: Map<string, UserRecord[]>,
) {
  for (const spec of CLASS_SPECS) {
    const targetCount = spec.generalMessageCount;
    if (targetCount === 0) continue;

    const generalChannelId = channelMap.get(spec.classCode)!.get('general')!;
    const members = classMembers.get(spec.classCode)!;
    const allCandidates: UserRecord[] = [
      ...members,
      instructors.get(spec.classCode)!,
      ...helpers.get(spec.classCode)!,
    ];

    if (!dryRun) {
      const existing = await prisma.message.count({ where: { channelId: generalChannelId } });
      if (existing > 0) {
        log(`  - ${spec.name} #일반 메시지 ${existing}건 존재 → 스킵 (멱등)`);
        continue;
      }
    }

    const timestamps = generateTimestamps(targetCount);

    if (dryRun) {
      stats.messages += targetCount;
      const threadCount = Math.floor(targetCount * 0.1);
      const reactionCount = Math.floor(targetCount * 0.05);
      stats.reactions += reactionCount;
      log(`[dry-run] ${spec.name} #일반: ${targetCount}건 (스레드 ~${threadCount}, 리액션 ~${reactionCount}) 삽입 예정`);
      continue;
    }

    log(`  - ${spec.name} #일반 메시지 ${targetCount}건 삽입 시작...`);

    // Phase A: 메시지 본문 생성 (스레드 부모 포함)
    type MsgRow = {
      id: string;
      channelId: string;
      userId: string;
      content: string;
      createdAt: Date;
      updatedAt: Date;
      threadId: string | null;
    };
    const rows: MsgRow[] = [];
    const idPrefix = `msg-${spec.classCode}-`;
    for (let i = 0; i < targetCount; i++) {
      const author = pickAuthor(members, instructors, helpers, spec.classCode);
      const content = pick(MESSAGE_POOL);
      // 스레드: ~10%는 직전 100개 중 하나의 답글
      let threadId: string | null = null;
      if (i > 100 && rand() < 0.1) {
        const parentIdx = i - randInt(1, 100);
        threadId = rows[parentIdx]!.id;
      }
      const id = `${idPrefix}${String(i).padStart(5, '0')}`;
      rows.push({
        id,
        channelId: generalChannelId,
        userId: author.id,
        content,
        createdAt: timestamps[i]!,
        updatedAt: timestamps[i]!,
        threadId,
      });
    }

    // Phase B: 청크 단위 createMany
    const chunkSize = 200;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      await prisma.message.createMany({
        data: chunk.map((r) => ({
          id: r.id,
          channelId: r.channelId,
          userId: r.userId,
          content: r.content,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          threadId: r.threadId,
          mentions: [] as Prisma.InputJsonValue,
        })),
      });
      stats.messages += chunk.length;
    }

    // Phase C: 리액션 (~5%)
    const reactionTargets = shuffle(rows).slice(0, Math.floor(targetCount * 0.05));
    for (const r of reactionTargets) {
      const reactorCount = randInt(1, 4);
      const usedEmojis = new Set<string>();
      for (let k = 0; k < reactorCount; k++) {
        const reactor = pick(allCandidates);
        const emoji = pick(REACTION_EMOJIS);
        const key = `${reactor.id}-${emoji}`;
        if (usedEmojis.has(key)) continue;
        usedEmojis.add(key);
        try {
          await prisma.reaction.create({
            data: {
              messageId: r.id,
              userId: reactor.id,
              emoji,
            },
          });
          stats.reactions++;
        } catch {
          // unique violation 무시 (재시도 안 함)
        }
      }
    }
    log(`  ✓ ${spec.name} #일반: 메시지 ${targetCount} + 리액션 ~${reactionTargets.length * 2}`);
  }
}

// ─── Main ──────────────────────────────────────────────

async function main() {
  const args = parseArgs();
  assertConfirm(args.dryRun);

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  log(args.dryRun ? '🔍 DRY RUN — DB 변경 없음' : '🚀 실제 적용 모드');
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  const { studentPool, instructors, helpers } = await ensureUsers(args.dryRun);
  await ensureClasses(args.dryRun);
  const classMembers = await ensureEnrollments(args.dryRun, studentPool, instructors, helpers);
  const channelMap = await ensureChannels(args.dryRun);
  await ensureMessages(args.dryRun, channelMap, classMembers, instructors, helpers);

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  log('📊 최종 카운트:');
  log(`  사용자: 신규 ${stats.usersCreated} / 기존 ${stats.usersExisting}`);
  log(`  클래스: 신규 ${stats.classesCreated} / 기존 ${stats.classesExisting}`);
  log(`  enrollment: ${stats.enrollments}`);
  log(`  채널: ${stats.channels}`);
  log(`  메시지: ${stats.messages}`);
  log(`  리액션: ${stats.reactions}`);
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error('❌ seed-bulk 실패:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
