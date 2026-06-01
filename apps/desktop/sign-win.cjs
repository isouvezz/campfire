// Windows 코드서명 커스텀 훅 (electron-builder `win.sign`).
//
// Azure Trusted Signing으로 서명한다. electron-builder가 패키징 중 각 산출물
// (앱 exe + nsis 설치본)마다 이 훅을 호출하므로, 서명이 해시 계산 "이전"에 일어나
// latest.yml/blockmap(자동업데이트 피드)이 서명된 바이트 기준으로 생성된다.
// (빌드 후 따로 서명하면 피드 해시가 어긋나 electron-updater가 깨짐.)
//
// 필요 env (desktop-release.yml의 win 스텝에서 주입):
//   SIGNTOOL_PATH          signtool.exe 전체 경로 (Windows SDK)
//   AZURE_CODESIGNING_DLIB Azure.CodeSigning.Dlib.dll 경로 (Microsoft.Trusted.Signing.Client)
//   AZURE_METADATA_JSON    Endpoint/CodeSigningAccountName/CertificateProfileName JSON 경로
//   AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET  서비스 주체(dlib가 인증에 사용)
//
// 위 env가 없으면(예: 미서명 desktop-win-build.yml 경로) 서명을 건너뛴다 → 미서명 빌드.

const { execFileSync } = require('node:child_process');

exports.default = async function signWindows(configuration) {
  const file = configuration.path;

  if (!process.env.AZURE_CODESIGNING_DLIB || !process.env.AZURE_METADATA_JSON) {
    console.log(`[win-sign] Azure Trusted Signing env 미설정 — 서명 건너뜀(미서명): ${file}`);
    return;
  }

  const signtool = process.env.SIGNTOOL_PATH || 'signtool';
  console.log(`[win-sign] Azure Trusted Signing: ${file}`);

  execFileSync(
    signtool,
    [
      'sign',
      '/v',
      '/fd', 'SHA256',
      '/tr', 'http://timestamp.acs.microsoft.com',
      '/td', 'SHA256',
      '/dlib', process.env.AZURE_CODESIGNING_DLIB,
      '/dmdf', process.env.AZURE_METADATA_JSON,
      file,
    ],
    { stdio: 'inherit' },
  );
};
