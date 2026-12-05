import { describe, expect, it } from 'vitest';
import {
  hashIterations,
  hashPassword,
  normalizeEmail,
  randomToken,
  sha256Hex,
  validatePassword,
  verifyPassword,
} from '../../src/worker/crypto';

describe('password hashing', () => {
  it('verifies a correct password', async () => {
    const h = await hashPassword('correct horse');
    expect(h.startsWith('pbkdf2-sha256$100000$')).toBe(true);
    expect(await verifyPassword('correct horse', h)).toBe(true);
  });
  it('reads the iteration count from a stored hash', async () => {
    expect(hashIterations(await hashPassword('x', 1234))).toBe(1234);
    expect(hashIterations('garbage')).toBeNull();
    expect(hashIterations('pbkdf2-sha256$abc$s$h')).toBeNull();
  });
  it('rejects a wrong password', async () => {
    expect(await verifyPassword('nope nope', await hashPassword('correct horse', 1000))).toBe(false);
  });
  it('uses a random salt', async () => {
    expect(await hashPassword('same', 1000)).not.toBe(await hashPassword('same', 1000));
  });
  it('reads iterations from the stored hash', async () => {
    const h = await hashPassword('abcdefgh', 1000);
    expect(h.split('$')[1]).toBe('1000');
    expect(await verifyPassword('abcdefgh', h)).toBe(true);
  });
  it('never throws on malformed hashes', async () => {
    const good = await hashPassword('abcdefgh', 1000);
    const [, , salt, hash] = good.split('$');
    for (const bad of [
      'garbage',
      '',
      'pbkdf2-sha256$abc$' + salt + '$' + hash,
      'pbkdf2-sha256$0$' + salt + '$' + hash,
      'pbkdf2-sha256$100001$' + salt + '$' + hash,
      'pbkdf2-sha256$1000$!!!$' + hash,
      'pbkdf2-sha256$1000$' + salt + '$!!!',
      'pbkdf2-sha256$1000$' + salt,
      'other$1000$' + salt + '$' + hash,
    ]) {
      expect(await verifyPassword('x', bad)).toBe(false);
    }
  });
});

describe('tokens and helpers', () => {
  it('randomToken is 43 base64url chars and unique', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });
  it('sha256Hex', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('normalizeEmail', () => {
    expect(normalizeEmail(' Jana@Gmail.COM ')).toBe('jana@gmail.com');
  });
  it('validatePassword', () => {
    expect(validatePassword('1234567')).toBe(false);
    expect(validatePassword('12345678')).toBe(true);
    expect(validatePassword('x'.repeat(1024))).toBe(true);
    expect(validatePassword('x'.repeat(1025))).toBe(false);
  });
});
