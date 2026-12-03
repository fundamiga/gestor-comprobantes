import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export interface FirmaCloudItem {
  nombre: string;
  url: string;
  publicId: string;
  folder: string;
  createdAt: string;
}

// Caché corto en memoria para reducir llamadas a Cloudinary.
// Siempre se puede saltar pasando ?refresh=true.
let cachedFirmas: FirmaCloudItem[] = [];
let lastFetch = 0;
const CACHE_TTL_MS = 30 * 1000;

interface CloudinaryResource {
  public_id: string;
  display_name?: string;
  secure_url: string;
  format: string;
  created_at?: string;
}

function normalizarClave(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchAllFromFolder(
  cloudName: string,
  auth: string,
  folder: string
): Promise<FirmaCloudItem[]> {
  const results: FirmaCloudItem[] = [];
  let nextCursor: string | undefined = undefined;

  do {
    const params = new URLSearchParams({
      type: "upload",
      prefix: folder,
      max_results: "500",
    });
    if (nextCursor) params.set("next_cursor", nextCursor);

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/resources/image?${params.toString()}`,
      {
        headers: { Authorization: `Basic ${auth}` },
        cache: "no-store",
      }
    );

    if (!res.ok) {
      console.error(`Error fetching ${folder}: ${res.status} ${res.statusText}`);
      break;
    }

    const data = await res.json();

    for (const resource of (data.resources ?? []) as CloudinaryResource[]) {
      const rawTail = resource.display_name || resource.public_id.split("/").pop() || "";
      const displayName = rawTail
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase());

      results.push({
        nombre: displayName,
        url: resource.secure_url,
        publicId: resource.public_id,
        folder,
        createdAt: resource.created_at || "",
      });
    }

    nextCursor = data.next_cursor;
  } while (nextCursor);

  return results;
}

export async function GET(req: NextRequest) {
  try {
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME_FIRMAS;
    const apiKey = process.env.CLOUDINARY_API_KEY_FIRMAS;
    const apiSecret = process.env.CLOUDINARY_API_SECRET_FIRMAS;

    if (!cloudName || !apiKey || !apiSecret) {
      return NextResponse.json(
        { error: "Credenciales de Cloudinary no configuradas" },
        { status: 500 }
      );
    }

    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get("refresh") === "true";

    const now = Date.now();
    if (!forceRefresh && cachedFirmas.length > 0 && now - lastFetch < CACHE_TTL_MS) {
      return NextResponse.json({ firmas: cachedFirmas });
    }

    const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");

    const subCarpetas = [
      "firmas/responsable_conteos",
      "firmas/supervisors",
      "firmas/trabajadors",
    ];

    const listas = await Promise.all(
      subCarpetas.map((carpeta) => fetchAllFromFolder(cloudName, auth, carpeta))
    );

    // Deduplicar por nombre normalizado eligiendo SIEMPRE la versión más reciente (created_at)
    const porNombre = new Map<string, FirmaCloudItem>();
    for (const item of listas.flat()) {
      const clave = normalizarClave(item.nombre);
      const existente = porNombre.get(clave);
      if (!existente) {
        porNombre.set(clave, item);
      } else {
        const tsNew = Date.parse(item.createdAt || "") || 0;
        const tsOld = Date.parse(existente.createdAt || "") || 0;
        if (tsNew >= tsOld) {
          porNombre.set(clave, item);
        }
      }
    }

    const allFirmas = Array.from(porNombre.values()).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es")
    );

    cachedFirmas = allFirmas;
    lastFetch = now;

    return NextResponse.json(
      { firmas: allFirmas },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("Error listando firmas de Cloudinary:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
