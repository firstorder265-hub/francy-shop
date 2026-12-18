const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB per image

function ensureUploadsDir(uploadsDir) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

function parseBase64Image(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw new Error('Invalid image payload.');
  }
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Unsupported image format. Please upload JPG, PNG, or WEBP.');
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error('Unsupported image type. Allowed: JPG, PNG, WEBP, GIF, AVIF.');
  }
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) throw new Error('Uploaded image file is empty.');
  if (buffer.length > MAX_UPLOAD_BYTES) throw new Error('Image is too large. Maximum size is 8 MB.');

  const filename = `cloth-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
  return { filename, mime, buffer };
}

function parseRawBufferImage(buffer, mimeType) {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const ext = ALLOWED_MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error('Unsupported image type. Allowed: JPG, PNG, WEBP, GIF, AVIF.');
  }
  if (!buffer || buffer.length === 0) throw new Error('Uploaded image file is empty.');
  if (buffer.length > MAX_UPLOAD_BYTES) throw new Error('Image is too large. Maximum size is 8 MB.');

  const filename = `cloth-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
  return { filename, mime, buffer };
}

async function saveBase64Image(dataUrl, uploadsDir, db = null) {
  const { filename, mime, buffer } = parseBase64Image(dataUrl);
  ensureUploadsDir(uploadsDir);
  fs.writeFileSync(path.join(uploadsDir, filename), buffer);
  if (db && typeof db.saveMedia === 'function') {
    await db.saveMedia(filename, mime, buffer);
  }
  return `/uploads/${filename}`;
}

async function saveRawBufferImage(buffer, mimeType, uploadsDir, db = null) {
  const { filename, mime, buffer: buf } = parseRawBufferImage(buffer, mimeType);
  ensureUploadsDir(uploadsDir);
  fs.writeFileSync(path.join(uploadsDir, filename), buf);
  if (db && typeof db.saveMedia === 'function') {
    await db.saveMedia(filename, mime, buf);
  }
  return `/uploads/${filename}`;
}

module.exports = {
  MAX_UPLOAD_BYTES,
  ensureUploadsDir,
  saveBase64Image,
  saveRawBufferImage,
};
