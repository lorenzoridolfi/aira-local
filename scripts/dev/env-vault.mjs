/**
 * Criptografia/descriptografia do vault de .env usando AES-256-GCM + scrypt.
 *
 * A chave é lida de scripts/dev/.vault-key (arquivo gitignored com 64 chars hex).
 * Gere uma vez:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" > scripts/dev/.vault-key
 *
 * Compartilhe .vault-key com os devs via canal seguro (1Password, Notion, etc.)
 * NUNCA commite .vault-key no repositório.
 */

import { scryptSync, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const VAULT_KEY_FILE = join(dirname(fileURLToPath(import.meta.url)), '.vault-key');

/** Retorna o caminho absoluto do arquivo .vault-key. */
export function vaultKeyPath() {
  return VAULT_KEY_FILE;
}

/** Lê a chave do .vault-key. Retorna Buffer ou null se o arquivo não existir. */
export function readVaultKey() {
  if (!existsSync(VAULT_KEY_FILE)) return null;
  const raw = readFileSync(VAULT_KEY_FILE, 'utf8').trim();
  if (raw.length !== 64) return null;
  return Buffer.from(raw, 'hex');
}

function deriveKey(keyBuf, salt, { N = 16384, r = 8, p = 1 } = {}) {
  return scryptSync(keyBuf, salt, 32, { N, r, p });
}

/**
 * Criptografa uma string plaintext com a chave fornecida.
 * Retorna um objeto JSON-serializável para salvar em envs.enc.
 */
export function encryptEnvs(plaintext, keyBuf) {
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const N = 16384, r = 8, p = 1;
  const key = deriveKey(keyBuf, salt, { N, r, p });
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    kdf: 'scrypt',
    N, r, p,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: data.toString('hex'),
  };
}

/**
 * Descriptografa um vault (objeto parseado de envs.enc) com a chave fornecida.
 * Retorna a string plaintext original.
 */
export function decryptEnvs(vault, keyBuf) {
  if (vault.v !== 1 || vault.kdf !== 'scrypt') {
    throw new Error(`formato de vault não suportado (v=${vault.v}, kdf=${vault.kdf})`);
  }
  const salt = Buffer.from(vault.salt, 'hex');
  const iv = Buffer.from(vault.iv, 'hex');
  const tag = Buffer.from(vault.tag, 'hex');
  const data = Buffer.from(vault.data, 'hex');
  const key = deriveKey(keyBuf, salt, vault);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
