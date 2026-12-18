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

function saveBase64Image(dataUrl, uploadsDir) {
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
  if (buffer.length === 0) {
    throw new Error('Uploaded image file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image is too large. Maximum size is 8 MB.');
  }

  ensureUploadsDir(uploadsDir);
  const filename = `cloth-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

function saveRawBufferImage(buffer, mimeType, uploadsDir) {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const ext = ALLOWED_MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error('Unsupported image type. Allowed: JPG, PNG, WEBP, GIF, AVIF.');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded image file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image is too large. Maximum size is 8 MB.');
  }

  ensureUploadsDir(uploadsDir);
  const filename = `cloth-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

module.exports = {
  MAX_UPLOAD_BYTES,
  ensureUploadsDir,
  saveBase64Image,
  saveRawBufferImage,
};
