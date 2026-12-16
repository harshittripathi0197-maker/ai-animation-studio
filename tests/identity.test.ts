import { describe, expect, it } from 'vitest';
import { sha256Hex, stableStringify } from '../src/utils/hash';
import { buildManifest, getManifest } from '../src/characters/dna';

describe('hashing', () => {
  it('matches the SHA-256 test vector for "abc"', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches the SHA-256 test vector for the empty string', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('is stable regardless of object key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe(
      stableStringify({ a: [2, { c: 3, d: 4 }], b: 1 })
    );
  });
});

describe('character identity', () => {
  it('produces a stable identity hash across calls', () => {
    const first = buildManifest(getManifest('pip'));
    const second = buildManifest(getManifest('pip'));
    expect(first.identityHash).toBe(second.identityHash);
    expect(first.identityHash).toHaveLength(64);
  });

  it('gives different characters different identities', () => {
    expect(getManifest('pip').identityHash).not.toBe(getManifest('lumi').identityHash);
  });

  it('changes the identity hash when appearance is edited', () => {
    const original = getManifest('pip');
    const edited = buildManifest({
      ...original,
      appearance: { ...original.appearance, hair: '#000000' }
    });
    expect(edited.identityHash).not.toBe(original.identityHash);
  });

  it('rejects unknown characters instead of inventing one', () => {
    expect(() => getManifest('nobody')).toThrow(/Unknown character/);
  });
});
