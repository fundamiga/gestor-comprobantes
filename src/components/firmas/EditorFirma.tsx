"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import ReactCrop, { type Crop, type PixelCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { motion } from "framer-motion";
import {
  Crop as CropIcon,
  Sparkles,
  RotateCw,
  Check,
  X,
  Sliders,
  Contrast,
  Eraser,
  Maximize,
  Eye,
  ArrowLeft,
  ArrowRight,
  Wand2,
} from "lucide-react";

interface EditorFirmaProps {
  imageSrc: string;
  fileName: string;
  onCancel: () => void;
  onComplete: (file: File, previewDataUrl: string) => void;
}

interface AjustesFirma {
  quitarFondo: boolean;
  blancoYNegro: boolean;
  autoTrim: boolean;
  umbralFondo: number;      // 110..248 (más alto quita más grises claros)
  nitidez: number;          // 0..100
  intensidadTinta: number;  // 0..100 (>70 engrosa trazo suavemente)
}

const PRESET_TINTA_PRO: AjustesFirma = {
  quitarFondo: true,
  blancoYNegro: true,
  autoTrim: true,
  umbralFondo: 215,
  nitidez: 65,
  intensidadTinta: 58,
};

const PRESET_COLOR_SIN_FONDO: AjustesFirma = {
  quitarFondo: true,
  blancoYNegro: false,
  autoTrim: true,
  umbralFondo: 215,
  nitidez: 55,
  intensidadTinta: 45,
};

const PRESET_ORIGINAL: AjustesFirma = {
  quitarFondo: false,
  blancoYNegro: false,
  autoTrim: false,
  umbralFondo: 210,
  nitidez: 0,
  intensidadTinta: 0,
};

/**
 * Estima el brillo local del papel (eliminando sombras desparejas de fotos de celular)
 * mediante downsampling + dilatación morfológica (máximo local) + upsampling bilineal.
 */
