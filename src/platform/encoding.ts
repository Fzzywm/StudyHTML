const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
  0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export class IncrementalSha256 {
  private readonly state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private readonly block = new Uint8Array(64);
  private readonly words = new Uint32Array(64);
  private blockLength = 0;
  private totalLength = 0;
  private digestHex: string | null = null;

  update(bytes: Uint8Array): this {
    if (this.digestHex) throw new Error('SHA-256 已完成，不能继续更新。');
    this.totalLength += bytes.length;
    let offset = 0;

    if (this.blockLength > 0) {
      const copied = Math.min(64 - this.blockLength, bytes.length);
      this.block.set(bytes.subarray(0, copied), this.blockLength);
      this.blockLength += copied;
      offset += copied;
      if (this.blockLength === 64) {
        this.compress(this.block, 0);
        this.blockLength = 0;
      }
    }

    while (offset + 64 <= bytes.length) {
      this.compress(bytes, offset);
      offset += 64;
    }

    if (offset < bytes.length) {
      this.block.set(bytes.subarray(offset), 0);
      this.blockLength = bytes.length - offset;
    }
    return this;
  }

  digest(): string {
    if (this.digestHex) return this.digestHex;
    this.block[this.blockLength] = 0x80;
    this.blockLength += 1;
    if (this.blockLength > 56) {
      this.block.fill(0, this.blockLength);
      this.compress(this.block, 0);
      this.blockLength = 0;
    }
    this.block.fill(0, this.blockLength, 56);

    const high = Math.floor(this.totalLength / 0x20000000) >>> 0;
    const low = (this.totalLength * 8) >>> 0;
    this.block[56] = high >>> 24;
    this.block[57] = high >>> 16;
    this.block[58] = high >>> 8;
    this.block[59] = high;
    this.block[60] = low >>> 24;
    this.block[61] = low >>> 16;
    this.block[62] = low >>> 8;
    this.block[63] = low;
    this.compress(this.block, 0);

    this.digestHex = Array.from(this.state, (word) => (
      `${word.toString(16).padStart(8, '0')}`
    )).join('');
    return this.digestHex;
  }

  private compress(data: Uint8Array, offset: number): void {
    const words = this.words;
    for (let index = 0; index < 16; index += 1) {
      const start = offset + index * 4;
      words[index] = (
        (data[start] << 24)
        | (data[start + 1] << 16)
        | (data[start + 2] << 8)
        | data[start + 3]
      ) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const x = words[index - 15];
      const y = words[index - 2];
      const sigma0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
      const sigma1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }

    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];
    let e = this.state[4];
    let f = this.state[5];
    let g = this.state[6];
    let h = this.state[7];

    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choose + SHA256_K[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.state[0] = (this.state[0] + a) >>> 0;
    this.state[1] = (this.state[1] + b) >>> 0;
    this.state[2] = (this.state[2] + c) >>> 0;
    this.state[3] = (this.state[3] + d) >>> 0;
    this.state[4] = (this.state[4] + e) >>> 0;
    this.state[5] = (this.state[5] + f) >>> 0;
    this.state[6] = (this.state[6] + g) >>> 0;
    this.state[7] = (this.state[7] + h) >>> 0;
  }
}

export function utf8ByteLength(source: string): number {
  let length = 0;
  for (let index = 0; index < source.length; index += 1) {
    const first = source.charCodeAt(index);
    if (first >= 0xd800 && first <= 0xdbff) {
      const second = source.charCodeAt(index + 1);
      if (second >= 0xdc00 && second <= 0xdfff) {
        length += 4;
        index += 1;
      } else {
        length += 3;
      }
    } else if (first >= 0xdc00 && first <= 0xdfff) {
      length += 3;
    } else if (first <= 0x7f) {
      length += 1;
    } else if (first <= 0x7ff) {
      length += 2;
    } else {
      length += 3;
    }
  }
  return length;
}

export function* utf8Chunks(source: string, maxBytes: number): Generator<Uint8Array> {
  if (!Number.isInteger(maxBytes) || maxBytes < 4) {
    throw new RangeError('UTF-8 分片大小至少为 4 字节。');
  }
  const chunk = new Uint8Array(maxBytes);
  let length = 0;

  for (let index = 0; index < source.length; index += 1) {
    const first = source.charCodeAt(index);
    let codePoint: number;
    let width: number;
    let consumed = 1;
    if (first >= 0xd800 && first <= 0xdbff) {
      const second = source.charCodeAt(index + 1);
      if (second >= 0xdc00 && second <= 0xdfff) {
        codePoint = 0x10000 + ((first - 0xd800) << 10) + (second - 0xdc00);
        width = 4;
        consumed = 2;
      } else {
        codePoint = 0xfffd;
        width = 3;
      }
    } else if (first >= 0xdc00 && first <= 0xdfff) {
      codePoint = 0xfffd;
      width = 3;
    } else if (first <= 0x7f) {
      codePoint = first;
      width = 1;
    } else if (first <= 0x7ff) {
      codePoint = first;
      width = 2;
    } else {
      codePoint = first;
      width = 3;
    }

    if (length + width > maxBytes) {
      yield chunk.slice(0, length);
      length = 0;
    }
    if (width === 1) {
      chunk[length] = codePoint;
    } else if (width === 2) {
      chunk[length] = 0xc0 | (codePoint >>> 6);
      chunk[length + 1] = 0x80 | (codePoint & 0x3f);
    } else if (width === 3) {
      chunk[length] = 0xe0 | (codePoint >>> 12);
      chunk[length + 1] = 0x80 | ((codePoint >>> 6) & 0x3f);
      chunk[length + 2] = 0x80 | (codePoint & 0x3f);
    } else {
      chunk[length] = 0xf0 | (codePoint >>> 18);
      chunk[length + 1] = 0x80 | ((codePoint >>> 12) & 0x3f);
      chunk[length + 2] = 0x80 | ((codePoint >>> 6) & 0x3f);
      chunk[length + 3] = 0x80 | (codePoint & 0x3f);
    }
    length += width;
    index += consumed - 1;
  }

  if (length > 0) yield chunk.slice(0, length);
}
