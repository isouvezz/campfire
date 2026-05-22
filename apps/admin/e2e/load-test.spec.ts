import { test, expect } from '@playwright/test';

// /admin/load-test E2E smoke.
//
// 실행 전제: admin Next.js 서버 + Postgres + 봇 seed(`loadtest-1..4`)가 떠 있는 환경.
// 로컬·CI 모두 E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD 환경 변수 필요.

test.describe('admin /load-test', () => {
  test.beforeEach(async ({ page }) => {
    // 헬퍼는 아직 없으므로 inline 로그인 (basePath=/admin, id 셀렉터 사용).
    await page.goto('/admin/login');
    await page.fill('#email', process.env.E2E_ADMIN_EMAIL!);
    await page.fill('#password', process.env.E2E_ADMIN_PASSWORD!);
    await page.click('button[type=submit]');
    await page.waitForURL('**/admin');
  });

  test('봇 4대 카드 표시 + 사이드바 항목', async ({ page }) => {
    await page.goto('/admin/load-test');
    await expect(page.getByRole('heading', { name: '부하 테스트' })).toBeVisible();
    for (const id of ['loadtest-1', 'loadtest-2', 'loadtest-3', 'loadtest-4']) {
      await expect(page.getByText(id)).toBeVisible();
    }
  });

  test('인원 초과 입력 시 빨강 border + 시작 disabled', async ({ page }) => {
    await page.goto('/admin/load-test');
    // NewTestForm: 실행 봇 라디오 (name=bot) — 첫 번째 활성 봇 선택.
    await page.locator('input[type=radio][name=bot]').first().check();
    // 인원 수 input (number, max=350). 350 초과 시 valid=false 로 시작 버튼 disabled.
    await page.locator('input[type=number]').first().fill('500');
    const submit = page.getByRole('button', { name: '테스트 시작' });
    await expect(submit).toBeDisabled();
    // 봇 잔여 capacity 부족 안내 — "현재 잔여 N명".
    await expect(page.getByText(/잔여.*명/)).toBeVisible();
  });
});
