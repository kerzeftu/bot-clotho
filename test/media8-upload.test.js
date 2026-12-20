import test from 'node:test';
import assert from 'node:assert/strict';
import { stickerUploadLimits } from '../src/server.js';

test('上传体容纳完整 Base64 和有限元数据，原图仍受配置与 8 MiB 限制', () => {
  for (const n of [1024, 6 * 1024 ** 2, 8 * 1024 ** 2]) {
    const limits = stickerUploadLimits({ stickers: { maxFileSizeBytes: n } });
    const data = `data:image/png;base64,${Buffer.alloc(n).toString('base64')}`;
    const size = Buffer.byteLength(JSON.stringify({data, tags:['图']}));
    assert.equal(limits.raw, n);
    assert.ok(size <= limits.body && size + 16384 > limits.body);
  }
  assert.equal(stickerUploadLimits({ stickers: { maxFileSizeBytes: 1e9 } }).raw, 8 * 1024 ** 2);
});
