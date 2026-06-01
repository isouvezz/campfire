// Windows 코드서명 커스텀 훅 (electron-builder `win.sign`) — SSL.com eSigner EV.
//
// CodeSignTool(클라우드 HSM)로 각 산출물을 서명한다. electron-builder가 패키징 중
// 각 산출물(앱 exe + nsis 설치본)마다 이 훅을 호출하므로, 서명이 해시 계산 "이전"에
// 일어나 latest.yml/blockmap(자동업데이트 피드)이 서명된 바이트 기준으로 생성된다.
// (빌드 후 따로 서명하면 피드/blockmap 해시가 어긋나 electron-updater가 깨짐.)
//
// 필요 env (desktop-release.yml의 win 스텝에서 주입):
//   CODESIGNTOOL_PATH   CodeSignTool 실행 파일(CodeSignTool.bat) 경로
//   SSL_USERNAME / SSL_PASSWORD          eSigner 계정
//   SSL_CREDENTIAL_ID                    서명 인증서 credential ID
//   SSL_TOTP_SECRET                      자동 2FA용 TOTP 시크릿(base64)
//
// 위 env가 없으면(예: 미서명 desktop-win-build.yml 경로) 서명을 건너뛴다 → 미서명 빌드.

const { execFileSync } = require('node:child_process');

exports.default = async function signWindows(configuration) {
  const file = configuration.path;

  if (!process.env.CODESIGNTOOL_PATH || !process.env.SSL_USERNAME) {
    console.log(`[win-sign] SSL.com eSigner env 미설정 — 서명 건너뜀(미서명): ${file}`);
    return;
  }

  console.log(`[win-sign] SSL.com eSigner: ${file}`);

  // -override=true: 입력 파일을 제자리에서 서명본으로 덮어쓴다(electron-builder가
  // 같은 경로의 서명된 산출물로 해시를 계산하도록).
  execFileSync(
    process.env.CODESIGNTOOL_PATH,
    [
      'sign',
      `-username=${process.env.SSL_USERNAME}`,
      `-password=${process.env.SSL_PASSWORD}`,
      `-credential_id=${process.env.SSL_CREDENTIAL_ID}`,
      `-totp_secret=${process.env.SSL_TOTP_SECRET}`,
      `-input_file_path=${file}`,
      '-override=true',
    ],
    { stdio: 'inherit' },
  );
};
