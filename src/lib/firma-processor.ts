export interface AjustesProcesadoFirma {
  quitarFondo: boolean;
  blancoYNegro: boolean;
  autoTrim: boolean;
  umbralFondo: number;      // 110..248 (default 215)
  nitidez: number;          // 0..100 (default 65)
  intensidadTinta: number;  // 0..100 (default 60; >72 engrosa trazo suavemente)
}

export const AJUSTES_FIRMA_PRO_DEFAULT: AjustesProcesadoFirma = {
  quitarFondo: true,
  blancoYNegro: true,
  autoTrim: true,
  umbralFondo: 215,
  nitidez: 65,
  intensidadTinta: 62,
};

function estimarFondoLocal(lumComp: Uint8Array, w: number, h: number): Uint8Array {
  const scale = Math.max(8, Math.round(Math.max(w, h) / 48));
  const sw = Math.max(2, Math.ceil(w / scale));
  const sh = Math.max(2, Math.ceil(h / scale));

  const small = new Uint8Array(sw * sh);
  for (let sy = 0; sy < sh; sy++) {
    const y0 = sy * scale;
    const y1 = Math.min(h, y0 + scale);
    for (let sx = 0; sx < sw; sx++) {
      const x0 = sx * scale;
      const x1 = Math.min(w, x0 + scale);
      let maxVal = 0;
      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * w;
        for (let x = x0; x < x1; x += 2) {
          const v = lumComp[rowOff + x];
          if (v > maxVal) maxVal = v;
        }
      }
      small[sy * sw + sx] = maxVal;
    }
  }

  let cur = small;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let mx = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = Math.min(sh - 1, Math.max(0, y + dy));
          for (let dx = -1; dx <= 1; dx++) {
            const nx = Math.min(sw - 1, Math.max(0, x + dx));
            const v = cur[ny * sw + nx];
            if (v > mx) mx = v;
          }
        }
        next[y * sw + x] = mx;
      }
    }
    cur = next;
  }

  const smooth = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let sum = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= sh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= sw) continue;
          sum += cur[ny * sw + nx];
          cnt++;
        }
      }
      smooth[y * sw + x] = Math.round(sum / cnt);
    }
  }

  const bg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = (y / Math.max(1, h - 1)) * (sh - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const fx = (x / Math.max(1, w - 1)) * (sw - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;

      const v00 = smooth[y0 * sw + x0];
      const v10 = smooth[y0 * sw + x1];
      const v01 = smooth[y1 * sw + x0];
      const v11 = smooth[y1 * sw + x1];

      const top = v00 + (v10 - v00) * tx;
      const bot = v01 + (v11 - v01) * tx;
      bg[rowOff + x] = Math.round(top + (bot - top) * ty);
    }
  }

  return bg;
}

/**
 * Procesa píxeles RGBA puros (funciona tanto en Node.js con sharp como en navegador Canvas):
 * - Elimina sombras/fondo de papel mediante normalización adaptativa local
 * - Aplica enfoque Unsharp Mask 3x3
 * - Convierte a tinta negra pura o conserva tinta original sin fondo
 * - Refuerza/engrosa trazos suaves y recorta bordes transparentes automáticamente
 */
