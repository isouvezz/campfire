const { notarize } = require('@electron/notarize');

exports.default = async function notarizing(context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (!process.env.APPLE_API_KEY) {
    console.log('[notarize] APPLE_API_KEY 미설정 — 공증 건너뜀(로컬/비서명)');
    return;
  }
  const appName = context.packager.appInfo.productFilename;
  await notarize({
    appBundleId: 'net.likelion.campfire',
    appPath: `${context.appOutDir}/${appName}.app`,
    appleApiKey: process.env.APPLE_API_KEY,
    appleApiKeyId: process.env.APPLE_API_KEY_ID,
    appleApiIssuer: process.env.APPLE_API_ISSUER,
  });
};
