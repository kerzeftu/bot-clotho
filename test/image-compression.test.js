import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, saveConfig } from '../src/config.js';

test('existing config opts out, explicit CAS edit survives reload', async t => {
  const root = await mkdtemp(join(tmpdir(), 'media9-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal((await loadConfig(root)).media.imageCompression.enabled, !!sharp);
  await mkdir(join(root, 'data'));
  await writeFile(join(root, 'data/config.json'), '{}');
  const prior = await loadConfig(root);
  assert.equal(prior.media.imageCompression.enabled, false);
  await assert.rejects(saveConfig(root, { media: { imageCompression: { targetKiB: 31 } } }), /targetKiB/);
  await saveConfig(root, config, { expectedVersion: prior.version });
  assert.deepEqual((await loadConfig(root)).media, config.media);
  await assert.rejects(saveConfig(root, config, { expectedVersion: prior.version }), { code: 'VERSION_CONFLICT' });
});
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { processImage, defaultCompression, imageLimit } from '../src/media/image-compression.js';
const sharp = await import('sharp').then(m => m.default).catch(() => null);
const config = { media: { imageCompression: { ...defaultCompression, enabled: true, targetKiB: 32 } } };
const run = bytes => processImage(bytes, config, 'outbound');

test('wire budget, driver and target each bound output even with compression disabled', async () => {
  assert.equal(imageLimit(config, 'outbound', { base64Budget: 4001 }).limit, 3000);
  assert.equal(imageLimit(config, 'outbound', { maxBytes: 25000 }).limit, 25000);
  assert.equal(imageLimit(config, 'outbound').limit, 32768);
  assert.equal(imageLimit(config, 'modelInput').enabled, false);
  await assert.rejects(processImage(Buffer.alloc(100), {}, 'outbound', { maxBytes: 99 }), /image_transport_limit/);
  await assert.rejects(run(Buffer.from('<svg/>')), /image_format/);
  await assert.rejects(run(Buffer.alloc(8388609)), /image_input_limit/);
});

for (const channels of [3, 4]) test(`bounded static ${channels} channels`, { skip: !sharp }, async () => {
  const bytes = await sharp(randomBytes(512 * 512 * channels), { raw: { width: 512, height: 512, channels } }).png().toBuffer();
  const out = await run(bytes);
  assert.ok(out.bytes.length <= 32768);
  assert.notEqual(out.sha256, out.originalSha256);
  const meta = await sharp(out.bytes).metadata();
  assert.ok(meta.width <= 512);
  assert.equal(meta.hasAlpha, channels === 4);
  assert.equal((await run(out.bytes)).bytes, out.bytes);
});

test('animated GIF stays byte identical or fails explicitly', { skip: !sharp }, async () => {
  const gif = await sharp(randomBytes(128 * 256 * 3), { raw: { width: 128, height: 256, channels: 3, pageHeight: 128 } }).gif({ delay: [100, 200] }).toBuffer();
  assert.equal((await sharp(gif).metadata()).pages, 2);
  await assert.rejects(run(gif), /image_animation_limit/);
  const out = await processImage(gif, { media: { imageCompression: defaultCompression } }, 'outbound');
  assert.equal(out.bytes, gif);
});
