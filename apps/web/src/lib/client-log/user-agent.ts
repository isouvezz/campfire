// 의존성 없는 경량 UA 파서. 정확한 버전보다 "어떤 브라우저/OS인지" 식별이 목적.
export function parseUserAgent(ua: string): { browser?: string; os?: string } {
  let browser: string | undefined;
  let os: string | undefined;

  const edge = ua.match(/Edg\/(\d+)/);
  const chrome = ua.match(/Chrome\/(\d+)/);
  const firefox = ua.match(/Firefox\/(\d+)/);
  const safari = ua.match(/Version\/(\d+)[.\d]*\s.*Safari/);
  if (edge) browser = `Edge ${edge[1]}`;
  else if (chrome) browser = `Chrome ${chrome[1]}`;
  else if (firefox) browser = `Firefox ${firefox[1]}`;
  else if (safari) browser = `Safari ${safari[1]}`;

  const mac = ua.match(/Mac OS X (\d+)[._](\d+)/);
  const android = ua.match(/Android (\d+)/);
  const ios = ua.match(/(?:iPhone|CPU) OS (\d+)/);
  if (/Windows NT 10/.test(ua)) os = 'Windows 10';
  else if (ios && /iPhone|iPad/.test(ua)) os = `iOS ${ios[1]}`;
  else if (mac) os = `macOS ${mac[1]}.${mac[2]}`;
  else if (android) os = `Android ${android[1]}`;
  else if (/Linux/.test(ua)) os = 'Linux';

  return { browser, os };
}
