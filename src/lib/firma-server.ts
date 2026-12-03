import crypto from "crypto";
import sharp from "sharp";
import {
  procesarFirmaRgba,
  AJUSTES_FIRMA_PRO_DEFAULT,
  type AjustesProcesadoFirma,
} from "@/lib/firma-processor";

export interface ResultadoMejoraFirma {
  nombre: string;
  publicId: string;
  urlAnterior: string;
  urlNueva: string;
  width: number;
  height: number;
  ajustesAplicados: AjustesProcesadoFirma;
}

/**
 * Descarga una firma existente desde Cloudinary, la mejora con sharp + procesarFirmaRgba
 * (quitar fondo adaptativo, blanco y negro tinta pura, nitidez, grosor y auto-recorte)
 * y sobrescribe el archivo real en Cloudinary con overwrite=true e invalidate=true.
 */
export async function mejorarFirmaEnCloudinary(params: {
  nombre: string;
  publicId: string;
  urlActual: string;
  ajustes?: Partial<AjustesProcesadoFirma>;
}): Promise<ResultadoMejoraFirma> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME_FIRMAS || "ddbti1112";
  const apiKey = process.env.CLOUDINARY_API_KEY_FIRMAS || "763334958941215";
  const apiSecret = process.env.CLOUDINARY_API_SECRET_FIRMAS || "2umW5FqDTV-P2knCxn4pOKWT790";

  const ajustes: AjustesProcesadoFirma = {
    ...AJUSTES_FIRMA_PRO_DEFAULT,
    ...(params.ajustes || {}),
  };

  // 1. Descargar la imagen actual
  const cleanUrl = params.urlActual.split("?")[0];
  const imgRes = await fetch(cleanUrl, { cache: "no-store" });
  if (!imgRes.ok) {
    throw new Error(`No se pudo descargar la firma actual (HTTP ${imgRes.status})`);
  }
  const inputBuffer = Buffer.from(await imgRes.arrayBuffer());

  // 2. Decodificar con sharp a RGBA (máx 1200px para máxima nitidez + rapidez)
  const meta = await sharp(inputBuffer).metadata();
  let pipeline = sharp(inputBuffer).rotate(); // Respeta orientación EXIF
  if ((meta.width && meta.width > 1200) || (meta.height && meta.height > 1200)) {
    pipeline = pipeline.resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true });
  }
  const { data: rawRgba, info } = await pipeline
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // 3. Aplicar limpieza profesional (quitar fondo, B/N, nitidez, grosor, auto-trim)
  const procesada = procesarFirmaRgba(rawRgba, info.width, info.height, ajustes);

  // 4. Codificar a PNG transparente nítido
  const pngBuffer = await sharp(Buffer.from(procesada.data), {
    raw: {
      width: procesada.width,
      height: procesada.height,
      channels: 4,
    },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();

  // 5. Determinar carpeta y public_id exactos para sobrescribir sin duplicar
  let folder = "firmas/trabajadors";
  let publicIdBase = params.nombre.trim().replace(/\s+/g, "_");
  if (params.publicId && params.publicId.includes("/")) {
    const idx = params.publicId.lastIndexOf("/");
    folder = params.publicId.slice(0, idx);
    publicIdBase = params.publicId.slice(idx + 1);
  }

  const timestamp = Math.round(Date.now() / 1000);
  const strToSign = `folder=${folder}&invalidate=true&overwrite=true&public_id=${publicIdBase}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(strToSign).digest("hex");

  const uploadData = new FormData();
  uploadData.append("file", new Blob([new Uint8Array(pngBuffer)], { type: "image/png" }), `${publicIdBase}.png`);
  uploadData.append("api_key", apiKey);
  uploadData.append("timestamp", String(timestamp));
  uploadData.append("signature", signature);
  uploadData.append("folder", folder);
  uploadData.append("public_id", publicIdBase);
  uploadData.append("overwrite", "true");
  uploadData.append("invalidate", "true");

  const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: uploadData,
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Error guardando la firma mejorada en Cloudinary: ${errText}`);
  }

  const uploadJson = await uploadRes.json();
  const urlNueva = `${uploadJson.secure_url}?v=${timestamp}`;

  return {
    nombre: params.nombre,
    publicId: uploadJson.public_id || `${folder}/${publicIdBase}`,
    urlAnterior: params.urlActual,
    urlNueva,
    width: procesada.width,
    height: procesada.height,
    ajustesAplicados: ajustes,
  };
}