function estimarFondoLocal(
  lumComp: Uint8Array,
  w: number,
  h: number
): Uint8Array {
  const scale = Math.max(8, Math.round(Math.max(w, h) / 48));
  const sw = Math.max(2, Math.ceil(w / scale));
  const sh = Math.max(2, Math.ceil(h / scale));

  // 1. Máximo por bloque (ignora trazos oscuros de tinta y captura el brillo del papel)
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

  // 2. Dos pasadas de dilatación 3x3 sobre la grilla reducida para cubrir trazos gruesos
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

  // 3. Suavizado promedio 3x3 sobre el mapa de papel para transiciones sin bloques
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

  // 4. Interpolación bilineal al tamaño original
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
 * Procesa el canvas recortado aplicando nitidez (unsharp mask 3x3),
 * normalización adaptativa de papel, eliminación de fondo con anti-aliasing suave,
 * conversión a blanco y negro (tinta negra pura), intensidad/grosor y auto-recorte de bordes.
 */
function procesarFirmaCanvas(
  sourceCanvas: HTMLCanvasElement,
  ajustes: AjustesFirma
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext("2d");
  if (!srcCtx) return sourceCanvas;

  const srcImg = srcCtx.getImageData(0, 0, w, h);
  const src = srcImg.data;
  const totalPx = w * h;

  // Paso 1: Componer sobre blanco para calcular luminancia y preservar transparencia previa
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

  // Paso 2: Nitidez (Unsharp Mask / Convolución 3x3) sobre luminancia y canales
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

  // Paso 3: Normalización adaptativa de iluminación del papel (cuando quitamos fondo o B/N)
  const normalizar = ajustes.quitarFondo || ajustes.blancoYNegro;
  const bgMap = normalizar ? estimarFondoLocal(lumWork, w, h) : null;

  // Rampa suave alrededor del umbral para bordes limpios sin dientes de sierra
  const umbral = ajustes.umbralFondo;
  const rangoSuave = 36;
  const lowCut = Math.max(15, umbral - rangoSuave);
  // Factor gamma para oscurecer/reforzar trazos claros de lapicero
  const gamma = 1 + (ajustes.intensidadTinta / 100) * 1.45;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d")!;
  const outImg = outCtx.createImageData(w, h);
  const out = outImg.data;

  // Guardamos opacidad de tinta (0..255) para posible dilatación suave de grosor
  const inkAlpha = new Uint8Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    const off = i * 4;
    const origA = aOrig[i];

    // Preservar píxeles que ya eran transparentes en la imagen fuente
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

    // Sin filtros (modo Original)
    if (!ajustes.quitarFondo && !ajustes.blancoYNegro) {
      if (ajustes.nitidez > 0) {
        const delta = lumWork[i] - lumArr[i];
        out[off] = Math.min(255, Math.max(0, rArr[i] + delta));
        out[off + 1] = Math.min(255, Math.max(0, gArr[i] + delta));
        out[off + 2] = Math.min(255, Math.max(0, bArr[i] + delta));
      } else {
        out[off] = rArr[i];
        out[off + 1] = gArr[i];
        out[off + 2] = bArr[i];
      }
      out[off + 3] = origA;
      inkAlpha[i] = origA;
      continue;
    }

    // Calcular intensidad de tinta (0 = papel puro, 1 = tinta sólida)
    let ink = 0;
    if (normLum >= umbral) {
      ink = 0;
    } else if (normLum <= lowCut) {
      ink = 1;
    } else {
      const t = (umbral - normLum) / Math.max(1, umbral - lowCut);
      ink = Math.min(1, Math.pow(t, 1 / gamma));
    }

    // Combinar con la opacidad original (para PNGs con bordes suaves)
    const alphaFinal = Math.round(ink * origA);
    inkAlpha[i] = alphaFinal;

    if (ajustes.quitarFondo) {
      if (alphaFinal < 8) {
        out[off] = 0;
        out[off + 1] = 0;
        out[off + 2] = 0;
        out[off + 3] = 0;
      } else if (ajustes.blancoYNegro) {
        // Tinta negra pura con transparencia suave en bordes
        out[off] = 10;
        out[off + 1] = 10;
        out[off + 2] = 15;
        out[off + 3] = alphaFinal;
      } else {
        // Conservar color real del bolígrafo (azul/negro) ligeramente enriquecido
        const factor = Math.max(0.55, 1 - (ajustes.intensidadTinta / 100) * 0.35);
        out[off] = Math.round(rArr[i] * factor);
        out[off + 1] = Math.round(gArr[i] * factor);
        out[off + 2] = Math.round(bArr[i] * factor);
        out[off + 3] = alphaFinal;
      }
    } else {
      // Blanco y negro sobre fondo blanco puro (sin transparencia)
      const inv = Math.round(255 * (1 - alphaFinal / 255));
      out[off] = inv;
      out[off + 1] = inv;
      out[off + 2] = inv;
      out[off + 3] = 255;
    }
  }

  // Paso 4: Engrosamiento sutil de trazo si intensidadTinta > 72 (muy útil para lapiceros finos)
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

  outCtx.putImageData(outImg, 0, 0);

  // Paso 5: Auto-recorte inteligente de bordes vacíos (con margen limpio)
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
      const pad = Math.max(12, Math.round(Math.max(maxX - minX, maxY - minY) * 0.04));
      const tw = maxX - minX + 1 + pad * 2;
      const th = maxY - minY + 1 + pad * 2;
      const trimmed = document.createElement("canvas");
      trimmed.width = tw;
      trimmed.height = th;
      const tCtx = trimmed.getContext("2d")!;
      if (!ajustes.quitarFondo) {
        tCtx.fillStyle = "#ffffff";
        tCtx.fillRect(0, 0, tw, th);
      }
      tCtx.drawImage(
        outCanvas,
        minX,
        minY,
        maxX - minX + 1,
        maxY - minY + 1,
        pad,
        pad,
        maxX - minX + 1,
        maxY - minY + 1
      );
      return trimmed;
    }
  }

  return outCanvas;
}

