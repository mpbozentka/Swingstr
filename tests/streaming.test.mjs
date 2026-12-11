import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import {
  loadVideoUrl,
  loadInboxVideoUrl,
  copyLibraryVideo,
  checkLibraryChangedElsewhere,
  libraryChangedElsewhere,
} from '../src/utils/storage.js';
import { frameRateFromContainer } from '../src/utils/frameRate.js';

function browserGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

function makeBox(type, payload, { extended = false } = {}) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.concat(payload);
  const headerSize = extended ? 16 : 8;
  const total = headerSize + body.length;
  const buf = Buffer.alloc(total);
  if (extended) {
    buf.writeUInt32BE(1, 0);
    buf.write(type, 4, 4, 'ascii');
    buf.writeBigUInt64BE(BigInt(total), 8);
  } else {
    buf.writeUInt32BE(total, 0);
    buf.write(type, 4, 4, 'ascii');
  }
  body.copy(buf, headerSize);
  return buf;
}

function makeMp4({ timescale = 60000, sampleDelta = 1000, sampleCount = 120, mdatBytes = 256 * 1024, extendedMdat = false } = {}) {
  const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00isommp41', 'latin1'));

  const hdlrPayload = Buffer.alloc(24);
  hdlrPayload.write('vide', 8, 4, 'ascii');
  const hdlr = makeBox('hdlr', hdlrPayload);

  const mdhdPayload = Buffer.alloc(24);
  mdhdPayload.writeUInt8(0, 0); // version 0
  mdhdPayload.writeUInt32BE(timescale, 12);
  const mdhd = makeBox('mdhd', mdhdPayload);

  const sttsPayload = Buffer.alloc(16);
  sttsPayload.writeUInt32BE(1, 4); // 1 entry
  sttsPayload.writeUInt32BE(sampleCount, 8);
  sttsPayload.writeUInt32BE(sampleDelta, 12);
  const stts = makeBox('stts', sttsPayload);

  const stbl = makeBox('stbl', [stts]);
  const minf = makeBox('minf', [stbl]);
  const mdia = makeBox('mdia', [mdhd, hdlr, minf]);
  const trak = makeBox('trak', [mdia]);
  const moov = makeBox('moov', [trak]);

  const mdat = makeBox('mdat', Buffer.alloc(mdatBytes), { extended: extendedMdat });
  return {
    buffer: Buffer.concat([ftyp, mdat, moov]),
    moovSize: moov.length,
  };
}

async function startTestServer(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return `http://127.0.0.1:${port}/clip.mp4`;
}

test('storage streaming helpers are blocked/null on the website', async (t) => {
  browserGlobal(t, 'window', {});

  assert.equal(await loadVideoUrl('vid-1'), null);
  assert.equal(await loadInboxVideoUrl('swing.mov'), null);
  await assert.rejects(
    copyLibraryVideo('vid-1', 'Inbox/swing.mov', { studentName: 'Alex' }),
    /only in the desktop app/
  );
  assert.equal(await checkLibraryChangedElsewhere(), false);
  assert.equal(libraryChangedElsewhere(), false);
});

test('storage streaming helpers delegate to desktop preload APIs', async (t) => {
  const getVideoUrl = t.mock.fn(async (id) => ({
    url: `http://127.0.0.1:17832/_library/videos/Alex%20Pro/Swing__${id}.mp4`,
    name: `Swing__${id}.mp4`,
    localRelPath: `videos/Alex Pro/Swing__${id}.mp4`,
  }));
  const getInboxVideoUrl = t.mock.fn(async (name) => ({
    url: `http://127.0.0.1:17832/_library/Inbox/${encodeURIComponent(name)}`,
    name,
    localRelPath: `Inbox/${name}`,
  }));
  const copyDesktop = t.mock.fn(async () => '/tmp/Swingstr Library/videos/Alex Pro/Swing__vid-2.mov');
  const changedAsync = t.mock.fn(async () => true);
  const changedSync = t.mock.fn(() => { throw new Error('should not call sync check'); });

  browserGlobal(t, 'window', {
    swingstrDesktop: {
      enabled: true,
      saveVideo: async () => {},
      saveStudents: async () => {},
      getVideoUrl,
      getInboxVideoUrl,
      copyLibraryVideo: copyDesktop,
      libraryChangedSinceLoadAsync: changedAsync,
      libraryChangedSinceLoad: changedSync,
    },
  });

  const video = await loadVideoUrl('vid-1');
  assert.equal(video.localRelPath, 'videos/Alex Pro/Swing__vid-1.mp4');
  assert.equal(getVideoUrl.mock.callCount(), 1);

  const inbox = await loadInboxVideoUrl('IMG 001.mov');
  assert.equal(inbox.url, 'http://127.0.0.1:17832/_library/Inbox/IMG%20001.mov');
  assert.equal(inbox.localRelPath, 'Inbox/IMG 001.mov');

  const meta = { studentName: 'Alex Pro', label: 'Swing' };
  const copied = await copyLibraryVideo('vid-2', 'Inbox/IMG 001.mov', meta);
  assert.equal(copied, '/tmp/Swingstr Library/videos/Alex Pro/Swing__vid-2.mov');
  assert.deepEqual(copyDesktop.mock.calls[0].arguments, ['vid-2', 'Inbox/IMG 001.mov', meta]);

  assert.equal(await checkLibraryChangedElsewhere(), true);
  assert.equal(changedAsync.mock.callCount(), 1);
  assert.equal(changedSync.mock.callCount(), 0);
});

