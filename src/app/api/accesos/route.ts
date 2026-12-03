import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function extraerInfoCliente(req: NextRequest) {
  const xff = req.headers.get("x-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const cfIp = req.headers.get("cf-connecting-ip");

  let ip =
    (xff ? xff.split(",")[0].trim() : "") ||
    (cfIp ? cfIp.trim() : "") ||
    (realIp ? realIp.trim() : "") ||
    "127.0.0.1";

  if (ip === "::1") ip = "127.0.0.1";
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);

  const rawCity = req.headers.get("x-vercel-ip-city") || "";
  const rawCountry = req.headers.get("x-vercel-ip-country") || "";
  let ciudad = "";
  try {
    ciudad = rawCity ? decodeURIComponent(rawCity) : "";
  } catch {
    ciudad = rawCity;
  }
  const pais = rawCountry || "";

  const ua = req.headers.get("user-agent") || "";
  let dispositivo = "PC";
  if (/iPhone/i.test(ua)) dispositivo = "iPhone";
  else if (/iPad/i.test(ua)) dispositivo = "iPad";
  else if (/Android/i.test(ua)) dispositivo = /Mobile/i.test(ua) ? "Celular Android" : "Tablet Android";
  else if (/Windows/i.test(ua)) dispositivo = "PC Windows";
  else if (/Macintosh|Mac OS/i.test(ua)) dispositivo = "Mac";
  else if (/Linux/i.test(ua)) dispositivo = "PC Linux";

  let navegador = "Navegador";
  if (/Edg\//i.test(ua)) navegador = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) navegador = "Opera";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) navegador = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) navegador = "Safari";
  else if (/Firefox\//i.test(ua)) navegador = "Firefox";

  return { ip, ciudad, pais, dispositivo, navegador };
}

function esErrorTablaInexistente(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

// ─── GET: Listar todos los dispositivos conocidos e historial reciente ────────
export async function GET(req: NextRequest) {
  try {
    const infoActual = extraerInfoCliente(req);

    const [resDisp, resHist] = await Promise.all([
      supabase
        .from("dispositivos_conocidos")
        .select("*")
        .order("ultima_visita", { ascending: false })
        .limit(100),
      supabase
        .from("historial_accesos")
        .select("*")
        .order("fecha", { ascending: false })
        .limit(60),
    ]);

    if (esErrorTablaInexistente(resDisp.error) || esErrorTablaInexistente(resHist.error)) {
      return NextResponse.json({
        tablasPendientes: true,
        infoActual,
        dispositivos: [],
        historial: [],
      });
    }

    if (resDisp.error) throw resDisp.error;
    if (resHist.error) throw resHist.error;

    const dispositivos = resDisp.data || [];
    const historial = resHist.data || [];

    // Detectar qué IPs están siendo compartidas por 2+ dispositivos (mismo Wi-Fi)
    const conteoIps: Record<string, number> = {};
    for (const d of dispositivos) {
      if (d.ultima_ip) {
        conteoIps[d.ultima_ip] = (conteoIps[d.ultima_ip] || 0) + 1;
      }
    }

    const dispositivosEnriquecidos = dispositivos.map((d) => ({
      ...d,
      ip_compartida: Boolean(d.ultima_ip && (conteoIps[d.ultima_ip] || 0) > 1),
    }));

    return NextResponse.json(
      {
        tablasPendientes: false,
        infoActual,
        dispositivos: dispositivosEnriquecidos,
        historial,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("Error GET /api/accesos:", error);
    return NextResponse.json(
      { error: error.message || "Error consultando accesos" },
      { status: 500 }
    );
  }
}

// ─── POST: Identificar visitante (Dispositivo + IP) y registrar ingreso ───────
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const deviceId = String(body.deviceId || "").trim().slice(0, 80);
    const ruta = String(body.ruta || "/").trim().slice(0, 120);
    const registrarVisita = body.registrarVisita !== false;

    const { ip, ciudad, pais, dispositivo, navegador } = extraerInfoCliente(req);

    if (!deviceId) {
      return NextResponse.json({ error: "deviceId requerido" }, { status: 400 });
    }

    // 1. Buscar este dispositivo exacto
    const { data: existente, error: errExist } = await supabase
      .from("dispositivos_conocidos")
      .select("*")
      .eq("device_id", deviceId)
      .maybeSingle();

    if (esErrorTablaInexistente(errExist)) {
      return NextResponse.json({
        tablasPendientes: true,
        reconocido: false,
        nombre: null,
        saludoPersonalizado: null,
        reconocidoPor: null,
        ip,
        ciudad,
        pais,
        dispositivo,
        navegador,
      });
    }
    if (errExist) throw errExist;

    let nombreReconocido: string | null = existente?.nombre || null;
    let saludoPersonalizado: string | null = existente?.saludo_personalizado || null;
    let reconocidoPor: "dispositivo" | "ip" | null = nombreReconocido ? "dispositivo" : null;

    // 2. Si este equipo aún no tiene nombre propio, verificar si existe una regla de IP exclusiva
    // (así NUNCA confunde a dos personas que comparten el mismo Wi-Fi)
    if (!nombreReconocido && ip && ip !== "127.0.0.1") {
      const { data: mismosIp } = await supabase
        .from("dispositivos_conocidos")
        .select("nombre, saludo_personalizado, ip_exclusiva")
        .eq("ultima_ip", ip)
        .eq("ip_exclusiva", true)
        .not("nombre", "is", null);

      if (mismosIp && mismosIp.length > 0) {
        const nombresUnicos = Array.from(
          new Set(mismosIp.map((x) => String(x.nombre || "").trim()).filter(Boolean))
        );
        if (nombresUnicos.length === 1) {
          nombreReconocido = nombresUnicos[0];
          saludoPersonalizado = mismosIp[0].saludo_personalizado || null;
          reconocidoPor = "ip";
        }
      }
    }

    const ahoraIso = new Date().toISOString();

    if (registrarVisita) {
      // Actualizar o crear el registro de este dispositivo
      if (existente) {
        const prevVisitas = Number(existente.total_visitas) || 0;
        const ultimaMs = Date.parse(existente.ultima_visita || "") || 0;
        const incrementar = Date.now() - ultimaMs > 2 * 60 * 1000; // evitar duplicar al recargar rápido

        await supabase
          .from("dispositivos_conocidos")
          .update({
            ultima_ip: ip,
            dispositivo,
            navegador,
            ciudad: ciudad || existente.ciudad || null,
            pais: pais || existente.pais || null,
            ultima_ruta: ruta,
            ultima_visita: ahoraIso,
            total_visitas: incrementar ? prevVisitas + 1 : prevVisitas,
          })
          .eq("device_id", deviceId);

        if (incrementar) {
          await supabase.from("historial_accesos").insert({
            device_id: deviceId,
            nombre: nombreReconocido,
            ip,
            dispositivo,
            navegador,
            ciudad: ciudad || null,
            pais: pais || null,
            ruta,
            fecha: ahoraIso,
          });
        }
      } else {
        await supabase.from("dispositivos_conocidos").insert({
          device_id: deviceId,
          nombre: null,
          saludo_personalizado: null,
          ip_exclusiva: false,
          ultima_ip: ip,
          dispositivo,
          navegador,
          ciudad: ciudad || null,
          pais: pais || null,
          ultima_ruta: ruta,
          total_visitas: 1,
          primera_visita: ahoraIso,
          ultima_visita: ahoraIso,
        });

        await supabase.from("historial_accesos").insert({
          device_id: deviceId,
          nombre: nombreReconocido,
          ip,
          dispositivo,
          navegador,
          ciudad: ciudad || null,
          pais: pais || null,
          ruta,
          fecha: ahoraIso,
        });
      }
    }

    return NextResponse.json({
      tablasPendientes: false,
      reconocido: Boolean(nombreReconocido),
      nombre: nombreReconocido,
      saludoPersonalizado,
      reconocidoPor,
      ip,
      ciudad,
      pais,
      dispositivo,
      navegador,
    });
  } catch (error: any) {
    console.error("Error POST /api/accesos:", error);
    return NextResponse.json(
      { error: error.message || "Error registrando acceso" },
      { status: 500 }
    );
  }
}

// ─── PATCH: Asignar / editar nombre, saludo personalizado e IP exclusiva ──────
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const deviceId = String(body.deviceId || "").trim();
    const nombre = body.nombre !== undefined ? String(body.nombre || "").trim() || null : undefined;
    const saludoPersonalizado =
      body.saludoPersonalizado !== undefined
        ? String(body.saludoPersonalizado || "").trim() || null
        : undefined;
    const ipExclusiva =
      body.ipExclusiva !== undefined ? Boolean(body.ipExclusiva) : undefined;

    if (!deviceId) {
      return NextResponse.json({ error: "deviceId es obligatorio" }, { status: 400 });
    }

    const updateFields: Record<string, any> = {};
    if (nombre !== undefined) updateFields.nombre = nombre;
    if (saludoPersonalizado !== undefined) updateFields.saludo_personalizado = saludoPersonalizado;
    if (ipExclusiva !== undefined) updateFields.ip_exclusiva = ipExclusiva;

    const { data, error } = await supabase
      .from("dispositivos_conocidos")
      .update(updateFields)
      .eq("device_id", deviceId)
      .select()
      .single();

    if (error) throw error;

    // Actualizar también el nombre en el historial de ese dispositivo para que la bitácora quede clara
    if (nombre !== undefined) {
      await supabase
        .from("historial_accesos")
        .update({ nombre })
        .eq("device_id", deviceId);
    }

    return NextResponse.json({ success: true, dispositivo: data });
  } catch (error: any) {
    console.error("Error PATCH /api/accesos:", error);
    return NextResponse.json(
      { error: error.message || "Error actualizando dispositivo" },
      { status: 500 }
    );
  }
}

// ─── DELETE: Eliminar un dispositivo de la lista ──────────────────────────────
export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const deviceId = (searchParams.get("deviceId") || "").trim();
    if (!deviceId) {
      return NextResponse.json({ error: "deviceId es obligatorio" }, { status: 400 });
    }

    const { error } = await supabase
      .from("dispositivos_conocidos")
      .delete()
      .eq("device_id", deviceId);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("Error DELETE /api/accesos:", error);
    return NextResponse.json(
      { error: error.message || "Error eliminando dispositivo" },
      { status: 500 }
    );
  }
}
