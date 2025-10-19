const crypto = require('crypto');
const ALGO = 'aes-256-gcm';

function deriveKey(key) {
  // Expect key to be a passphrase; derive 32-byte key with sha256
  return crypto.createHash('sha256').update(String(key || '')).digest();
}

function encrypt(text, passphrase) {
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decrypt(b64, passphrase) {
  if (!b64) return null;
  const buf = Buffer.from(b64, 'base64');
  const iv = buf.slice(0, 12);
  const tag = buf.slice(12, 28);
  const encrypted = buf.slice(28);
  const key = deriveKey(passphrase);
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return out.toString('utf8');
}

module.exports = { encrypt, decrypt };