test('checkLibraryChangedElsewhere falls back to sync when async IPC is absent', async (t) => {
  const changedSync = t.mock.fn(() => true);
  browserGlobal(t, 'window', {
    swingstrDesktop: {
      enabled: true,
      saveVideo: async () => {},
      saveStudents: async () => {},
      libraryChangedSinceLoad: changedSync,
    },
  });

  assert.equal(await checkLibraryChangedElsewhere(), true);
  assert.equal(changedSync.mock.callCount(), 1);
});

test('frameRateFromContainer reads a local Blob directly without calling fetch', async (t) => {
  const { buffer } = makeMp4({ timescale: 240000, sampleDelta: 1000, mdatBytes: 128 * 1024 });
  const blob = new Blob([buffer], { type: 'video/mp4' });

  browserGlobal(t, 'fetch', () => {
    throw new Error('fetch should not be called when a Blob/File is provided');
  });

  const fps = await frameRateFromContainer('blob:fake-url', undefined, blob);
  assert.equal(fps, 240);
});

test('frameRateFromContainer walks MP4 boxes over HTTP Range without downloading mdat', async (t) => {
  const { buffer, moovSize } = makeMp4({
    timescale: 120000,
    sampleDelta: 1000,
    mdatBytes: 512 * 1024,
    extendedMdat: true,
  });
  let totalBytesSent = 0;
  let rangeRequests = 0;

  const url = await startTestServer(t, (req, res) => {
    const range = req.headers.range;
    assert.ok(range, 'expected Range header');
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    assert.ok(match);
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), buffer.length - 1);
    const slice = buffer.subarray(start, end + 1);
    rangeRequests += 1;
    totalBytesSent += slice.length;
    res.writeHead(206, {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${buffer.length}`,
      'Content-Length': slice.length,
    });
    res.end(slice);
  });

  const fps = await frameRateFromContainer(url);
  assert.equal(fps, 120);
  // 3 box headers (ftyp, mdat, moov) + moov body = 4 small requests
  assert.equal(rangeRequests, 4);
  assert.ok(totalBytesSent < moovSize + 128, `expected tiny transfer, got ${totalBytesSent} bytes`);
});

test('frameRateFromContainer returns null quickly for non-MP4 streams over Range', async (t) => {
  // WebM EBML magic bytes padded to 128KB
  const webm = Buffer.alloc(128 * 1024);
  webm.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  let bytesSent = 0;

  const url = await startTestServer(t, (req, res) => {
    const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), webm.length - 1);
    const slice = webm.subarray(start, end + 1);
    bytesSent += slice.length;
    res.writeHead(206, {
      'Content-Type': 'video/webm',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${webm.length}`,
      'Content-Length': slice.length,
    });
    res.end(slice);
  });

  const fps = await frameRateFromContainer(url);
  assert.equal(fps, null);
  assert.equal(bytesSent, 16);
});

test('frameRateFromContainer handles servers that ignore Range (200) or reject Range (416)', async (t) => {
  const { buffer } = makeMp4({ timescale: 60000, sampleDelta: 1000, mdatBytes: 16 * 1024 });

  // Server ignoring Range and replying 200 OK in one shot
  let count200 = 0;
  const url200 = await startTestServer(t, (_req, res) => {
    count200 += 1;
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': buffer.length });
    res.end(buffer);
  });
  assert.equal(await frameRateFromContainer(url200), 60);
  assert.equal(count200, 1);

  // Server rejecting Range requests, requiring fallback plain GET
  let requests = 0;
  const urlFallback = await startTestServer(t, (req, res) => {
    requests += 1;
    if (req.headers.range) {
      res.writeHead(416, { 'Content-Range': `bytes */${buffer.length}` });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': buffer.length });
    res.end(buffer);
  });
  assert.equal(await frameRateFromContainer(urlFallback), 60);
  assert.equal(requests, 2);
});
