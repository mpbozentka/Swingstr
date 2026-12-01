import { test } from 'node:test'
import assert from 'node:assert/strict'
import { downloadableClip, extractXStatusId, isXUrl } from '../src/utils/url.js'

test('X post links resolve to the post id', () => {
  assert.equal(extractXStatusId('https://x.com/DPWorldTour/status/2127568365682061511'), '2127568365682061511')
  assert.equal(extractXStatusId('https://twitter.com/a/status/123?s=20'), '123')
  assert.equal(extractXStatusId('https://mobile.twitter.com/a/status/456/video/1'), '456')
  assert.equal(extractXStatusId('https://www.x.com/i/status/789'), '789')
})

test('non-post X links and other hosts are not X clips', () => {
  assert.equal(isXUrl('https://x.com/DPWorldTour'), false)
  assert.equal(isXUrl('https://x.com/a/status/notanumber'), false)
  assert.equal(isXUrl('https://notx.com/a/status/123'), false)
  assert.equal(isXUrl('javascript:alert(1)'), false)
})

test('downloadableClip picks the source', () => {
  assert.deepEqual(downloadableClip('https://x.com/a/status/123'), { source: 'x', id: '123' })
  assert.deepEqual(downloadableClip('https://youtu.be/dQw4w9WgXcQ'), { source: 'youtube', id: 'dQw4w9WgXcQ' })
  assert.equal(downloadableClip('https://example.com/video.mp4'), null)
})
