// 약관·신고 관련 운영 문의 주소.
const SUPPORT_EMAIL = 'ax_dev@likelion.net';
// (주)멋쟁이사자처럼 공식 법적 문서 (Notion 공개 페이지)
const COMPANY_TERMS_URL = 'https://likelion.notion.site/LIKELION-89ba1354b98d4825af14109aebdd3af9';
const PRIVACY_URL = 'https://likelion.notion.site/LIKELION-4d3c7ce22a724b3c99950e853dc7589b';

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-modal-deep px-6 py-12 text-hover-foreground">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-bold text-foreground-strong">커뮤니티 가이드라인</h1>

        <section className="mt-6">
          <p className="text-sm text-muted-foreground">
            본 서비스는 (주)멋쟁이사자처럼의{' '}
            <a href={COMPANY_TERMS_URL} target="_blank" rel="noreferrer" className="text-orange-600 dark:text-orange-400 hover:underline">이용약관</a>
            {' '}및{' '}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="text-orange-600 dark:text-orange-400 hover:underline">개인정보처리방침</a>
            을 따르며, 안전한 학습 환경을 위해 아래 커뮤니티 가이드라인을 적용합니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-foreground-strong">금지 행위</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            모든 사용자는 안전하고 존중받는 학습 환경을 위해 다음 행위를 해서는 안 됩니다.
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li>괴롭힘, 혐오, 차별적 언행</li>
            <li>욕설·폭언 등 공격적 표현</li>
            <li>음란·폭력·불법 콘텐츠 게시</li>
            <li>스팸, 도배, 반복적 광고성 게시</li>
            <li>타인 사칭 및 개인정보 도용</li>
            <li>무단 광고·홍보 및 영리 목적 활동</li>
          </ul>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-foreground-strong">무관용 정책</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            위반 콘텐츠 및 사용자는 신고 검토 후 24시간 이내에 콘텐츠 삭제 또는 계정 제재
            (일시 정지·영구 차단 등) 조치를 받을 수 있습니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-foreground-strong">신고 및 차단 안내</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            메시지 또는 사용자 메뉴에서 위반 행위를 신고할 수 있으며, 원치 않는 사용자를
            직접 차단할 수 있습니다. 신고된 내용은 운영팀이 검토합니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-foreground-strong">문의</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            약관 및 신고 관련 문의는{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-orange-600 dark:text-orange-400 hover:underline">
              {SUPPORT_EMAIL}
            </a>
            {' '}로 연락해 주세요.
          </p>
        </section>
      </div>
    </main>
  );
}