export function procesarFirmaRgba(
  src: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  ajustes: AjustesProcesadoFirma
): { data: Uint8Array; width: number; height: number } {
  const totalPx = w * h;
  const rArr = new Uint8Array(totalPx);
  const gArr = new Uint8Array(totalPx);
  const bArr = new Uint8Array(totalPx);
  const aOrig = new Uint8Array(totalPx);
  const lumArr = new Uint8Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    const off = i * 4;
    const a = src[off + 3];
    aOrig[i] = a;
    const af = a / 255;
    const r = Math.round(src[off] * af + 255 * (1 - af));
    const g = Math.round(src[off + 1] * af + 255 * (1 - af));
    const b = Math.round(src[off + 2] * af + 255 * (1 - af));
    rArr[i] = r;
    gArr[i] = g;
    bArr[i] = b;
    lumArr[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  // Nitidez (Unsharp Mask 3x3)
  let lumWork = lumArr;
  if (ajustes.nitidez > 0) {
    const amount = (ajustes.nitidez / 100) * 1.65;
    const sharpLum = new Uint8Array(totalPx);
    for (let y = 0; y < h; y++) {
      const yUp = Math.max(0, y - 1) * w;
      const yMid = y * w;
      const yDn = Math.min(h - 1, y + 1) * w;
      for (let x = 0; x < w; x++) {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(w - 1, x + 1);
        const center = lumArr[yMid + x];
        const avgNeighbors =
          (lumArr[yUp + xL] +
            lumArr[yUp + x] +
            lumArr[yUp + xR] +
            lumArr[yMid + xL] +
            lumArr[yMid + xR] +
            lumArr[yDn + xL] +
            lumArr[yDn + x] +
            lumArr[yDn + xR]) /
          8;
        const val = center + amount * (center - avgNeighbors);
        sharpLum[yMid + x] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
    lumWork = sharpLum;
  }

  const normalizar = ajustes.quitarFondo || ajustes.blancoYNegro;
  const bgMap = normalizar ? estimarFondoLocal(lumWork, w, h) : null;

  const umbral = Math.min(248, Math.max(110, ajustes.umbralFondo));
  const rangoSuave = 36;
  const lowCut = Math.max(15, umbral - rangoSuave);
  const gamma = 1 + (Math.min(100, Math.max(0, ajustes.intensidadTinta)) / 100) * 1.45;

  const out = new Uint8Array(totalPx * 4);
  const inkAlpha = new Uint8Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    const off = i * 4;
    const origA = aOrig[i];

    if (origA < 15) {
      out[off] = 0;
      out[off + 1] = 0;
      out[off + 2] = 0;
      out[off + 3] = 0;
      inkAlpha[i] = 0;
      continue;
    }

    const rawLum = lumWork[i];
    const normLum = bgMap
      ? Math.min(255, (rawLum / Math.max(65, bgMap[i])) * 255)
      : rawLum;

    if (!ajustes.quitarFondo && !ajustes.blancoYNegro) {
      const delta = ajustes.nitidez > 0 ? lumWork[i] - lumArr[i] : 0;
      out[off] = Math.min(255, Math.max(0, rArr[i] + delta));
      out[off + 1] = Math.min(255, Math.max(0, gArr[i] + delta));
      out[off + 2] = Math.min(255, Math.max(0, bArr[i] + delta));
      out[off + 3] = origA;
      inkAlpha[i] = origA;
      continue;
    }

    let ink = 0;
    if (normLum >= umbral) {
      ink = 0;
    } else if (normLum <= lowCut) {
      ink = 1;
    } else {
      const t = (umbral - normLum) / Math.max(1, umbral - lowCut);
      ink = Math.min(1, Math.pow(t, 1 / gamma));
    }

    const alphaFinal = Math.round(ink * origA);
    inkAlpha[i] = alphaFinal;

    if (ajustes.quitarFondo) {
      if (alphaFinal < 8) {
        out[off] = 0;
        out[off + 1] = 0;
        out[off + 2] = 0;
        out[off + 3] = 0;
      } else if (ajustes.blancoYNegro) {
        out[off] = 10;
        out[off + 1] = 10;
        out[off + 2] = 15;
        out[off + 3] = alphaFinal;
      } else {
        const factor = Math.max(0.55, 1 - (ajustes.intensidadTinta / 100) * 0.35);
        out[off] = Math.round(rArr[i] * factor);
        out[off + 1] = Math.round(gArr[i] * factor);
        out[off + 2] = Math.round(bArr[i] * factor);
        out[off + 3] = alphaFinal;
      }
    } else {
      const inv = Math.round(255 * (1 - alphaFinal / 255));
      out[off] = inv;
      out[off + 1] = inv;
      out[off + 2] = inv;
      out[off + 3] = 255;
    }
  }

  // Engrosar trazo suavemente si intensidadTinta > 72
  if (ajustes.intensidadTinta > 72 && (ajustes.quitarFondo || ajustes.blancoYNegro)) {
    const boost = ((ajustes.intensidadTinta - 72) / 28) * 0.72;
    const dilated = new Uint8Array(inkAlpha);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const maxN = Math.max(
          inkAlpha[idx - 1],
          inkAlpha[idx + 1],
          inkAlpha[idx - w],
          inkAlpha[idx + w]
        );
        if (maxN > inkAlpha[idx]) {
          dilated[idx] = Math.min(255, Math.round(inkAlpha[idx] + (maxN - inkAlpha[idx]) * boost));
        }
      }
    }

    for (let i = 0; i < totalPx; i++) {
      const off = i * 4;
      const a = dilated[i];
      if (ajustes.quitarFondo) {
        if (a >= 10 && out[off + 3] < a) {
          if (ajustes.blancoYNegro) {
            out[off] = 10;
            out[off + 1] = 10;
            out[off + 2] = 15;
          }
          out[off + 3] = a;
        }
      } else {
        const inv = Math.round(255 * (1 - a / 255));
        if (inv < out[off]) {
          out[off] = inv;
          out[off + 1] = inv;
          out[off + 2] = inv;
        }
      }
    }
  }

  // Auto-recorte de bordes transparentes/blancos
  if (ajustes.autoTrim && (ajustes.quitarFondo || ajustes.blancoYNegro)) {
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const off = (row + x) * 4;
        const tieneTinta = ajustes.quitarFondo
          ? out[off + 3] > 20
          : out[off] < 235 || out[off + 1] < 235 || out[off + 2] < 235;
        if (tieneTinta) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX > minX && maxY > minY) {
      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;
      const pad = Math.max(12, Math.round(Math.max(cropW, cropH) * 0.04));
      const tw = cropW + pad * 2;
      const th = cropH + pad * 2;
      const trimmed = new Uint8Array(tw * th * 4);

      if (!ajustes.quitarFondo) {
        for (let p = 0; p < trimmed.length; p += 4) {
          trimmed[p] = 255;
          trimmed[p + 1] = 255;
          trimmed[p + 2] = 255;
          trimmed[p + 3] = 255;
        }
      }

      for (let y = 0; y < cropH; y++) {
        const srcStart = ((minY + y) * w + minX) * 4;
        const dstStart = ((pad + y) * tw + pad) * 4;
        trimmed.set(out.subarray(srcStart, srcStart + cropW * 4), dstStart);
      }

      return { data: trimmed, width: tw, height: th };
    }
  }

  return { data: out, width: w, height: h };
}
