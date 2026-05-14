const cache = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = cache.get(url);
  if (cached) return Promise.resolve(cached);
  const inFlight = loading.get(url);
  if (inFlight) return inFlight;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      cache.set(url, img);
      loading.delete(url);
      resolve(img);
    };
    img.onerror = () => {
      loading.delete(url);
      reject(new Error(`failed to load ${url}`));
    };
    img.src = url;
  });
  loading.set(url, p);
  return p;
}

export function getCachedImage(url: string): HTMLImageElement | null {
  return cache.get(url) ?? null;
}
