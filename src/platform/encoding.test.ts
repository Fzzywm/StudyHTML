import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { IncrementalSha256, utf8ByteLength, utf8Chunks } from './encoding';

describe('bounded UTF-8 encoding', () => {
  it('counts UTF-8 bytes without encoding the whole string', () => {
    expect(utf8ByteLength('')).toBe(0);
    expect(utf8ByteLength('StudyHTML')).toBe(9);
    expect(utf8ByteLength('中文')).toBe(6);
    expect(utf8ByteLength('A😀B')).toBe(6);
    expect(utf8ByteLength('\uD800')).toBe(3);
  });

  it('emits bounded chunks without splitting surrogate pairs', () => {
    const source = 'A😀B中文C';
    const chunks = [...utf8Chunks(source, 4)];

    expect(chunks.every((chunk) => chunk.length <= 4)).toBe(true);
    expect(chunks.map((chunk) => new TextDecoder().decode(chunk)).join('')).toBe(source);
    expect(chunks.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(utf8ByteLength(source));
  });
});

describe('incremental SHA-256', () => {
  it('matches SHA-256 across empty, block-boundary, and multi-chunk inputs', () => {
    const inputs = [
      new Uint8Array(),
      new TextEncoder().encode('abc'),
      new Uint8Array(64).fill(7),
      new TextEncoder().encode('StudyHTML 中文 😀'.repeat(10_000)),
    ];

    for (const input of inputs) {
      const hash = new IncrementalSha256();
      for (let offset = 0; offset < input.length; offset += 97) {
        hash.update(input.subarray(offset, Math.min(offset + 97, input.length)));
      }
      expect(hash.digest()).toBe(createHash('sha256').update(input).digest('hex'));
    }
  });
});
