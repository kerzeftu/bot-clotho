import { createHash } from 'node:crypto';

// Native support is optional. Never silently ignore an enabled policy.
const sharp = await import('sharp').then(m => m.default).catch(() => null);
export const compressionAvailable = typeof sharp === 'function';
export const defaultCompression = Object.freeze({
  enabled: compressionAvailable,
  targetKiB: 512,
  applyTo: Object.freeze({ stickerUpload: true, stickerCollect: true, outbound: true, modelInput: false }),
});
const HARD = 8 * 1024 * 1024;
const PIXELS = 24_000_000;
const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex');
let active = 0;

export class ImagePolicyError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function reject(code) { throw new ImagePolicyError(code); }

// Parse PNG chunks rather than trusting the first page exposed by libvips.
function apng(bytes) {
  for (let i = 8; i + 12 <= bytes.length;) {
    const type = bytes.toString('ascii', i + 4, i + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    i += 12 + bytes.readUInt32BE(i);
  }
  return false;
}

export function imageLimit(config, purpose, { maxBytes = HARD, base64Budget = 4 * Math.ceil(HARD / 3) } = {}) {
  const policy = config?.media?.imageCompression;
  const enabled = policy?.enabled === true && policy.applyTo?.[purpose] === true;
  const limit = Math.min(HARD, maxBytes, 3 * Math.floor(base64Budget / 4), enabled ? policy.targetKiB * 1024 : HARD);
  if (!Number.isSafeInteger(limit) || limit < 1) reject('image_invalid_limit');
  return { enabled, limit };
}

export async function imageCopy(dataUrl, config, purpose, limits) {
  const { enabled, limit } = imageLimit(config, purpose, limits);
  const offset = dataUrl.indexOf(',') + 1;
  if (!offset || !/^data:image\/[\w.+-]+;base64,$/i.test(dataUrl.slice(0, offset))) reject('image_format');
  if (dataUrl.length - offset > Math.ceil(HARD / 3) * 4) reject('image_input_limit');
  if (!enabled && dataUrl.length - offset <= Math.floor(limit / 3) * 4) return dataUrl;
  const result = await processImage(Buffer.from(dataUrl.slice(offset), 'base64'), config, purpose, limits);
  return result.mime ? `data:${result.mime};base64,${result.bytes.toString('base64')}` : dataUrl;
}

export async function processImage(bytes, config, purpose, limits) {
  const { enabled, limit } = imageLimit(config, purpose, limits);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > HARD) reject('image_input_limit');
  if (!enabled) {
    if (bytes.length > limit) reject('image_transport_limit');
    return { bytes, limit, status: 'disabled' };
  }
  const header = bytes.toString('latin1', 0, 12);
  if (!header.startsWith('\x89PNG\r\n\x1a\n') && !header.startsWith('\xff\xd8\xff') &&
      !/^GIF8[79]a/.test(header) && !/^RIFF[\s\S]{4}WEBP/.test(header)) reject('image_format');
  if (!sharp) reject('image_encoder_unavailable');
  if (active >= 2) reject('image_encoder_busy');
  active++;
  const deadline = Date.now() + 8000;
  function open(buffer) {
    const left = deadline - Date.now();
    if (left <= 0) reject('image_timeout');
    return sharp(buffer, { animated: true, limitInputPixels: PIXELS, failOn: 'warning' })
      .timeout({ seconds: Math.ceil(left / 1000) });
  }
  try {
    const meta = await open(bytes).metadata();
    if (!Object.hasOwn(MIME, meta.format)) reject('image_format');
    if (meta.width > 16384 || (meta.pageHeight ?? meta.height) > 16384 ||
        meta.width * meta.height > PIXELS || (meta.pages ?? 1) > 100) reject('image_geometry');
    const animated = meta.pages > 1 || (meta.format === 'png' && apng(bytes));
    if (animated && bytes.length > limit) reject('image_animation_limit');
    // No APNG decoder here: do not claim a complete frame validation.
    if (meta.format === 'png' && animated) reject('image_apng_unsupported');
    const originalSha256 = fingerprint(bytes);
    async function finish(output, status) {
      const decoded = await open(output).metadata();
      if (!Object.hasOwn(MIME, decoded.format) || (meta.hasAlpha && !decoded.hasAlpha)) reject('image_output_invalid');
      await open(output).raw().toBuffer();
      if (Date.now() > deadline) reject('image_timeout');
      return { bytes: output, status, limit, mime: MIME[decoded.format], originalSha256,
        sha256: fingerprint(output), inputBytes: bytes.length, outputBytes: output.length };
    }
    if (bytes.length <= limit) return await finish(bytes, 'unchanged');
    const side = Math.max(meta.width, meta.height);
    for (const [scale, quality] of [[1, 0], [1, 84], [.8, 72], [.5, 64], [.3, 55], [.15, 48]]) {
      const edge = Math.max(1, Math.round(side * scale));
      const image = open(bytes).autoOrient().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
      const output = await (quality === 0 ? image.png({ compressionLevel: 9 }) :
        meta.hasAlpha ? image.webp({ quality, alphaQuality: 100 }) : image.jpeg({ quality })).toBuffer();
      if (output.length <= limit) return await finish(output, 'compressed');
    }
    reject('image_target_unreachable');
  } catch (error) {
    if (error instanceof ImagePolicyError) throw error;
    reject(/timeout/i.test(error.message) ? 'image_timeout' : 'image_decode_failed');
  } finally { active--; }
}
