import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

export const dynamic = "force-dynamic";

function normalizar(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function destruirPublicId(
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

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error Cloudinary (${res.status}): ${errText}`);
  }
  return await res.json();
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const nombre = (searchParams.get("nombre") || "").trim();
    const publicIdParam = (searchParams.get("publicId") || "").trim();

    if (!nombre && !publicIdParam) {
      return NextResponse.json(
        { error: "El nombre o publicId es obligatorio" },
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

    // 1. Si viene el publicId exacto, destruirlo directamente
    const idsAEliminar = new Set<string>();
    if (publicIdParam && publicIdParam.startsWith("firmas/")) {
      idsAEliminar.add(publicIdParam);
    }

    // 2. Buscar también cualquier copia coincidente por nombre normalizado en las 3 carpetas
    // para que nunca queden duplicados viejos con distinto casing/espacios
    if (nombre) {
      const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
      const objetivoNorm = normalizar(nombre);
      const resList = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/resources/image?type=upload&prefix=firmas&max_results=500`,
        { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" }
      );
      if (resList.ok) {
        const listData = await resList.json();
        for (const r of listData.resources || []) {
          const tail = r.display_name || String(r.public_id).split("/").pop() || "";
          if (normalizar(tail) === objetivoNorm) {
            idsAEliminar.add(r.public_id);
          }
        }
      }
      if (idsAEliminar.size === 0) {
        idsAEliminar.add(`firmas/trabajadors/${nombre.replace(/\s+/g, "_")}`);
      }
    }

    const resultados: { publicId: string; result: string }[] = [];
    for (const pid of idsAEliminar) {
      const data = await destruirPublicId(cloudName, apiKey, apiSecret, pid);
      resultados.push({ publicId: pid, result: data.result });
    }

    return NextResponse.json({
      success: true,
      eliminados: resultados,
    });
  } catch (error: any) {
    console.error("Error en borrar-firma:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
