// Prozedurale Mondoberflächen (equirektangulär, nahtlos über 3D-Noise)
function hash(x, y, z, s) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 17.31) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash(xi + i, yi + j, zi + k, s);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), xf), L(c(0, 1, 0), c(1, 1, 0), xf), yf),
    L(L(c(0, 0, 1), c(1, 0, 1), xf), L(c(0, 1, 1), c(1, 1, 1), xf), yf), zf);
}
function fbm(x, y, z, s, oct = 5) {
  let f = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { f += a * vnoise(x, y, z, s + i); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; }
  return f;
}
function rnd(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

export function moonTexture(m, THREE) {
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const r = rnd(m.seed * 7919 + 13);
  const craters = [];
  const nC = m.miranda ? 26 : 70;
  for (let i = 0; i < nC; i++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    craters.push({ x: q * Math.cos(th), y: u, z: q * Math.sin(th), s: 0.03 + Math.pow(r(), 3) * 0.22, dep: 0.5 + r() * 0.5 });
  }
  const coronae = m.miranda ? [[0.8, 0.1, 0.59], [-0.5, -0.6, 0.62], [-0.3, 0.7, -0.64]].map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; }) : [];
  for (let py = 0; py < H; py++) {
    const lat = (0.5 - (py + 0.5) / H) * Math.PI;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let px = 0; px < W; px++) {
      const lon = ((px + 0.5) / W) * Math.PI * 2 - Math.PI;
      const x = cl * Math.cos(lon), y = sl, z = cl * Math.sin(lon);
      let v = 0.5 + (fbm(x * 2.5, y * 2.5, z * 2.5, m.seed) - 0.5) * 0.9;
      v += (fbm(x * 14, y * 14, z * 14, m.seed + 9) - 0.5) * 0.35;
      for (const k of craters) {
        const d = Math.acos(Math.min(1, x * k.x + y * k.y + z * k.z)) / k.s;
        if (d < 1.4) {
          if (d < 1) v -= 0.22 * k.dep * (1 - d * d);
          v += 0.2 * k.dep * Math.exp(-(((d - 1) / 0.13) ** 2));
        }
      }
      for (const [cx, cy, cz] of coronae) {
        const d = Math.acos(Math.min(1, x * cx + y * cy + z * cz));
        if (d < 0.75) {
          const fall = Math.min(1, (0.75 - d) / 0.25);
          v += 0.07 * Math.sin(d * 48 + fbm(x * 5, y * 5, z * 5, 3) * 14 + fbm(x * 17, y * 17, z * 17, 5) * 5) * fall;
          v -= 0.08 * fall;
        }
      }
      if (m.miranda) {
        // Steilwand: helle, scharfe Kante
        const e = Math.abs(x * 0.2 + y * 0.9 - z * 0.38 - 0.15);
        if (e < 0.03 && x > -0.2) v += 0.35 * (1 - e / 0.03);
      }
      v = Math.max(0, Math.min(1.2, v));
      const i = (py * W + px) * 4;
      img.data[i] = Math.min(255, v * m.tint[0] * 255);
      img.data[i + 1] = Math.min(255, v * m.tint[1] * 255);
      img.data[i + 2] = Math.min(255, v * m.tint[2] * 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
