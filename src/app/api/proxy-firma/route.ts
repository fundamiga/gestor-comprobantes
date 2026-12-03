import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Proxy seguro de solo lectura para cargar firmas existentes de Cloudinary en el Editor Canvas
 * evitando errores de CORS / tainted canvas en cualquier navegador.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const urlStr = (searchParams.get("url") || "").trim();

    if (!urlStr) {
      return NextResponse.json({ error: "URL requerida" }, { status: 400 });
    }

    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      return NextResponse.json({ error: "URL inválida" }, { status: 400 });
    }

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME_FIRMAS || "ddbti1112";
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com" ||
      !parsed.pathname.startsWith(`/${cloudName}/`)
    ) {
      return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
    }

    const res = await fetch(urlStr, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { error: `No se pudo obtener la firma (${res.status})` },
        { status: 502 }
      );
    }

    const contentType = res.headers.get("content-type") || "image/png";
    const buffer = await res.arrayBuffer();

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Error cargando firma" },
      { status: 500 }
    );
  }
}
