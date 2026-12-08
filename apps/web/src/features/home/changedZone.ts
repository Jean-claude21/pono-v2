/**
 * Where the draft differs from what is live (094): both pictures come through Pono (same origin),
 * so the browser can read their pixels. They are cut into a grid; a cell whose average colour moved
 * enough counts as changed; the zone is the box around the changed cells, in fractions of the
 * picture. Nothing leaves the browser.
 */
export interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where it sits on the first screen: the top, the middle or the bottom. */
  band: 'top' | 'middle' | 'bottom';
}

const COLS = 32;
const ROWS = 20;
/** Mean difference per channel (0–255) above which a cell changed; ignores compression noise. */
const THRESHOLD = 10;

/** Mean colour of each grid cell, from RGBA pixels of a `width` × `height` picture. */
export function cellMeans(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(COLS * ROWS * 3);
  const count = new Uint32Array(COLS * ROWS);
  for (let y = 0; y < height; y++) {
    const row = Math.min(ROWS - 1, Math.floor((y * ROWS) / height));
    for (let x = 0; x < width; x++) {
      const col = Math.min(COLS - 1, Math.floor((x * COLS) / width));
      const c = row * COLS + col;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) out[c * 3 + k] = out[c * 3 + k]! + data[i + k]!;
      count[c] = count[c]! + 1;
    }
  }
  for (let c = 0; c < COLS * ROWS; c++)
    for (let k = 0; k < 3; k++) out[c * 3 + k] = out[c * 3 + k]! / Math.max(1, count[c]!);
  return out;
}

/** The changed cells of each grid row, as a mask. */
function changed(a: Float32Array, b: Float32Array): boolean[] {
  const mask: boolean[] = [];
  for (let c = 0; c < COLS * ROWS; c++) {
    const i = c * 3;
    const d =
      (Math.abs(a[i]! - b[i]!) +
        Math.abs(a[i + 1]! - b[i + 1]!) +
        Math.abs(a[i + 2]! - b[i + 2]!)) /
      3;
    mask.push(d > THRESHOLD);
  }
  return mask;
}

const bandOf = (y: number, h: number): Zone['band'] => {
  const middle = y + h / 2;
  return middle < 0.45 ? 'top' : middle < 0.7 ? 'middle' : 'bottom';
};

/**
 * The zones that moved, one per run of consecutive changed rows (a new title at the top and new
 * figures at the bottom are two zones, not one box over the whole page). Empty when nothing did.
 */
export function zonesBetween(a: Float32Array, b: Float32Array): Zone[] {
  const mask = changed(a, b);
  const zones: Zone[] = [];
  let run: { top: number; minC: number; maxC: number } | null = null;
  const close = (bottom: number) => {
    if (!run) return;
    // A cell's margin around the run, so the outline frames the change instead of cutting it.
    const x = Math.max(0, (run.minC - 0.5) / COLS);
    const y = Math.max(0, (run.top - 0.5) / ROWS);
    const right = Math.min(1, (run.maxC + 1.5) / COLS);
    const low = Math.min(1, (bottom + 0.5) / ROWS);
    zones.push({ x, y, w: right - x, h: low - y, band: bandOf(y, low - y) });
    run = null;
  };
  for (let r = 0; r < ROWS; r++) {
    let minC = COLS;
    let maxC = -1;
    for (let c = 0; c < COLS; c++)
      if (mask[r * COLS + c]) {
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
      }
    if (maxC < 0) {
      close(r);
      continue;
    }
    if (!run) run = { top: r, minC, maxC };
    else {
      run.minC = Math.min(run.minC, minC);
      run.maxC = Math.max(run.maxC, maxC);
    }
  }
  close(ROWS);
  // The hosting stamps a small badge in the bottom-right corner of some builds and not others:
  // a zone that fits inside that corner is the badge, not the release.
  return zones.filter((z) => !(z.x >= 0.7 && z.y >= 0.85 && z.x + z.w <= 1 && z.h <= 0.15));
}

async function means(src: string): Promise<Float32Array | null> {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const width = 320;
  const height = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * width));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  try {
    return cellMeans(ctx.getImageData(0, 0, width, height).data, width, height);
  } catch {
    return null;
  }
}

/** Compares two pictures by address; null when either cannot be read, [] when nothing moved. */
export async function changedZones(before: string, after: string): Promise<Zone[] | null> {
  const [a, b] = await Promise.all([means(before), means(after)]);
  return a && b ? zonesBetween(a, b) : null;
}
