'use strict';

const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

function file(name) {
  return path.join(app.getPath('userData'), name);
}

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, data) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const target = file(name);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, target);
}

/** Cifra con DPAPI de Windows (safeStorage) los tokens de la cuenta. */
function encrypt(text) {
  if (!text) return null;
  if (safeStorage.isEncryptionAvailable()) return `enc:${safeStorage.encryptString(text).toString('base64')}`;
  return `raw:${Buffer.from(text, 'utf8').toString('base64')}`;
}

function decrypt(value) {
  if (!value) return null;
  try {
    if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
    if (value.startsWith('raw:')) return Buffer.from(value.slice(4), 'base64').toString('utf8');
  } catch {
    return null;
  }
  return null;
}

module.exports = { file, readJson, writeJson, encrypt, decrypt };
