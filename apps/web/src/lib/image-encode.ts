export interface ImageJob {
  bytes: Uint8Array;
  mime: string;
  /** Display size in pixels of the editor canvas. */
  width: number;
  height: number;
  /** Fractions cut off at each side. */
  crop?: { left: number; top: number; right: number; bottom: number };
  /** How many times the result is stored. */
  uses: number;
}

const PASSES = [
  { scale: 2, quality: 0.85 },
  { scale: 1.5, quality: 0.8 },
  { scale: 1.2, quality: 0.72 },
  { scale: 1, quality: 0.62 },
  { scale: 0.75, quality: 0.55 },
  { scale: 0.5, quality: 0.5 },
];

function toDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image'));
    reader.readAsDataURL(blob);
  });
}

function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

async function encode(
  job: ImageJob,
  bitmap: ImageBitmap,
  pass: (typeof PASSES)[number],
): Promise<string> {
  const crop = job.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const sx = bitmap.width * crop.left;
  const sy = bitmap.height * crop.top;
  const sw = Math.max(1, bitmap.width * (1 - crop.left - crop.right));
  const sh = Math.max(1, bitmap.height * (1 - crop.top - crop.bottom));
  // Keep the displayed proportions and never enlarge the picture
  const scale = Math.min(pass.scale, Math.max(sw / job.width, sh / job.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(job.width * scale));
  canvas.height = Math.max(1, Math.round(job.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  // JPEG and PNG only, because PowerPoint has to open the deck after an export
  return hasTransparency(ctx, canvas.width, canvas.height)
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', pass.quality);
}

/**
 * Turn pictures into data URIs whose total length stays within `budget` characters, because a
 * sync room can store about 2 MB. Pictures that cannot be read become null. When even the lowest
 * quality is too large, the largest pictures are left out.
 */
export async function encodeImages(jobs: ImageJob[], budget: number): Promise<(string | null)[]> {
  const bitmaps = await Promise.all(
    jobs.map((job) =>
      createImageBitmap(new Blob([job.bytes as BlobPart], { type: job.mime })).catch(() => null),
    ),
  );
  let result: (string | null)[] = [];
  const total = () => result.reduce((sum, uri, i) => sum + (uri?.length ?? 0) * jobs[i].uses, 0);

  for (const pass of PASSES) {
    result = [];
    for (const [i, job] of jobs.entries()) {
      const bitmap = bitmaps[i];
      if (!bitmap) {
        result.push(null);
        continue;
      }
      let uri = await encode(job, bitmap, pass);
      const sameShape =
        Math.abs(bitmap.width / bitmap.height / (job.width / job.height) - 1) < 0.02;
      const isPortable = /^image\/(png|jpeg|gif)$/.test(job.mime);
      if (!job.crop && sameShape && isPortable && job.bytes.byteLength * 1.34 < uri.length) {
        uri = await toDataUri(new Blob([job.bytes as BlobPart], { type: job.mime }));
      }
      result.push(uri);
    }
    if (total() <= budget) break;
  }
  while (total() > budget) {
    let largest = 0;
    result.forEach((uri, i) => {
      const size = (uri?.length ?? 0) * jobs[i].uses;
      if (size > (result[largest]?.length ?? 0) * jobs[largest].uses) largest = i;
    });
    result[largest] = null;
  }
  bitmaps.forEach((bitmap) => bitmap?.close());
  return result;
}
