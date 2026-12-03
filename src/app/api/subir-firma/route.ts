import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

export const dynamic = "force-dynamic";

async function destruirAsset(
  cloudName: string,
  apiKey: string,
  apiSecret: string,
  publicId: string
) {
  const timestamp = Math.round(Date.now() / 1000);
  const strToSign = `invalidate=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(strToSign).digest("hex");

  const formData = new URLSearchParams();
  formData.append("public_id", publicId);
  formData.append("invalidate", "true");
  formData.append("api_key", apiKey);
  formData.append("timestamp", String(timestamp));
  formData.append("signature", signature);

  await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formData.toString(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const nombre = (formData.get("nombre") as string) || "";
    const archivo = formData.get("firma") as File | null;
    const publicIdOriginal = ((formData.get("publicIdOriginal") as string) || "").trim();

    if (!nombre.trim() || !archivo) {
      return NextResponse.json(
        { error: "Nombre y archivo de firma son obligatorios" },
        { status: 400 }
      );
    }

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME_FIRMAS;
    const apiKey = process.env.CLOUDINARY_API_KEY_FIRMAS;
    const apiSecret = process.env.CLOUDINARY_API_SECRET_FIRMAS;

    if (!cloudName || !apiKey || !apiSecret) {
      return NextResponse.json(
        { error: "Credenciales de Cloudinary no configuradas" },
        { status: 500 }
      );
    }

    // Determinar carpeta y public_id destino:
    // Si estamos reemplazando una firma existente, conservamos su carpeta original
    // y eliminamos el publicId anterior si difiere en mayúsculas/espacios para no dejar duplicados.
    let folder = "firmas/trabajadors";
    if (publicIdOriginal && publicIdOriginal.includes("/")) {
      const idx = publicIdOriginal.lastIndexOf("/");
      const carpetaOrig = publicIdOriginal.slice(0, idx);
      if (carpetaOrig.startsWith("firmas")) {
        folder = carpetaOrig;
      }
    }

    const publicIdBase = nombre.trim().replace(/\s+/g, "_");
    const targetFullPublicId = `${folder}/${publicIdBase}`;

    // Si existía un asset previo con otro casing/espacio (ej. "kensy franco" vs "Kensy_Franco"),
    // lo destruimos con invalidate=true para evitar duplicados fantasma.
    if (publicIdOriginal && publicIdOriginal !== targetFullPublicId) {
      try {
        await destruirAsset(cloudName, apiKey, apiSecret, publicIdOriginal);
      } catch (e) {
        console.warn("Aviso eliminando asset previo antes de reemplazar:", e);
      }
    }

    const timestamp = Math.round(Date.now() / 1000);

    // Parámetros ordenados alfabéticamente para la firma de Cloudinary
    const strToSign = `folder=${folder}&invalidate=true&overwrite=true&public_id=${publicIdBase}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash("sha1").update(strToSign).digest("hex");

    const uploadData = new FormData();
    uploadData.append("file", archivo);
    uploadData.append("api_key", apiKey);
    uploadData.append("timestamp", String(timestamp));
    uploadData.append("signature", signature);
    uploadData.append("folder", folder);
    uploadData.append("public_id", publicIdBase);
    uploadData.append("overwrite", "true");
    uploadData.append("invalidate", "true");

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      { method: "POST", body: uploadData }
    );

    if (!res.ok) {
      const errorText = await res.text();
      console.error("Error subiendo a Cloudinary:", errorText);
      return NextResponse.json(
        { error: "Error subiendo la firma a Cloudinary" },
        { status: 500 }
      );
    }

    const data = await res.json();
    const urlConCache = `${data.secure_url}?v=${timestamp}`;

    return NextResponse.json({
      success: true,
      nombre: nombre.trim(),
      publicId: data.public_id || targetFullPublicId,
      url: urlConCache,
    });
  } catch (error: any) {
    console.error("Error en subir-firma:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
