// Reed-Solomon 擦除码（GF(256)，范德蒙德矩阵实现，非系统性）
// 用途：LoRa 每条包很短（≤255 字节），长消息分片传输时，
// 发 k 个数据片 + m 个冗余片，路上丢任意 ≤m 片都能完整恢复。
// 比汉明码强得多，二维码/RAID/卫星同款思路。

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d; // AES 同款不可约多项式
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

const mul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
const inv = (a: number): number => EXP[255 - LOG[a]];

/** 范德蒙德矩阵 V[i][j] = α_i^j，α_i = i+1（1..n，避开 0） */
function buildV(n: number, k: number): number[][] {
  const V: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < k; j++) row.push(EXP[((i + 1) * j) % 255]);
    V.push(row);
  }
  return V;
}

/** GF(256) 矩阵求逆（高斯-约当消元） */
function matInv(M: number[][]): number[][] {
  const n = M.length;
  const aug: number[][] = M.map((row, i) => {
    const a = new Array<number>(2 * n).fill(0);
    for (let j = 0; j < n; j++) a[j] = row[j];
    a[n + i] = 1;
    return a;
  });
  for (let col = 0; col < n; col++) {
    let pivot = col;
    while (pivot < n && aug[pivot][col] === 0) pivot++;
    if (pivot === n) throw new Error('矩阵奇异，不可逆');
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const ip = inv(aug[col][col]);
    for (let j = 0; j < 2 * n; j++) aug[col][j] = mul(aug[col][j], ip);
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = aug[r][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) aug[r][j] ^= mul(f, aug[col][j]);
    }
  }
  return aug.map((row) => row.slice(n));
}

/** 编码：k 个数据分片 + nParity 个冗余分片，返回 k+nParity 个分片 */
export function rsEncode(dataShards: Uint8Array[], nParity: number): Uint8Array[] {
  const k = dataShards.length;
  const L = dataShards[0].length;
  const n = k + nParity;
  const V = buildV(n, k);
  const out: Uint8Array[] = [];
  for (let i = 0; i < n; i++) {
    const shard = new Uint8Array(L);
    for (let j = 0; j < k; j++) {
      const c = V[i][j];
      if (c === 0) continue;
      for (let b = 0; b < L; b++) shard[b] ^= mul(c, dataShards[j][b]);
    }
    out.push(shard);
  }
  return out;
}

/** 解码：从任意 k 个分片（带编号）恢复 k 个数据片。totalCount = k + nParity */
export function rsDecode(received: { index: number; data: Uint8Array }[], k: number, totalCount: number): Uint8Array[] {
  if (received.length < k) throw new Error('收到的分片不足，无法恢复');
  const L = received[0].data.length;
  const V = buildV(totalCount, k);
  const rows = received.slice(0, k);
  const sub = rows.map((r) => V[r.index].slice()); // k×k 子矩阵
  const subInv = matInv(sub);

  const out: Uint8Array[] = [];
  for (let j = 0; j < k; j++) {
    const shard = new Uint8Array(L);
    for (let r = 0; r < k; r++) {
      const c = subInv[j][r];
      if (c === 0) continue;
      for (let b = 0; b < L; b++) shard[b] ^= mul(c, rows[r].data[b]);
    }
    out.push(shard);
  }
  return out;
}
