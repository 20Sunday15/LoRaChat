/**
 * 可靠的随机字节生成。
 * 优先用系统密码学随机（crypto.getRandomValues），取不到就兜底 Math.random。
 * 好友码/盐/nonce 都用它，避免在 Hermes 里裸调 crypto 出错。
 */
export function randomBytes(len: number): Uint8Array {
  const arr = new Uint8Array(len);
  try {
    const g = globalThis as any;
    if (g && g.crypto && typeof g.crypto.getRandomValues === 'function') {
      g.crypto.getRandomValues(arr);
      return arr;
    }
  } catch {}
  for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  return arr;
}