export function EditorFirma({
  imageSrc,
  fileName,
  onCancel,
  onComplete,
}: EditorFirmaProps) {
  const [paso, setPaso] = useState<"recorte" | "mejora">("recorte");
  const [srcActual, setSrcActual] = useState<string>(imageSrc);
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [ajustes, setAjustes] = useState<AjustesFirma>(PRESET_TINTA_PRO);
  const [vistaPapel, setVistaPapel] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [dimsFinales, setDimsFinales] = useState<{ w: number; h: number } | null>(null);
  const [procesando, setProcesando] = useState(false);

  const imgRef = useRef<HTMLImageElement>(null);
  const croppedBaseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setSrcActual(imageSrc);
    setCrop(undefined);
    setCompletedCrop(undefined);
    setPaso("recorte");
  }, [imageSrc]);

  // Rotar la imagen fuente 90° en sentido horario
  const handleRotar90 = () => {
    const img = imgRef.current;
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalHeight;
    canvas.height = img.naturalWidth;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    setSrcActual(canvas.toDataURL("image/png"));
    setCrop(undefined);
    setCompletedCrop(undefined);
  };

  // Extraer el canvas recortado en alta resolución nativa (máx 1200px de lado)
  const construirCanvasRecorte = (): HTMLCanvasElement | null => {
    const img = imgRef.current;
    if (!img) return null;

    const scaleX = img.naturalWidth / img.width;
    const scaleY = img.naturalHeight / img.height;

    const hayRecorte =
      completedCrop && completedCrop.width > 10 && completedCrop.height > 10;

    const sx = hayRecorte ? completedCrop.x * scaleX : 0;
    const sy = hayRecorte ? completedCrop.y * scaleY : 0;
    const sw = hayRecorte ? completedCrop.width * scaleX : img.naturalWidth;
    const sh = hayRecorte ? completedCrop.height * scaleY : img.naturalHeight;

    // Escalar de forma segura si es gigantesca (ej. foto 4000px de celular) para máxima nitidez + rapidez
    const MAX_DIM = 1200;
    const ratio = Math.min(1, MAX_DIM / Math.max(sw, sh));
    const dw = Math.max(1, Math.round(sw * ratio));
    const dh = Math.max(1, Math.round(sh * ratio));

    const canvas = document.createElement("canvas");
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    return canvas;
  };

  // Reprocesar vista previa cada vez que cambian los ajustes en Paso 2
  const actualizarPreview = useCallback((cfg: AjustesFirma) => {
    const base = croppedBaseCanvasRef.current;
    if (!base) return;
    const result = procesarFirmaCanvas(base, cfg);
    processedCanvasRef.current = result;
    setDimsFinales({ w: result.width, h: result.height });
    setPreviewUrl(result.toDataURL("image/png"));
  }, []);

  useEffect(() => {
    if (paso === "mejora") {
      const id = requestAnimationFrame(() => actualizarPreview(ajustes));
      return () => cancelAnimationFrame(id);
    }
  }, [paso, ajustes, actualizarPreview]);

  const handleIrAMejora = () => {
    const base = construirCanvasRecorte();
    if (!base) return;
    croppedBaseCanvasRef.current = base;
    setPaso("mejora");
  };

  const handleConfirmarFinal = async () => {
    const canvasFinal = processedCanvasRef.current || croppedBaseCanvasRef.current;
    if (!canvasFinal) return;
    setProcesando(true);
    try {
      const dataUrl = canvasFinal.toDataURL("image/png");
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasFinal.toBlob((b) => resolve(b), "image/png")
      );
      if (!blob) throw new Error("No se pudo generar el PNG de la firma");
      const cleanName = fileName.replace(/\.[a-zA-Z0-9]+$/, "") + ".png";
      const file = new File([blob], cleanName, { type: "image/png" });
      onComplete(file, dataUrl);
    } finally {
      setProcesando(false);
    }
  };

  return (
    <motion.div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 130,
        padding: 16,
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        style={{
          background: "#fff",
          borderRadius: 24,
          padding: 24,
          width: "100%",
          maxWidth: paso === "mejora" ? 720 : 620,
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 28px 80px rgba(0,0,0,0.28)",
          overflow: "hidden",
        }}
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 40,
                height: 40,
                background: paso === "recorte" ? "#fef9c3" : "#ecfdf5",
                borderRadius: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {paso === "recorte" ? (
                <CropIcon size={20} style={{ color: "#ca8a04" }} />
              ) : (
                <Wand2 size={20} style={{ color: "#059669" }} />
              )}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: "#0f172a" }}>
                {paso === "recorte"
                  ? "Paso 1 de 2 · Recortar Firma"
                  : "Paso 2 de 2 · Limpieza, Nitidez y Fondo"}
              </h2>
              <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
                {paso === "recorte"
                  ? "Arrastra para enmarcar la firma (o sigue directo para usar la imagen completa)"
                  : "Quita el fondo del papel, pásala a negro nítido y ajústala en vivo"}
              </p>
            </div>
          </div>

          <button
            onClick={onCancel}
            style={{
              background: "#f1f5f9",
              border: "none",
              borderRadius: "50%",
              width: 32,
              height: 32,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              color: "#475569",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Contenido dinámico por paso */}
        {paso === "recorte" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, flex: 1, minHeight: 0 }}>
            <div
              style={{
                background: "repeating-conic-gradient(#e2e8f0 0% 25%, #f8fafc 0% 50%) 0 0 / 16px 16px",
                borderRadius: 14,
                border: "1.5px solid #e2e8f0",
                overflow: "auto",
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                maxHeight: 380,
                padding: 12,
              }}
            >
              <ReactCrop
                crop={crop}
                onChange={(_, percentCrop) => setCrop(percentCrop)}
                onComplete={(c) => setCompletedCrop(c)}
              >
                <img
                  ref={imgRef}
                  src={srcActual}
                  alt="Recortar firma"
                  style={{ maxHeight: 340, maxWidth: "100%", objectFit: "contain", display: "block" }}
                />
              </ReactCrop>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={handleRotar90}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "9px 14px",
                  background: "#f8fafc",
                  border: "1.5px solid #e2e8f0",
                  borderRadius: 11,
                  color: "#334155",
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <RotateCw size={14} /> Rotar 90°
              </button>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  onClick={onCancel}
                  style={{
                    padding: "10px 16px",
                    background: "#f8fafc",
                    border: "1.5px solid #e2e8f0",
                    borderRadius: 12,
                    color: "#475569",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleIrAMejora}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "10px 18px",
                    background: "linear-gradient(135deg, #059669, #10b981)",
                    border: "none",
                    borderRadius: 12,
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: "pointer",
                    fontFamily: "inherit",
                    boxShadow: "0 4px 14px rgba(16,185,129,0.3)",
                  }}
                >
                  Siguiente: Mejorar y Quitar Fondo <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", flex: 1 }}>
            {/* Presets rápidos 1-clic */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setAjustes(PRESET_TINTA_PRO)}
                style={{
                  flex: 1,
                  minWidth: 160,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "9px 12px",
                  borderRadius: 11,
                  border:
                    ajustes.quitarFondo && ajustes.blancoYNegro
                      ? "2px solid #059669"
                      : "1.5px solid #e2e8f0",
                  background:
                    ajustes.quitarFondo && ajustes.blancoYNegro ? "#ecfdf5" : "#fff",
                  color: "#065f46",
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <Sparkles size={14} /> Tinta Negra Limpia
              </button>

              <button
                type="button"
                onClick={() => setAjustes(PRESET_COLOR_SIN_FONDO)}
                style={{
                  flex: 1,
                  minWidth: 160,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "9px 12px",
                  borderRadius: 11,
                  border:
                    ajustes.quitarFondo && !ajustes.blancoYNegro
                      ? "2px solid #2563eb"
                      : "1.5px solid #e2e8f0",
                  background:
                    ajustes.quitarFondo && !ajustes.blancoYNegro ? "#eff6ff" : "#fff",
                  color: "#1e40af",
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <Eraser size={14} /> Color Original Sin Fondo
              </button>

              <button
                type="button"
                onClick={() => setAjustes(PRESET_ORIGINAL)}
                style={{
                  flex: 1,
                  minWidth: 130,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "9px 12px",
                  borderRadius: 11,
                  border:
                    !ajustes.quitarFondo && !ajustes.blancoYNegro
                      ? "2px solid #475569"
                      : "1.5px solid #e2e8f0",
                  background:
                    !ajustes.quitarFondo && !ajustes.blancoYNegro ? "#f1f5f9" : "#fff",
                  color: "#334155",
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                Original Recortada
              </button>
            </div>

            {/* Vista Previa en Vivo */}
            <div style={{ position: "relative" }}>
              <div
                style={{
                  width: "100%",
                  minHeight: 190,
                  maxHeight: 240,
                  borderRadius: 16,
                  border: "1.5px solid #cbd5e1",
                  background: vistaPapel
                    ? "#ffffff"
                    : "repeating-conic-gradient(#e2e8f0 0% 25%, #f8fafc 0% 50%) 0 0 / 16px 16px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 18,
                  overflow: "hidden",
                }}
              >
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Vista previa de firma procesada"
                    style={{
                      maxWidth: "100%",
                      maxHeight: 200,
                      objectFit: "contain",
                    }}
                  />
                )}
              </div>

              {/* Barra flotante de vista previa (Ajedrez vs Papel Blanco) */}
              <div
                style={{
                  position: "absolute",
                  top: 8,
                  right: 8,
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                }}
              >
                {dimsFinales && (
                  <span
                    style={{
                      background: "rgba(15,23,42,0.72)",
                      color: "#fff",
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: "3px 8px",
                      borderRadius: 99,
                    }}
                  >
                    {dimsFinales.w}×{dimsFinales.h} px
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setVistaPapel(!vistaPapel)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    background: "rgba(255,255,255,0.92)",
                    border: "1px solid #cbd5e1",
                    borderRadius: 99,
                    padding: "3px 10px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#0f172a",
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  <Eye size={12} /> {vistaPapel ? "Ver transparencia" : "Simular en hoja PDF"}
                </button>
              </div>
            </div>

            {/* Toggles principales */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "9px 11px",
                  borderRadius: 11,
                  background: ajustes.quitarFondo ? "#ecfdf5" : "#f8fafc",
                  border: ajustes.quitarFondo ? "1.5px solid #a7f3d0" : "1px solid #e2e8f0",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                <input
                  type="checkbox"
                  checked={ajustes.quitarFondo}
                  onChange={(e) => setAjustes({ ...ajustes, quitarFondo: e.target.checked })}
                />
                <Eraser size={14} color="#059669" /> Quitar fondo
              </label>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "9px 11px",
                  borderRadius: 11,
                  background: ajustes.blancoYNegro ? "#f1f5f9" : "#f8fafc",
                  border: ajustes.blancoYNegro ? "1.5px solid #94a3b8" : "1px solid #e2e8f0",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                <input
                  type="checkbox"
                  checked={ajustes.blancoYNegro}
                  onChange={(e) => setAjustes({ ...ajustes, blancoYNegro: e.target.checked })}
                />
                <Contrast size={14} color="#0f172a" /> Blanco y Negro
              </label>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "9px 11px",
                  borderRadius: 11,
                  background: ajustes.autoTrim ? "#eff6ff" : "#f8fafc",
                  border: ajustes.autoTrim ? "1.5px solid #bfdbfe" : "1px solid #e2e8f0",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                <input
                  type="checkbox"
                  checked={ajustes.autoTrim}
                  onChange={(e) => setAjustes({ ...ajustes, autoTrim: e.target.checked })}
                />
                <Maximize size={14} color="#2563eb" /> Auto-márgenes
              </label>
            </div>

            {/* Sliders de precisión */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                gap: 12,
                padding: "12px 14px",
                background: "#f8fafc",
                borderRadius: 14,
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, fontWeight: 700, color: "#334155" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Sliders size={12} /> Limpieza de fondo
                  </span>
                  <span style={{ color: "#059669" }}>{ajustes.umbralFondo}</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={248}
                  value={ajustes.umbralFondo}
                  disabled={!ajustes.quitarFondo && !ajustes.blancoYNegro}
                  onChange={(e) => setAjustes({ ...ajustes, umbralFondo: Number(e.target.value) })}
                  style={{ accentColor: "#059669", cursor: "pointer" }}
                />
                <span style={{ fontSize: 10, color: "#64748b" }}>
                  Sube para borrar sombras/papel gris; baja si el trazo es muy suave
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, fontWeight: 700, color: "#334155" }}>
                  <span>Nitidez / Enfoque</span>
                  <span style={{ color: "#2563eb" }}>{ajustes.nitidez}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={ajustes.nitidez}
                  onChange={(e) => setAjustes({ ...ajustes, nitidez: Number(e.target.value) })}
                  style={{ accentColor: "#2563eb", cursor: "pointer" }}
                />
                <span style={{ fontSize: 10, color: "#64748b" }}>
                  Define bordes borrosos de fotos tomadas con celular
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, fontWeight: 700, color: "#334155" }}>
                  <span>Intensidad / Grosor tinta</span>
                  <span style={{ color: "#7c3aed" }}>{ajustes.intensidadTinta}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={ajustes.intensidadTinta}
                  disabled={!ajustes.quitarFondo && !ajustes.blancoYNegro}
                  onChange={(e) => setAjustes({ ...ajustes, intensidadTinta: Number(e.target.value) })}
                  style={{ accentColor: "#7c3aed", cursor: "pointer" }}
                />
                <span style={{ fontSize: 10, color: "#64748b" }}>
                  Refuerza trazos claros (arriba de 72% engrosa suavemente)
                </span>
              </div>
            </div>

            {/* Footer acciones */}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, paddingTop: 4 }}>
              <button
                type="button"
                onClick={() => setPaso("recorte")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "10px 14px",
                  background: "#f8fafc",
                  border: "1.5px solid #e2e8f0",
                  borderRadius: 12,
                  color: "#475569",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <ArrowLeft size={14} /> Volver a Recortar
              </button>

              <button
                type="button"
                disabled={procesando}
                onClick={handleConfirmarFinal}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "11px 22px",
                  background: procesando ? "#93c5fd" : "linear-gradient(135deg, #059669, #10b981)",
                  border: "none",
                  borderRadius: 12,
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 13.5,
                  cursor: procesando ? "not-allowed" : "pointer",
                  fontFamily: "inherit",
                  boxShadow: "0 4px 14px rgba(16,185,129,0.32)",
                }}
              >
                <Check size={16} /> {procesando ? "Aplicando..." : "Aplicar Firma Lista"}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
