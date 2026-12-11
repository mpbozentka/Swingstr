// Browsers don't expose a video's frame rate. For MP4/MOV (what phones and
// yt-dlp produce) read it from the container: the video track's media
// timescale divided by its most common sample duration (stts). That's exact
// and needs no playback.

const COMMON_RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 100, 119.88, 120, 240];

export function snapRate(fps) {
  const near = COMMON_RATES.reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
  return Math.abs(near - fps) / near < 0.015 ? near : Math.round(fps * 100) / 100;
}

function boxes(view, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = view.getUint32(p);
    const type = String.fromCharCode(view.getUint8(p + 4), view.getUint8(p + 5), view.getUint8(p + 6), view.getUint8(p + 7));
    let header = 8;
    if (size === 1) { size = Number(view.getBigUint64(p + 8)); header = 16; }
    else if (size === 0) size = end - p;
    if (size < header || p + size > end) break;
    out.push({ type, start: p + header, end: p + size });
    p += size;
  }
  return out;
}

const child = (view, box, type) => boxes(view, box.start, box.end).find((b) => b.type === type);

function rateFromMoov(view, moov) {
  for (const trak of boxes(view, moov.start, moov.end).filter((b) => b.type === 'trak')) {
    const mdia = child(view, trak, 'mdia');
    const hdlr = mdia && child(view, mdia, 'hdlr');
    if (!hdlr) continue;
    const handler = String.fromCharCode(...[8, 9, 10, 11].map((o) => view.getUint8(hdlr.start + o)));
    if (handler !== 'vide') continue;
    const mdhd = child(view, mdia, 'mdhd');
    const version = view.getUint8(mdhd.start);
    const timescale = view.getUint32(mdhd.start + (version === 1 ? 20 : 12));
    const stts = child(view, child(view, child(view, mdia, 'minf'), 'stbl'), 'stts');
    const entries = view.getUint32(stts.start + 4);
    let best = { count: 0, delta: 0 };
    for (let i = 0; i < entries; i++) {
      const count = view.getUint32(stts.start + 8 + i * 8);
      const delta = view.getUint32(stts.start + 12 + i * 8);
      if (count > best.count && delta > 0) best = { count, delta };
    }
    if (timescale && best.delta) return snapRate(timescale / best.delta);
  }
  return null;
}

const MAX_MOOV_BYTES = 32 * 1024 * 1024;
const MAX_TOP_BOXES = 64;

function parseTopBoxHeader(view, remaining) {
  if (view.byteLength < 8) return null;
  let size = view.getUint32(0);
  const type = String.fromCharCode(
    view.getUint8(4),
    view.getUint8(5),
    view.getUint8(6),
    view.getUint8(7),
  );
  let header = 8;
  if (size === 1) {
    if (view.byteLength < 16) return null;
    size = Number(view.getBigUint64(8));
    header = 16;
  } else if (size === 0) {
    size = remaining;
  }
  if (!Number.isFinite(size) || size < header || size > remaining) return null;
  return { type, size, header };
}

function parseContentRangeTotal(headerValue) {
  if (!headerValue) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(headerValue.trim());
  if (!match) return null;
  const total = Number(match[3]);
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

async function readBytes(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

async function rateFromBlob(blob, signal) {
  // Walk top-level box headers without loading the whole file; moov can sit
  // at the start or the end.
  let p = 0;
  let steps = 0;
  while (p + 8 <= blob.size && steps < MAX_TOP_BOXES) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    steps += 1;
    const head = await readBytes(blob, p, Math.min(p + 16, blob.size));
    const box = parseTopBoxHeader(head, blob.size - p);
    if (!box) return null;
    if (box.type === 'moov') {
      if (box.size > MAX_MOOV_BYTES) return null;
      const view = await readBytes(blob, p, p + box.size);
      return rateFromMoov(view, { start: box.header, end: box.size });
    }
    p += box.size;
  }
  return null;
}

async function fetchRangeBytes(src, start, end, signal) {
  const res = await fetch(src, {
    headers: { Range: `bytes=${start}-${end}` },
    signal,
  });
  if (res.status !== 206) {
    res.body?.cancel?.().catch(() => {});
    return null;
  }
  return new DataView(await res.arrayBuffer());
}

async function rateFromHttpRange(src, signal) {
  try {
    const firstRes = await fetch(src, {
      headers: { Range: 'bytes=0-15' },
      signal,
    });
    if (firstRes.status === 200) {
      // Server ignored Range and sent the entire file — parse it once rather than re-fetching.
      const blob = await firstRes.blob();
      return { fallback: false, fps: await rateFromBlob(blob, signal) };
    }
    if (firstRes.status !== 206) {
      firstRes.body?.cancel?.().catch(() => {});
      return { fallback: true, fps: null };
    }
    const totalSize = parseContentRangeTotal(firstRes.headers.get('content-range'));
    if (!totalSize) {
      firstRes.body?.cancel?.().catch(() => {});
      return { fallback: true, fps: null };
    }
    let head = new DataView(await firstRes.arrayBuffer());
    let p = 0;
    let steps = 0;
    while (p + 8 <= totalSize && steps < MAX_TOP_BOXES) {
      steps += 1;
      if (!head) {
        const end = Math.min(p + 15, totalSize - 1);
        head = await fetchRangeBytes(src, p, end, signal);
        if (!head) return { fallback: true, fps: null };
      }
      const box = parseTopBoxHeader(head, totalSize - p);
      head = null;
      if (!box) return { fallback: false, fps: null };
      if (box.type === 'moov') {
        if (box.size > MAX_MOOV_BYTES) return { fallback: false, fps: null };
        const moovView = await fetchRangeBytes(src, p, p + box.size - 1, signal);
        if (!moovView || moovView.byteLength < box.size) return { fallback: true, fps: null };
        return {
          fallback: false,
          fps: rateFromMoov(moovView, { start: box.header, end: box.size }),
        };
      }
      p += box.size;
    }
    return { fallback: false, fps: null };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return { fallback: true, fps: null };
  }
}

/** Frame rate from an MP4/MOV container, or null if it can't be read. */
export async function frameRateFromContainer(src, signal, file = null) {
  try {
    if (file instanceof Blob) {
      return await rateFromBlob(file, signal);
    }
    if (!src) return null;
    if (typeof src === 'string' && /^https?:\/\//i.test(src)) {
      const ranged = await rateFromHttpRange(src, signal);
      if (!ranged.fallback) return ranged.fps;
    }
    const res = await fetch(src, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await rateFromBlob(blob, signal);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
  }
  return null;
}
