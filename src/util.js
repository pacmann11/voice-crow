// Small helpers shared by the game and the headless checks (no DOM here).

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => t * t * (3 - 2 * t);
export const easeOutBack = (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth 1D value noise, periodic over N lattice points.
export function makeNoise(seed, N = 1024) {
  const r = mulberry32(seed);
  const v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = r();
  return (x) => {
    const i = Math.floor(x), f = x - i;
    const a = v[((i % N) + N) % N], b = v[(((i + 1) % N) + N) % N];
    const t = f * f * f * (f * (f * 6 - 15) + 10);
    return a + (b - a) * t;
  };
}

export function fbm(noise, x, oct = 4, gain = 0.5) {
  let sum = 0, amp = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * noise(x * f + i * 31.7); norm += amp; amp *= gain; f *= 2.07; }
  return sum / norm;
}

export function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(c, a = 1) {
  const [r, g, b] = Array.isArray(c) ? c : hex(c);
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}
export function mixColor(c1, c2, t) {
  const a = Array.isArray(c1) ? c1 : hex(c1), b = Array.isArray(c2) ? c2 : hex(c2);
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
