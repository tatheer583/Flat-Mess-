import type { DayKey, DayMenu } from './types.ts';

export const DISH_IMAGE_PATHS = {
  daal: '/src/assets/images/dish_daal_1795465856042.jpg',
  sabziPindi: '/src/assets/images/dish_sabzi_pindi_1795465856292.jpg',
  palakSabzi: '/src/assets/images/dish_palak_sabzi_1795465856863.jpg',
  pulowChawal: '/src/assets/images/dish_pulow_chawal_1795465858227.jpg',
  karahi: '/src/assets/images/dish_karahi_1795465858167.jpg',
  biryani: '/src/assets/images/dish_biryani_1795465858166.jpg',
} as const;

export const DEFAULT_DAY_IMAGE: Record<DayKey, string> = {
  mon: DISH_IMAGE_PATHS.daal,
  tue: DISH_IMAGE_PATHS.sabziPindi,
  wed: DISH_IMAGE_PATHS.palakSabzi,
  thu: DISH_IMAGE_PATHS.daal,
  fri: DISH_IMAGE_PATHS.pulowChawal,
  sat: DISH_IMAGE_PATHS.karahi,
  sun: DISH_IMAGE_PATHS.biryani,
};

export function toPublicAssetUrl(src: string): string {
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  const baseUrl =
    (typeof import.meta !== 'undefined' &&
      (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) ||
    '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  if (trimmed.startsWith('/src/assets/')) {
    return `${normalizedBase}${trimmed.slice(1)}`;
  }
  return trimmed;
}

export function resolveDishImageUrl(
  menu: Pick<DayMenu, 'day' | 'lunch' | 'dinner' | 'imageUrl'>,
): string {
  if (typeof menu.imageUrl === 'string' && menu.imageUrl.trim().length > 0) {
    return menu.imageUrl.trim();
  }
  const text = `${menu.dinner} ${menu.lunch}`.toLowerCase();
  if (text.includes('biryani')) return DISH_IMAGE_PATHS.biryani;
  if (text.includes('karahi')) return DISH_IMAGE_PATHS.karahi;
  if (text.includes('pulow') || text.includes('pulao') || text.includes('chawal')) {
    return DISH_IMAGE_PATHS.pulowChawal;
  }
  if (text.includes('palak')) return DISH_IMAGE_PATHS.palakSabzi;
  if (text.includes('pindi') || text.includes('bhindi')) {
    return DISH_IMAGE_PATHS.sabziPindi;
  }
  if (text.includes('daal') || text.includes('dal')) return DISH_IMAGE_PATHS.daal;

  return DEFAULT_DAY_IMAGE[menu.day] ?? DISH_IMAGE_PATHS.daal;
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 960,
  quality = 0.82,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing is not available in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
