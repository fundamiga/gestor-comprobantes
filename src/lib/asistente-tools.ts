import { extraerTextoPdf } from "@/lib/pdf-reader";
import { mejorarFirmaEnCloudinary } from "@/lib/firma-server";
import { MESES, TIPOS_DOCUMENTO } from "@/lib/constantes";
import {
  analizarConsecutivos,
  analizarContinuidadIntermensual,
  agruparEnRangos,
  calcularEstadoLote,
  extraerNumeroConsecutivo,
  numeroALetras,
} from "@/lib/utils";
import {
  obtenerTodasLasCedulas,
  buscarCedulaPorNombre,
  agregarPersonaBD,
  normalizarTexto,
} from "@/lib/cedulas-db";
import { supabaseLegal } from "@/lib/supabase-legal";
import type { ArchivoSubido, Periodo } from "@/types";
import type {
  AccionesRecolectadas,
  CuentaCobroAccion,
  ContratoAccion,
  NavegacionAccion,
  DocumentoEncontradoAccion,
  TrabajadorEncontradoAccion,
  FirmaMejoradaAccion,
  InformeAuditoriaPayload,
} from "@/types/asistente";

export type {
  AccionesRecolectadas,
  CuentaCobroAccion,
  ContratoAccion,
  NavegacionAccion,
  DocumentoEncontradoAccion,
  TrabajadorEncontradoAccion,
  FirmaMejoradaAccion,
  InformeAuditoriaPayload,
};

// ─── Caché y búsqueda de firmas en Cloudinary ─────────────────────────────────

interface FirmaCacheEntry {
  nombre: string;
  nombreOriginal: string;
  url: string;
  publicId: string;
  carpeta: string;
  createdAt: string;
}

let cachedFirmas: FirmaCacheEntry[] = [];
let lastFetchFirmas = 0;
const CACHE_TTL_FIRMAS_MS = 3 * 60 * 1000;

export async function obtenerTodasLasFirmas(forzar = false): Promise<FirmaCacheEntry[]> {
  const now = Date.now();
  if (!forzar && cachedFirmas.length > 0 && now - lastFetchFirmas < CACHE_TTL_FIRMAS_MS) {
    return cachedFirmas;
  }

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME_FIRMAS || "ddbti1112";
  const apiKey = process.env.CLOUDINARY_API_KEY_FIRMAS || "763334958941215";
  const apiSecret = process.env.CLOUDINARY_API_SECRET_FIRMAS || "2umW5FqDTV-P2knCxn4pOKWT790";

  const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
  const subCarpetas = [
    "firmas/responsable_conteos",
    "firmas/supervisors",
    "firmas/trabajadors",
  ];

  const porNombre = new Map<string, FirmaCacheEntry>();

  await Promise.all(
    subCarpetas.map(async (carpeta) => {
      try {
        let nextCursor: string | undefined = undefined;
        do {
          const params = new URLSearchParams({
            type: "upload",
            prefix: carpeta,
            max_results: "500",
          });
          if (nextCursor) params.set("next_cursor", nextCursor);

          const res = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/resources/image?${params.toString()}`,
            { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" }
          );
          if (!res.ok) break;
          const data = await res.json();
          for (const r of data.resources || []) {
            const rawName = (r.display_name || r.public_id.split("/").pop() || "").replace(/_/g, " ").trim();
            const normName = normalizarTexto(rawName);
            const item: FirmaCacheEntry = {
              nombre: normName,
              nombreOriginal: rawName.replace(/\b\w/g, (c: string) => c.toUpperCase()),
              url: r.secure_url,
              publicId: r.public_id,
              carpeta,
              createdAt: r.created_at || "",
            };
            const prev = porNombre.get(normName);
            if (!prev || (Date.parse(item.createdAt) || 0) >= (Date.parse(prev.createdAt) || 0)) {
              porNombre.set(normName, item);
            }
          }
          nextCursor = data.next_cursor;
        } while (nextCursor);
      } catch (_) {}
    })
  );

  const todas = Array.from(porNombre.values());
  if (todas.length > 0) {
    cachedFirmas = todas;
    lastFetchFirmas = now;
  }
  return cachedFirmas;
}

export function buscarObjetoFirmaEnLista<T extends { nombre: string; url: string }>(
  nombres: string[],
  listaFirmas: T[]
): T | null {
  for (const nombre of nombres) {
    if (!nombre) continue;
    const norm = normalizarTexto(nombre);
    if (!norm) continue;
    const palabras = norm.split(/\s+/).filter((p) => p.length >= 2);

    // 1. Exacta
    const ex = listaFirmas.find((f) => f.nombre === norm);
    if (ex) return ex;

    // 2. Todas las palabras presentes en el nombre de firma
    if (palabras.length >= 2) {
      const ct = listaFirmas.find((f) => palabras.every((p) => f.nombre.includes(p)));
      if (ct) return ct;

      // 2b. Inverso: todas las palabras de la firma presentes en el nombre buscado
      const inv = listaFirmas.find((f) => {
        const fw = f.nombre.split(/\s+/).filter((w) => w.length >= 2);
        return fw.length >= 2 && fw.every((w) => norm.includes(w));
      });
      if (inv) return inv;

      // 3. Al menos 2 palabras clave (>3 chars)
      const best = listaFirmas.find((f) => {
        let matches = 0;
        for (const p of palabras) {
          if (p.length > 3 && f.nombre.includes(p)) matches++;
        }
        return matches >= 2;
      });
      if (best) return best;
    } else if (palabras.length === 1 && palabras[0].length >= 4) {
      const single = listaFirmas.find((f) => f.nombre.includes(palabras[0]));
      if (single) return single;
    }
  }
  return null;
}

export function buscarFirmaEnLista(
  nombres: string[],
  listaFirmas: { nombre: string; url: string }[]
): string | null {
  return buscarObjetoFirmaEnLista(nombres, listaFirmas)?.url ?? null;
}

// ─── Helpers de fechas, períodos y extracción PDF ─────────────────────────────

function resolverPeriodo(periodos: Periodo[], query?: string | null, periodoActivoId?: string | null): Periodo | null {
  if (!periodos || periodos.length === 0) return null;

  if (!query || !query.trim()) {
    return (
      periodos.find((p) => p.id === periodoActivoId) ||
      [...periodos].sort((a, b) => b.anio - a.anio || b.mes - a.mes)[0] ||
      null
    );
  }

  const q = normalizarTexto(query);

  // Match exacto por ID
  const byId = periodos.find((p) => p.id === query.trim());
  if (byId) return byId;

  // Match por nombre de mes + año opcional
  const anioMatch = q.match(/\b(20\d{2})\b/);
  const anio = anioMatch ? parseInt(anioMatch[1], 10) : null;

  for (let i = 0; i < MESES.length; i++) {
    const mesNorm = normalizarTexto(MESES[i]);
    if (q.includes(mesNorm) || q.includes(mesNorm.slice(0, 4))) {
      const match = periodos.find((p) => p.mes === i && (anio ? p.anio === anio : true));
      if (match) return match;
    }
  }

  return null;
}

function nombrePeriodo(p: Periodo): string {
  return `${MESES[p.mes] ?? `Mes ${p.mes + 1}`} ${p.anio}`;
}

function fechaAFormatoLegal(fechaIso: string): string {
  if (!fechaIso) return "";
  const parts = fechaIso.split("-");
  if (parts.length !== 3) return fechaIso;
  const diaNum = parseInt(parts[2], 10);
  const mesNum = parseInt(parts[1], 10) - 1;
  const anio = parts[0];

  const diasTexto: Record<number, string> = {
    1: "primero (01)", 2: "dos (02)", 3: "tres (03)", 4: "cuatro (04)", 5: "cinco (05)",
    6: "seis (06)", 7: "siete (07)", 8: "ocho (08)", 9: "nueve (09)", 10: "diez (10)",
    11: "once (11)", 12: "doce (12)", 13: "trece (13)", 14: "catorce (14)", 15: "quince (15)",
    16: "dieciséis (16)", 17: "diecisiete (17)", 18: "dieciocho (18)", 19: "diecinueve (19)",
    20: "veinte (20)", 21: "veintiuno (21)", 22: "veintidós (22)", 23: "veintitrés (23)",
    24: "veinticuatro (24)", 25: "veinticinco (25)", 26: "veintiséis (26)", 27: "veintisiete (27)",
    28: "veintiocho (28)", 29: "veintinueve (29)", 30: "treinta (30)", 31: "treinta y uno (31)",
  };
  const mesesTexto = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];
  return `${diasTexto[diaNum] || diaNum} de ${mesesTexto[mesNum] || ""} de ${anio}`;
}

function calcularDuracionMeses(fInicioIso: string, fFinIso: string): string {
  if (!fInicioIso || !fFinIso) return "tres (3) meses";
  const d1 = new Date(`${fInicioIso}T12:00:00`);
  const d2 = new Date(`${fFinIso}T12:00:00`);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return "tres (3) meses";

  let meses = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
  if (d2.getDate() >= d1.getDate() - 2) meses = Math.max(1, meses);
  if (meses <= 0) meses = 1;

  const mapa: Record<number, string> = {
    1: "un (1) mes", 2: "dos (2) meses", 3: "tres (3) meses", 4: "cuatro (4) meses",
    5: "cinco (5) meses", 6: "seis (6) meses", 7: "siete (7) meses", 8: "ocho (8) meses",
    9: "nueve (9) meses", 10: "diez (10) meses", 11: "once (11) meses", 12: "doce (12) meses",
  };
  return mapa[meses] || `${meses} meses`;
}

export function extraerCamposContablesDeTexto(text: string) {
  let proveedor = "";
  const mProv = text.match(/Proveedor\s*\n?\s*([^\n\r]+)/i);
  if (mProv) {
    proveedor = mProv[1].replace(/Nit[\s\S]*/i, "").trim();
  } else {
    const mYo = text.match(/Yo\s+([^\n\r]+)/i);
    if (mYo) proveedor = mYo[1].trim();
  }

  let nit = "";
  const mNit =
    text.match(/Nit\s*\n\s*([0-9.,-]+)/i) ||
    text.match(/Nit\s*([0-9.,-]+)\s*Tel/i) ||
    text.match(/Con\s*C\.?C\.?\s*([0-9.,-]+)/i);
  if (mNit) {
    const cand = mNit[1].trim();
    if (!cand.startsWith("901.369.891") && !cand.startsWith("901369891")) {
      nit = cand;
    }
  }

  let valor = 0;
  const mVal =
    text.match(/Total a Pagar[\s\S]*?([\d,]+(?:\.\d{2})?)/i) ||
    text.match(/ME DEBE LA SUMA DE:?\s*\$?\s*([\d.,]+)/i) ||
    text.match(/Total[\s\S]*?([\d,]+\.\d{2})/i);
  if (mVal) {
    const raw = mVal[1].trim();
    // Si tiene punto decimal de 2 dígitos (ej 645,000.00), quitar comas
    if (/\.\d{2}$/.test(raw)) {
      valor = parseFloat(raw.replace(/,/g, "")) || 0;
    } else {
      valor = parseFloat(raw.replace(/[.,]/g, "")) || 0;
    }
  }

  let fecha = "";
  const mFecha =
    text.match(/Fecha de compraFecha de Vencimiento\s*(\d{4}-\d{2}-\d{2})/i) ||
    text.match(/Fecha(?:\s+de\s+compra|\s+de\s+emisi[oó]n)?\s*:?\s*(\d{4}-\d{2}-\d{2})/i);
  if (mFecha) fecha = mFecha[1];

  let concepto = "";
  const mItem = text.match(/\n1\s*\n\s*([^\n\r]+)/);
  if (mItem) {
    concepto = mItem[1].trim();
  } else {
    const mConc = text.match(/POR CONCEPTO DE:?\s*([^\n\r]+)/i);
    if (mConc) concepto = mConc[1].trim();
  }

  let numeroDoc = "";
  const mNo = text.match(/No\.\s*([A-Z0-9-]+\s*\d+)/i);
  if (mNo) numeroDoc = mNo[1].trim();

  return { proveedor, nit, valor, fecha, concepto, numeroDoc };
}

function construirAuditoriaPeriodo(p: Periodo) {
  const alertasMap = analizarConsecutivos(p);
  const consecutivos = Object.entries(alertasMap).map(([tipoId, alerta]) => {
    const tipoDef = TIPOS_DOCUMENTO.find((t) => t.id === tipoId);
    const min = alerta.presentes.length ? Math.min(...alerta.presentes) : null;
    const max = alerta.presentes.length ? Math.max(...alerta.presentes) : null;
    return {
      tipoId,
      tipoLabel: tipoDef?.label || tipoId,
      rango: min !== null && max !== null ? `${min} al ${max}` : "Sin rango",
      totalPresentes: alerta.presentes.length,
      faltantesCount: alerta.faltantes.length,
      faltantesAgrupados: agruparEnRangos(alerta.faltantes),
      repetidos: alerta.repetidos,
    };
  });

  let totalArchivos = 0;
  let parejasIncompletasTotal = 0;
  const parejasIncompletas: {
    loteId: string;
    loteProveedor: string;
    tipoId: string;
    grupoId: string;
    pareja: string;
    consecutivo: number | null;
    archivoPresente: string;
    urlPresente: string;
  }[] = [];

  const conteoPorTipo: Record<string, number> = {};

  const lotesResumen = p.lotes.map((l) => {
    const estado = calcularEstadoLote(l);
    const requeridosFaltantes = TIPOS_DOCUMENTO.filter(
      (t) => t.requerido && (!l.documentos[t.id] || l.documentos[t.id].length === 0)
    ).map((t) => `${t.label} (${t.id})`);

    let archivosLote = 0;
    for (const [tipoId, archs] of Object.entries(l.documentos)) {
      if (!archs || archs.length === 0) continue;
      archivosLote += archs.length;
      totalArchivos += archs.length;
      conteoPorTipo[tipoId] = (conteoPorTipo[tipoId] || 0) + archs.length;

      const tipoDef = TIPOS_DOCUMENTO.find((t) => t.id === tipoId);
      const esParejas = typeof tipoDef?.minArchivos === "number" && tipoDef.minArchivos >= 2;
      if (esParejas) {
        const gruposMap: Record<string, ArchivoSubido[]> = {};
        for (const a of archs) {
          const gid = a.grupoId || "grupo_inicial";
          if (!gruposMap[gid]) gruposMap[gid] = [];
          gruposMap[gid].push(a);
        }
        for (const [gid, files] of Object.entries(gruposMap)) {
          if (files.length < 2) {
            parejasIncompletasTotal++;
            const nombrePareja = files[0]?.grupoNombre || files[0]?.nombre || "Pareja";
            const num =
              extraerNumeroConsecutivo(nombrePareja, tipoId) ||
              extraerNumeroConsecutivo(files[0]?.nombre || "", tipoId);
            parejasIncompletas.push({
              loteId: l.id,
              loteProveedor: l.proveedor,
              tipoId,
              grupoId: gid,
              pareja: nombrePareja,
              consecutivo: num,
              archivoPresente: files[0]?.nombre || "",
              urlPresente: files[0]?.url || "",
            });
          }
        }
      }
    }

    return {
      id: l.id,
      proveedor: l.proveedor,
      estado,
      totalArchivos: archivosLote,
      requeridosFaltantes,
    };
  });

  return {
    periodoId: p.id,
    periodoNombre: nombrePeriodo(p),
    totalLotes: p.lotes.length,
    lotesCompletos: lotesResumen.filter((l) => l.estado === "completo").length,
    lotesIncompletos: lotesResumen.filter((l) => l.estado !== "completo").length,
    totalArchivos,
    conteoPorTipo,
    consecutivos,
    parejasIncompletasTotal,
    parejasIncompletas,
    lotes: lotesResumen,
  };
}

// ─── Declaraciones de Herramientas para Gemini Function Calling ───────────────

export const GEMINI_TOOLS_DECLARATIONS = [
  {
    function_declarations: [
      {
        name: "buscar_documentos",
        description:
          "Busca archivos específicos (PDF, Excel, imágenes) en TODOS los períodos y lotes del Gestor por nombre de contratista/proveedor, número consecutivo (ej: '5670', 'CC9-1895', 'FV-202'), tipo de documento o mes. Devuelve ubicación exacta, estado de pareja y URL directa de Cloudinary.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: {
              type: "STRING",
              description: "Texto a buscar: nombre de persona/empresa, consecutivo o palabra clave (ej: 'Shirley', 'DS-5670', 'EMCALI', 'conciliacion').",
            },
            periodo: {
              type: "STRING",
              description: "Opcional. Nombre o ID del período a filtrar (ej: 'Octubre 2026', 'Septiembre'). Si se omite busca en todos los meses.",
            },
            tipoId: {
              type: "STRING",
              description: "Opcional. Filtrar por tipo de documento exacto: CC9, DS, CC6, CC10, CC11, CC1, FV, NC, TD, ING, SS, BANC_CONCIL, BANC_EXTRACT, CAJA_CONCIL.",
            },
            soloIncompletas: {
              type: "BOOLEAN",
              description: "Si es true, retorna solo documentos pertenecientes a parejas incompletas (1 de 2 archivos).",
            },
            limite: {
              type: "NUMBER",
              description: "Cantidad máxima de resultados a devolver (por defecto 20, máx 40).",
            },
          },
        },
      },
      {
        name: "auditar_periodo",
        description:
          "Realiza una auditoría contable profunda de un período mensual: consecutivos por cada tipo (rangos, saltos exactos, duplicados), lotes completos/incompletos, carpetas obligatorias faltantes y listado detallado de parejas incompletas.",
        parameters: {
          type: "OBJECT",
          properties: {
            periodo: {
              type: "STRING",
              description: "Nombre o ID del período a auditar (ej: 'Octubre 2026', 'Agosto'). Si se omite usa el período activo o más reciente.",
            },
          },
        },
      },
      {
        name: "auditar_continuidad_anual",
        description:
          "Audita TODOS los períodos cargados en orden cronológico y verifica la continuidad numérica INTERMENSUAL (detecta saltos entre el cierre de un mes y la apertura del mes siguiente en CC1, CC9, CC10, CC11, DS, FV, TD).",
        parameters: {
          type: "OBJECT",
          properties: {},
        },
      },
      {
        name: "leer_pdf_comprobante",
        description:
          "Descarga y lee el texto completo real de un archivo PDF almacenado en Cloudinary (ej: un Documento Soporte DS de Siigo, una factura, una causación CC9, un egreso CC10 o un acta legal) y extrae automáticamente proveedor, NIT/cédula, valor, fecha y concepto.",
        parameters: {
          type: "OBJECT",
          properties: {
            url: {
              type: "STRING",
              description: "URL exacta de Cloudinary del archivo PDF (obtenida mediante buscar_documentos, auditar_periodo o consultar_biblioteca_legal).",
            },
            nombreReferencia: {
              type: "STRING",
              description: "Nombre legible del archivo para mostrar al usuario.",
            },
          },
          required: ["url"],
        },
      },
      {
        name: "buscar_trabajador_y_firma",
        description:
          "Consulta en vivo la Base de Datos de Cédulas (trabajadores/contratistas) y las firmas digitales en Cloudinary. Úsalo para verificar cédulas, consultar si alguien tiene firma registrada o buscar personas.",
        parameters: {
          type: "OBJECT",
          properties: {
            busqueda: {
              type: "STRING",
              description: "Nombre parcial, apellido o número de cédula a buscar.",
            },
            listarResumen: {
              type: "BOOLEAN",
              description: "Si es true, devuelve estadísticas globales de cuántos trabajadores y firmas hay registrados.",
            },
          },
        },
      },
      {
        name: "verificar_firmas_faltantes",
        description:
          "Cruza los contratistas de parejas incompletas de DS en un período (o una lista de nombres específicos) contra las firmas digitales de Cloudinary y la BD de cédulas, indicando con precisión quién SÍ tiene firma lista y a quién le falta firma o cédula.",
        parameters: {
          type: "OBJECT",
          properties: {
            periodo: {
              type: "STRING",
              description: "Opcional. Mes/año cuyas parejas incompletas de DS se deben cruzar contra firmas (ej: 'Octubre 2026').",
            },
            nombres: {
              type: "ARRAY",
              items: { type: "STRING" },
              description: "Opcional. Lista explícita de nombres de contratistas para verificar si tienen firma y cédula.",
            },
          },
        },
      },
      {
        name: "registrar_trabajador_cedula",
        description:
          "Registra un nuevo contratista/proveedor con su número de cédula directamente en la Base de Datos principal de Fundamiga.",
        parameters: {
          type: "OBJECT",
          properties: {
            nombre: { type: "STRING", description: "Nombre completo del contratista o proveedor." },
            cedula: { type: "STRING", description: "Número de cédula o NIT." },
          },
          required: ["nombre", "cedula"],
        },
      },
      {
        name: "consultar_biblioteca_legal",
        description:
          "Consulta en tiempo real la Biblioteca de Documentos Legales de Fundamiga (Actas de Consejo Directivo, Actas de Asamblea, Libro de Asociados, Estatutos) incluyendo fechas de vigencia y vencimientos.",
        parameters: {
          type: "OBJECT",
          properties: {
            busqueda: { type: "STRING", description: "Opcional. Palabra clave para filtrar documentos legales." },
            categoria: {
              type: "STRING",
              description: "Opcional. Categoría exacta: actas_consejo, actas_asamblea, libro_registro, estatutos.",
            },
          },
        },
      },
      {
        name: "generar_cuentas_cobro",
        description:
          "Genera una o múltiples Cuentas de Cobro oficiales de Fundamiga en PDF con autocompletado de cédula y firma digital de Cloudinary. Si corresponde a una pareja incompleta del gestor, incluye destinoPeriodoId/destinoLoteId/destinoTipoId/destinoGrupoId para permitir adjuntarla directo con 1 clic.",
        parameters: {
          type: "OBJECT",
          properties: {
            cuentas: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  nombre: { type: "STRING", description: "Nombre completo de la persona." },
                  valor: { type: "NUMBER", description: "Valor en pesos colombianos (número entero sin signos, ej: 645000)." },
                  concepto: { type: "STRING", description: "Concepto del cobro (por defecto: 'Honorarios y servicios')." },
                  fecha: { type: "STRING", description: "Fecha en formato YYYY-MM-DD (por defecto hoy)." },
                  cedula: { type: "STRING", description: "Opcional. Si se conoce la cédula (ej: extraída del DS PDF)." },
                  destinoPeriodoId: { type: "STRING", description: "Opcional. ID del período si se quiere adjuntar al Gestor." },
                  destinoLoteId: { type: "STRING", description: "Opcional. ID del lote destino." },
                  destinoTipoId: { type: "STRING", description: "Opcional. Tipo de doc destino (ej: 'DS')." },
                  destinoGrupoId: { type: "STRING", description: "Opcional. ID de la pareja incompleta a completar." },
                  destinoGrupoNombre: { type: "STRING", description: "Opcional. Nombre de la pareja." },
                },
                required: ["nombre", "valor"],
              },
            },
          },
          required: ["cuentas"],
        },
      },
      {
        name: "generar_contrato",
        description:
          "Genera un contrato oficial de prestación de servicios en formato Word (.docx) con membrete de Fundamiga (Auxiliar de Parqueadero o Supervisor), autocompletando la cédula desde la BD y calculando montos en letras y quincenales.",
        parameters: {
          type: "OBJECT",
          properties: {
            tipoContrato: {
              type: "STRING",
              enum: ["auxiliar", "supervisor"],
              description: "'auxiliar' (Auxiliar de Parqueadero) o 'supervisor' (Supervisor).",
            },
            nombreContratista: { type: "STRING", description: "Nombre completo del contratista." },
            cedulaContratista: { type: "STRING", description: "Opcional. Cédula del contratista (se busca en BD si se omite)." },
            expedidaEn: { type: "STRING", description: "Ciudad de expedición de la cédula (por defecto 'Yumbo')." },
            domicilioContratista: { type: "STRING", description: "Ciudad de domicilio (por defecto 'Yumbo')." },
            direccionContratista: { type: "STRING", description: "Dirección de residencia." },
            telefonoContratista: { type: "STRING", description: "Teléfono celular." },
            emailContratista: { type: "STRING", description: "Correo electrónico." },
            formaPago: { type: "STRING", description: "'QUINCENAL' o 'MENSUAL' (por defecto 'QUINCENAL')." },
            fechaInicio: { type: "STRING", description: "Fecha inicio YYYY-MM-DD." },
            fechaFin: { type: "STRING", description: "Fecha fin YYYY-MM-DD." },
            valorMensual: { type: "NUMBER", description: "Honorarios mensuales en COP (ej: 1300000)." },
          },
          required: ["tipoContrato", "nombreContratista", "fechaInicio", "fechaFin", "valorMensual"],
        },
      },
      {
        name: "navegar_y_resaltar",
        description:
          "Navega instantáneamente en la interfaz hacia una carpeta, lote, período, Biblioteca Legal o herramienta del sistema, y opcionalmente despliega la alerta visual lateral señalando un error/faltante.",
        parameters: {
          type: "OBJECT",
          properties: {
            destino: {
              type: "STRING",
              enum: ["carpeta", "inicio", "biblioteca_legal", "generar_cuenta_cobro", "crear_contrato"],
              description: "Destino principal de navegación.",
            },
            periodoId: { type: "STRING", description: "ID del período (para destino='carpeta')." },
            loteId: { type: "STRING", description: "ID del lote (opcional)." },
            tipoId: { type: "STRING", description: "ID del tipo de documento (ej: 'DS', 'CC9', 'CC10', 'CC11', 'FV')." },
            mensajeAlerta: { type: "STRING", description: "Opcional. Mensaje para mostrar en la alerta visual lateral al llegar." },
            tipoAlerta: {
              type: "STRING",
              enum: ["pareja_incompleta", "consecutivo", "tipo_faltante", "general"],
              description: "Tipo de alerta visual.",
            },
            grupoNombre: { type: "STRING", description: "Nombre del proveedor o pareja a resaltar." },
          },
          required: ["destino"],
        },
      },
      {
        name: "crear_registro_gestor",
        description:
          "Crea un nuevo período mensual (mes/año) o un nuevo lote de proveedor dentro de un período existente en el Gestor.",
        parameters: {
          type: "OBJECT",
          properties: {
            tipoRegistro: {
              type: "STRING",
              enum: ["periodo", "lote"],
              description: "'periodo' para crear un mes nuevo o 'lote' para crear una carpeta de proveedor.",
            },
            mes: { type: "NUMBER", description: "Mes 0-indexado (0=Enero ... 11=Diciembre) para tipoRegistro='periodo'." },
            anio: { type: "NUMBER", description: "Año (ej: 2026) para tipoRegistro='periodo'." },
            periodoId: { type: "STRING", description: "ID del período donde crear el lote (para tipoRegistro='lote')." },
            proveedor: { type: "STRING", description: "Nombre del lote o proveedor (para tipoRegistro='lote')." },
            referencia: { type: "STRING", description: "Referencia o nota opcional del lote." },
            tipoPago: {
              type: "STRING",
              enum: ["servicio", "nomina", "arriendo", "suministros", "otro"],
              description: "Categoría de pago del lote.",
            },
          },
          required: ["tipoRegistro"],
        },
      },
      {
        name: "generar_informe_auditoria_pdf",
        description:
          "Compila y entrega un Informe Ejecutivo de Auditoría Contable oficial de Fundamiga listo para descargar en PDF (de un mes específico o del año completo, con consecutivos, continuidad intermensual, parejas incompletas y firmas pendientes).",
        parameters: {
          type: "OBJECT",
          properties: {
            periodo: {
              type: "STRING",
              description: "Opcional. Mes específico a auditar (ej: 'Octubre 2026'). Si se omite o dice 'anual'/'todos', genera el informe consolidado de todos los meses cargados.",
            },
            incluirFirmasPendientes: {
              type: "BOOLEAN",
              description: "Si es true, cruza los DS incompletos contra las firmas de Cloudinary para incluir el listado en el PDF.",
            },
          },
        },
      },
      {
        name: "mejorar_firma_contratista",
        description:
          "Mejora automáticamente en la nube la firma digital ya guardada de un contratista cuando al usuario no le gustó cómo salió en una cuenta de cobro: quita el fondo gris/papel (PNG transparente), la convierte a blanco y negro (tinta negra nítida), aumenta la nitidez/grosor del trazo, recorta bordes vacíos y actualiza el archivo en Cloudinary para que la cuenta de cobro se regenere limpia de inmediato.",
        parameters: {
          type: "OBJECT",
          properties: {
            nombre: {
              type: "STRING",
              description: "Nombre del contratista cuya firma se va a mejorar (ej: 'Melissa Garzón', 'Kensy Franco').",
            },
            quitarFondo: {
              type: "BOOLEAN",
              description: "Si es true (recomendado por defecto), elimina el fondo del papel dejándola transparente.",
            },
            blancoYNegro: {
              type: "BOOLEAN",
              description: "Si es true (recomendado por defecto), convierte la tinta a negro puro nítido. Pon false solo si el usuario pide conservar el color azul/original.",
            },
            nitidez: {
              type: "NUMBER",
              description: "Nivel de nitidez/enfoque de 0 a 100 (por defecto 65; sube a 85 si pide más nítida).",
            },
            intensidadTinta: {
              type: "NUMBER",
              description: "Fuerza/grosor de la tinta de 0 a 100 (por defecto 62; sube a 82 si pide más oscura o más gruesa).",
            },
            umbralFondo: {
              type: "NUMBER",
              description: "Agresividad de limpieza de fondo de 120 a 248 (por defecto 215; sube a 230 si todavía quedan manchas grises o baja a 185 si el trazo es muy clarito).",
            },
          },
          required: ["nombre"],
        },
      },
    ],
  },
];

// ─── Ejecutor de Herramientas ─────────────────────────────────────────────────

export async function ejecutarHerramienta(
  name: string,
  args: Record<string, any>,
  ctx: {
    periodos: Periodo[];
    periodoActivoId: string | null;
    fechaHoyStr: string;
    acciones: AccionesRecolectadas;
  }
): Promise<any> {
  const { periodos, periodoActivoId, fechaHoyStr, acciones } = ctx;

  switch (name) {
    // 1. BUSCAR DOCUMENTOS
    case "buscar_documentos": {
      const query = String(args.query || "").trim();
      const queryNorm = normalizarTexto(query);
      const tokens = queryNorm.split(/\s+/).filter((t) => t.length >= 2);
      const tipoFiltro = args.tipoId ? String(args.tipoId).toUpperCase().trim() : null;
      const soloIncompletas = Boolean(args.soloIncompletas);
      const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 40);

      let periodosFiltrados = periodos;
      if (args.periodo) {
        const pEncontrado = resolverPeriodo(periodos, String(args.periodo), periodoActivoId);
        if (pEncontrado) periodosFiltrados = [pEncontrado];
      }

      const resultados: any[] = [];

      for (const p of periodosFiltrados) {
        const pNom = nombrePeriodo(p);
        for (const l of p.lotes) {
          for (const [tipoId, archs] of Object.entries(l.documentos)) {
            if (!archs || archs.length === 0) continue;
            if (tipoFiltro && tipoId.toUpperCase() !== tipoFiltro) continue;

            const tipoDef = TIPOS_DOCUMENTO.find((t) => t.id === tipoId);
            const esParejas = typeof tipoDef?.minArchivos === "number" && tipoDef.minArchivos >= 2;

            // Contar por grupoId
            const groupCounts: Record<string, number> = {};
            if (esParejas) {
              for (const a of archs) {
                const gid = a.grupoId || "grupo_inicial";
                groupCounts[gid] = (groupCounts[gid] || 0) + 1;
              }
            }

            for (const a of archs) {
              const gid = a.grupoId || "grupo_inicial";
              const parejaCompleta = esParejas ? (groupCounts[gid] || 0) >= 2 : true;
              if (soloIncompletas && parejaCompleta) continue;

              const haystack = normalizarTexto(
                `${a.nombre} ${a.grupoNombre || ""} ${l.proveedor} ${tipoId} ${tipoDef?.label || ""} ${pNom}`
              );
              const coincide =
                tokens.length === 0 || tokens.every((tk) => haystack.includes(tk));

              if (coincide) {
                const item: DocumentoEncontradoAccion = {
                  nombre: a.nombre,
                  url: a.url,
                  tipo: a.tipo || "application/pdf",
                  periodoId: p.id,
                  periodoNombre: pNom,
                  loteId: l.id,
                  loteProveedor: l.proveedor,
                  tipoId,
                  tipoLabel: tipoDef?.label || tipoId,
                  grupoId: a.grupoId,
                  grupoNombre: a.grupoNombre,
                  parejaCompleta,
                };
                resultados.push(item);
                if (resultados.length >= limite) break;
              }
            }
            if (resultados.length >= limite) break;
          }
          if (resultados.length >= limite) break;
        }
        if (resultados.length >= limite) break;
      }

      // Guardar hasta 8 resultados clave para mostrar botones directos en la UI
      for (const r of resultados.slice(0, 8)) {
        if (!acciones.documentosEncontrados.some((d) => d.url === r.url && d.nombre === r.nombre)) {
          acciones.documentosEncontrados.push(r);
        }
      }

      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Búsqueda en archivo",
        detalle: `${resultados.length} coincidencia(s) para "${query || tipoFiltro || "todos"}"`,
      });

      return {
        totalEncontrados: resultados.length,
        resultados,
      };
    }

    // 2. AUDITAR PERÍODO
    case "auditar_periodo": {
      const p = resolverPeriodo(periodos, args.periodo, periodoActivoId);
      if (!p) {
        return { error: "No encontré ese período en el archivo actual. Períodos cargados: " + periodos.map(nombrePeriodo).join(", ") };
      }
      const aud = construirAuditoriaPeriodo(p);
      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: `Auditoría ${aud.periodoNombre}`,
        detalle: `${aud.totalArchivos} archivos · ${aud.parejasIncompletasTotal} parejas incompletas`,
      });
      return {
        ...aud,
        parejasIncompletas: aud.parejasIncompletas.slice(0, 50),
        notaRecorte:
          aud.parejasIncompletas.length > 50
            ? `Mostrando las primeras 50 de ${aud.parejasIncompletas.length} parejas incompletas.`
            : undefined,
      };
    }

    // 3. AUDITAR CONTINUIDAD ANUAL
    case "auditar_continuidad_anual": {
      const ordenados = [...periodos].sort((a, b) => a.anio - b.anio || a.mes - b.mes);
      const resumenMeses = ordenados.map((p) => {
        const aud = construirAuditoriaPeriodo(p);
        const seriesResumen: Record<string, string> = {};
        for (const c of aud.consecutivos) {
          seriesResumen[c.tipoId] = `${c.rango} (${c.totalPresentes} docs${c.faltantesCount > 0 ? `, faltan ${c.faltantesCount}` : ""}${c.repetidos.length > 0 ? `, rep: ${c.repetidos.join(",")}` : ""})`;
        }
        return {
          periodoId: p.id,
          periodo: aud.periodoNombre,
          totalArchivos: aud.totalArchivos,
          totalLotes: aud.totalLotes,
          parejasIncompletas: aud.parejasIncompletasTotal,
          series: seriesResumen,
        };
      });

      const saltosIntermensuales = analizarContinuidadIntermensual(ordenados, MESES);

      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Auditoría anual e intermensual",
        detalle: `${ordenados.length} mes(es) · ${saltosIntermensuales.length} novedad(es) intermensuales`,
      });

      return {
        totalMesesCargados: ordenados.length,
        resumenMeses,
        saltosIntermensuales,
      };
    }

    // 4. LEER PDF DE CLOUDINARY
    case "leer_pdf_comprobante": {
      const url = String(args.url || "").trim();
      const refNombre = String(args.nombreReferencia || "Documento PDF");

      // Seguridad: solo permitir URLs HTTPS de Cloudinary
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
      } catch {
        return { error: "URL inválida." };
      }
      if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith("cloudinary.com")) {
        return { error: "Por seguridad solo puedo leer documentos alojados en Cloudinary de Fundamiga." };
      }

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (!res.ok) {
          return { error: `No se pudo descargar el PDF (HTTP ${res.status}).` };
        }
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength > 8 * 1024 * 1024) {
          return { error: "El PDF supera el límite de 8 MB para lectura directa." };
        }

        const pdfData = await extraerTextoPdf(Buffer.from(arrayBuf));
        const textoLimpio = (pdfData.text || "").replace(/\r/g, "").trim();
        const campos = extraerCamposContablesDeTexto(textoLimpio);

        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: `Lectura PDF`,
          detalle: refNombre,
        });

        return {
          archivo: refNombre,
          paginas: pdfData.numpages,
          camposDetectados: campos,
          textoExtraido: textoLimpio.slice(0, 3800),
          truncado: textoLimpio.length > 3800,
        };
      } catch (e: any) {
        return { error: `Error leyendo el PDF: ${e.message}` };
      }
    }

    // 5. BUSCAR TRABAJADOR Y FIRMA
    case "buscar_trabajador_y_firma": {
      const [cedulas, firmas] = await Promise.all([
        obtenerTodasLasCedulas(),
        obtenerTodasLasFirmas(),
      ]);

      const busqueda = String(args.busqueda || "").trim();
      if (args.listarResumen && !busqueda) {
        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Consulta BD Cédulas y Firmas",
          detalle: `${cedulas.length} cédulas · ${firmas.length} firmas`,
        });
        return {
          totalTrabajadoresBD: cedulas.length,
          totalFirmasCloudinary: firmas.length,
          ejemplosFirmas: firmas.slice(0, 15).map((f) => f.nombreOriginal),
        };
      }

      const normQ = normalizarTexto(busqueda);
      const tokens = normQ.split(/\s+/).filter((t) => t.length >= 2);
      const qDigits = busqueda.replace(/\D/g, "");

      const matchesCedula = cedulas.filter((c) => {
        if (qDigits.length >= 5 && c.cedula.replace(/\D/g, "").includes(qDigits)) return true;
        const cNorm = normalizarTexto(c.nombre);
        if (tokens.length === 0) return false;
        if (tokens.every((tk) => cNorm.includes(tk))) return true;
        const cWords = cNorm.split(/\s+/).filter((w) => w.length >= 2);
        if (cWords.length >= 2 && cWords.every((w) => normQ.includes(w))) return true;
        if (tokens.length >= 2) {
          const hits = tokens.filter((tk) => tk.length >= 4 && cNorm.includes(tk)).length;
          if (hits >= 2) return true;
        }
        return false;
      });

      const resultados: TrabajadorEncontradoAccion[] = matchesCedula.slice(0, 15).map((c) => {
        const firmaUrl = buscarFirmaEnLista([c.nombre], firmas);
        return {
          nombre: c.nombre,
          cedula: c.cedula,
          cargo: c.cargo,
          tieneFirma: Boolean(firmaUrl),
          firmaUrl,
        };
      });

      // También buscar en firmas por si alguien tiene firma en Cloudinary pero no está en BD de cédulas
      if (resultados.length < 10 && tokens.length > 0) {
        for (const f of firmas) {
          if (tokens.every((tk) => f.nombre.includes(tk))) {
            const yaEsta = resultados.some((r) => normalizarTexto(r.nombre) === f.nombre);
            if (!yaEsta) {
              resultados.push({
                nombre: f.nombreOriginal,
                cedula: "No registrada en BD",
                tieneFirma: true,
                firmaUrl: f.url,
              });
            }
          }
          if (resultados.length >= 15) break;
        }
      }

      for (const r of resultados.slice(0, 6)) {
        if (!acciones.trabajadoresEncontrados.some((t) => t.nombre === r.nombre)) {
          acciones.trabajadoresEncontrados.push(r);
        }
      }

      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Consulta Cédulas y Firmas",
        detalle: `${resultados.length} resultado(s) para "${busqueda}"`,
      });

      return {
        totalEncontrados: resultados.length,
        totalBD: cedulas.length,
        totalFirmasNube: firmas.length,
        resultados,
      };
    }

    // 6. VERIFICAR FIRMAS FALTANTES
    case "verificar_firmas_faltantes": {
      const [cedulas, firmas] = await Promise.all([
        obtenerTodasLasCedulas(),
        obtenerTodasLasFirmas(),
      ]);

      const itemsEvaluar: {
        nombre: string;
        referencia?: string;
        loteId?: string;
        periodoId?: string;
        grupoId?: string;
        urlVoucher?: string;
      }[] = [];

      if (Array.isArray(args.nombres) && args.nombres.length > 0) {
        for (const n of args.nombres) {
          itemsEvaluar.push({ nombre: String(n) });
        }
      } else {
        const p = resolverPeriodo(periodos, args.periodo, periodoActivoId);
        if (!p) {
          return { error: "No encontré un período para revisar firmas faltantes." };
        }
        const aud = construirAuditoriaPeriodo(p);
        const dsIncompletas = aud.parejasIncompletas.filter((x) => x.tipoId === "DS");
        for (const inc of dsIncompletas) {
          // Limpiar prefijo "DS-5670 " del nombre de pareja/archivo para obtener el nombre del contratista
          const nombreLimpio = inc.pareja
            .replace(/^DS[-\s]*\d+\s*[:\-]?\s*/i, "")
            .replace(/\.pdf$/i, "")
            .trim();
          itemsEvaluar.push({
            nombre: nombreLimpio,
            referencia: inc.pareja,
            loteId: inc.loteId,
            periodoId: p.id,
            grupoId: inc.grupoId,
            urlVoucher: inc.urlPresente,
          });
        }
      }

      const conFirma: any[] = [];
      const sinFirma: any[] = [];
      const sinCedula: string[] = [];

      for (const it of itemsEvaluar) {
        const firmaUrl = buscarFirmaEnLista([it.nombre], firmas);
        const normN = normalizarTexto(it.nombre);
        const palabras = normN.split(/\s+/).filter((w) => w.length >= 2);
        const ced = cedulas.find((c) => {
          const cn = normalizarTexto(c.nombre);
          return cn === normN || (palabras.length >= 2 && palabras.every((w) => cn.includes(w)));
        });

        if (!ced) sinCedula.push(it.nombre);

        if (firmaUrl) {
          conFirma.push({
            nombre: ced?.nombre || it.nombre,
            cedula: ced?.cedula || "Por definir",
            referencia: it.referencia,
            firmaUrl,
            periodoId: it.periodoId,
            loteId: it.loteId,
            grupoId: it.grupoId,
            urlVoucher: it.urlVoucher,
          });
        } else {
          sinFirma.push({
            nombre: ced?.nombre || it.nombre,
            cedula: ced?.cedula || "No registrada",
            referencia: it.referencia,
          });
        }
      }

      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Cruce de Firmas Cloudinary",
        detalle: `${conFirma.length} con firma · ${sinFirma.length} sin firma`,
      });

      return {
        totalEvaluados: itemsEvaluar.length,
        conFirmaCount: conFirma.length,
        sinFirmaCount: sinFirma.length,
        conFirma: conFirma.slice(0, 40),
        sinFirma: sinFirma.slice(0, 50),
        sinCedula: Array.from(new Set(sinCedula)).slice(0, 30),
      };
    }

    // 7. REGISTRAR TRABAJADOR EN BD
    case "registrar_trabajador_cedula": {
      const nombre = String(args.nombre || "").trim();
      const cedula = String(args.cedula || "").trim();
      if (!nombre || !cedula) {
        return { error: "Se requieren nombre y cédula para registrar al contratista." };
      }
      try {
        const existente = await buscarCedulaPorNombre(nombre);
        if (existente && existente.cedula.replace(/\D/g, "") === cedula.replace(/\D/g, "")) {
          return {
            yaExistia: true,
            mensaje: `${existente.nombre} (C.C. ${existente.cedula}) ya está registrado en la base de datos.`,
          };
        }
        const creado = await agregarPersonaBD(nombre, cedula);
        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Registro en BD Cédulas",
          detalle: `${creado.nombre} (${creado.cedula})`,
        });
        return {
          exito: true,
          trabajador: creado,
        };
      } catch (e: any) {
        return { error: `No se pudo guardar en la base de datos: ${e.message}` };
      }
    }

    // 8. CONSULTAR BIBLIOTECA LEGAL
    case "consultar_biblioteca_legal": {
      try {
        let q = supabaseLegal
          .from("docs_legales")
          .select("*")
          .order("fecha_subida", { ascending: false });

        if (args.categoria) {
          q = q.eq("categoria", String(args.categoria));
        }
        const { data, error } = await q;
        if (error) {
          return { error: `Error consultando Biblioteca Legal: ${error.message}` };
        }
        let lista = data || [];
        if (args.busqueda) {
          const bNorm = normalizarTexto(String(args.busqueda));
          lista = lista.filter((d: any) =>
            normalizarTexto(`${d.nombre} ${d.descripcion || ""} ${d.categoria}`).includes(bNorm)
          );
        }

        const hoyMs = new Date(`${fechaHoyStr}T12:00:00`).getTime();
        const docsFormateados = lista.map((d: any) => {
          let estadoVigencia = "Sin fecha de vencimiento";
          if (d.fecha_vigencia) {
            const vigMs = new Date(`${d.fecha_vigencia}T12:00:00`).getTime();
            if (!isNaN(vigMs)) {
              const diasRestantes = Math.ceil((vigMs - hoyMs) / (1000 * 60 * 60 * 24));
              if (diasRestantes < 0) estadoVigencia = `VENCIDO hace ${Math.abs(diasRestantes)} días (${d.fecha_vigencia})`;
              else if (diasRestantes <= 30) estadoVigencia = `POR VENCER en ${diasRestantes} días (${d.fecha_vigencia})`;
              else estadoVigencia = `Vigente hasta ${d.fecha_vigencia} (${diasRestantes} días)`;
            }
          }
          return {
            id: d.id,
            nombre: d.nombre,
            categoria: d.categoria,
            descripcion: d.descripcion || "",
            fechaSubida: d.fecha_subida,
            fechaVigencia: d.fecha_vigencia || null,
            estadoVigencia,
            url: d.url,
          };
        });

        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Consulta Biblioteca Legal",
          detalle: `${docsFormateados.length} documento(s) legal(es)`,
        });

        return {
          totalDocumentos: docsFormateados.length,
          documentos: docsFormateados,
        };
      } catch (e: any) {
        return { error: `Error de conexión con Biblioteca Legal: ${e.message}` };
      }
    }

    // 9. GENERAR CUENTAS DE COBRO
    case "generar_cuentas_cobro": {
      const lista = Array.isArray(args.cuentas) ? args.cuentas : [];
      if (lista.length === 0) {
        return { error: "No se proporcionaron cuentas de cobro para generar." };
      }

      const todasLasFirmas = await obtenerTodasLasFirmas();
      const resueltas: CuentaCobroAccion[] = await Promise.all(
        lista.map(async (item: any) => {
          let nombreFinal = String(item.nombre || "Proveedor").trim();
          let cedula = String(item.cedula || "").trim();

          try {
            const encontrado = await buscarCedulaPorNombre(nombreFinal);
            if (encontrado) {
              nombreFinal = encontrado.nombre;
              if (!cedula || cedula === "Por definir") cedula = encontrado.cedula;
            }
          } catch (_) {}

          if (!cedula) cedula = "Por definir";
          const firmaUrl = buscarFirmaEnLista([item.nombre, nombreFinal], todasLasFirmas);

          return {
            nombre: nombreFinal,
            cedula,
            valor: Number(item.valor) || 0,
            concepto: String(item.concepto || "Honorarios y servicios").trim(),
            fecha: String(item.fecha || fechaHoyStr).trim(),
            firmaUrl,
            destinoPeriodoId: item.destinoPeriodoId || undefined,
            destinoLoteId: item.destinoLoteId || undefined,
            destinoTipoId: item.destinoTipoId || undefined,
            destinoGrupoId: item.destinoGrupoId || undefined,
            destinoGrupoNombre: item.destinoGrupoNombre || undefined,
          };
        })
      );

      acciones.cuentasCobro.push(...resueltas);
      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Generación Cuentas de Cobro",
        detalle: `${resueltas.length} PDF(s) preparado(s)`,
      });

      return {
        exito: true,
        generadas: resueltas.map((c) => ({
          nombre: c.nombre,
          cedula: c.cedula,
          valor: c.valor,
          concepto: c.concepto,
          fecha: c.fecha,
          tieneFirma: Boolean(c.firmaUrl),
          puedeAdjuntarAGestor: Boolean(c.destinoPeriodoId && c.destinoLoteId),
        })),
      };
    }

    // 10. GENERAR CONTRATO DOCX
    case "generar_contrato": {
      let nombre = String(args.nombreContratista || "").trim();
      let cedula = String(args.cedulaContratista || "").trim();

      if (!cedula) {
        try {
          const encontrado = await buscarCedulaPorNombre(nombre);
          if (encontrado) {
            nombre = encontrado.nombre;
            cedula = encontrado.cedula;
          }
        } catch (_) {}
      }

      if (!cedula) {
        return {
          error: `No encontré la cédula de "${nombre}" en la base de datos. Pídele la cédula al usuario para poder generar el contrato.`,
        };
      }

      const valorMensual = Math.round(Number(args.valorMensual) || 0);
      const valorQuincenal = Math.round(valorMensual / 2);
      const fmtCOP = (v: number) =>
        new Intl.NumberFormat("es-CO").format(v);

      const tipoContrato: "auxiliar" | "supervisor" =
        args.tipoContrato === "supervisor" ? "supervisor" : "auxiliar";

      const contrato: ContratoAccion = {
        tipoContrato,
        nombreContratista: nombre,
        cedulaContratista: cedula,
        expedidaEn: String(args.expedidaEn || "Yumbo"),
        domicilioContratista: String(args.domicilioContratista || "Yumbo"),
        direccionContratista: String(args.direccionContratista || ""),
        telefonoContratista: String(args.telefonoContratista || ""),
        emailContratista: String(args.emailContratista || ""),
        formaPago: String(args.formaPago || "QUINCENAL").toUpperCase(),
        duracionTexto: calcularDuracionMeses(String(args.fechaInicio || ""), String(args.fechaFin || "")),
        fechaInicioTexto: fechaAFormatoLegal(String(args.fechaInicio || "")),
        fechaFinTexto: fechaAFormatoLegal(String(args.fechaFin || "")),
        valorMensualNumero: fmtCOP(valorMensual),
        valorMensualLetras: `${numeroALetras(valorMensual)} PESOS M/CTE`,
        valorQuincenalNumero: fmtCOP(valorQuincenal),
        valorQuincenalLetras: `${numeroALetras(valorQuincenal)} PESOS M/CTE`,
      };

      acciones.contratos.push(contrato);
      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Generador de Contratos",
        detalle: `${tipoContrato === "supervisor" ? "Supervisor" : "Auxiliar"} · ${nombre}`,
      });

      return {
        exito: true,
        contratoPreparado: {
          tipoContrato: contrato.tipoContrato,
          nombre: contrato.nombreContratista,
          cedula: contrato.cedulaContratista,
          duracion: contrato.duracionTexto,
          valorMensual: `$${contrato.valorMensualNumero}`,
          valorQuincenal: `$${contrato.valorQuincenalNumero}`,
        },
      };
    }

    // 11. NAVEGAR Y RESALTAR
    case "navegar_y_resaltar": {
      const destino = (args.destino || "carpeta") as NavegacionAccion["destino"];
      let label = "Inicio";

      if (destino === "biblioteca_legal") label = "Biblioteca Legal";
      else if (destino === "generar_cuenta_cobro") label = "Cuentas de Cobro y Firmas";
      else if (destino === "crear_contrato") label = "Generador de Contratos";
      else if (destino === "carpeta") {
        const p =
          periodos.find((x) => x.id === args.periodoId) ||
          periodos.find((x) => x.lotes.some((l) => l.id === args.loteId)) ||
          periodos.find((x) => x.id === periodoActivoId);
        const l = p?.lotes.find((x) => x.id === args.loteId);
        const tDef = args.tipoId ? TIPOS_DOCUMENTO.find((t) => t.id === args.tipoId) : null;
        const parts: string[] = [];
        if (p) parts.push(nombrePeriodo(p));
        if (l) parts.push(l.proveedor);
        if (tDef) parts.push(tDef.label);
        label = parts.join(" › ") || "Carpeta del Gestor";
      }

      acciones.navegacion = {
        destino,
        periodoId: args.periodoId || null,
        loteId: args.loteId || null,
        tipoId: args.tipoId || null,
        label,
        alerta: args.mensajeAlerta
          ? {
              mensaje: String(args.mensajeAlerta),
              tipo: args.tipoAlerta || "general",
              grupoNombre: args.grupoNombre || undefined,
            }
          : undefined,
      };

      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Navegación inteligente",
        detalle: label,
      });

      return { exito: true, navegandoA: label };
    }

    // 12. CREAR REGISTRO (PERÍODO O LOTE)
    case "crear_registro_gestor": {
      const tipoRegistro = args.tipoRegistro === "periodo" ? "periodo" : "lote";
      if (tipoRegistro === "periodo") {
        const mes = Number(args.mes);
        const anio = Number(args.anio) || new Date().getFullYear();
        if (isNaN(mes) || mes < 0 || mes > 11) {
          return { error: "Mes inválido (debe ser 0=Enero a 11=Diciembre)." };
        }
        acciones.crearRegistros.push({ tipoRegistro: "periodo", mes, anio });
        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Crear Período",
          detalle: `${MESES[mes]} ${anio}`,
        });
        return { exito: true, creado: `Período ${MESES[mes]} ${anio}` };
      } else {
        const p =
          periodos.find((x) => x.id === args.periodoId) ||
          periodos.find((x) => x.id === periodoActivoId) ||
          periodos[0];
        if (!p) return { error: "No hay un período disponible para crear el lote." };
        const proveedor = String(args.proveedor || "").trim();
        if (!proveedor) return { error: "Se requiere el nombre del proveedor o lote." };

        acciones.crearRegistros.push({
          tipoRegistro: "lote",
          periodoId: p.id,
          proveedor,
          referencia: String(args.referencia || ""),
          tipoPago: String(args.tipoPago || "otro"),
        });
        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Crear Lote",
          detalle: `${proveedor} en ${nombrePeriodo(p)}`,
        });
        return { exito: true, creado: `Lote "${proveedor}" en ${nombrePeriodo(p)}` };
      }
    }

    // 13. GENERAR INFORME EJECUTIVO DE AUDITORÍA PDF
    case "generar_informe_auditoria_pdf": {
      const pSolicitado =
        args.periodo && !/anual|todos|completo|general/i.test(String(args.periodo))
          ? resolverPeriodo(periodos, String(args.periodo), periodoActivoId)
          : null;

      const objetivos = pSolicitado
        ? [pSolicitado]
        : [...periodos].sort((a, b) => a.anio - b.anio || a.mes - b.mes);

      if (objetivos.length === 0) {
        return { error: "No hay períodos cargados en el sistema para generar el informe." };
      }

      let totalLotes = 0;
      let totalArchivos = 0;
      let lotesCompletos = 0;
      let lotesIncompletos = 0;
      let parejasIncompletasTotal = 0;
      let saltosConsecutivosTotal = 0;

      const seccionesConsecutivos: InformeAuditoriaPayload["seccionesConsecutivos"] = [];
      const parejasIncompletas: InformeAuditoriaPayload["parejasIncompletas"] = [];

      for (const p of objetivos) {
        const aud = construirAuditoriaPeriodo(p);
        totalLotes += aud.totalLotes;
        totalArchivos += aud.totalArchivos;
        lotesCompletos += aud.lotesCompletos;
        lotesIncompletos += aud.lotesIncompletos;
        parejasIncompletasTotal += aud.parejasIncompletasTotal;

        for (const c of aud.consecutivos) {
          saltosConsecutivosTotal += c.faltantesCount;
          seccionesConsecutivos.push({
            periodo: aud.periodoNombre,
            tipoId: c.tipoId,
            tipoLabel: c.tipoLabel,
            rango: c.rango,
            totalPresentes: c.totalPresentes,
            faltantesTexto: c.faltantesAgrupados.length > 0 ? c.faltantesAgrupados.join(", ") : "Sin saltos",
            faltantesCount: c.faltantesCount,
            repetidosTexto: c.repetidos.length > 0 ? c.repetidos.join(", ") : "Ninguno",
          });
        }

        for (const inc of aud.parejasIncompletas.slice(0, 60)) {
          parejasIncompletas.push({
            periodo: aud.periodoNombre,
            lote: inc.loteProveedor,
            tipoId: inc.tipoId,
            pareja: inc.pareja,
            archivoPresente: inc.archivoPresente,
          });
        }
      }

      const saltosIntermensuales = analizarContinuidadIntermensual(periodos, MESES).filter((s) =>
        pSolicitado
          ? s.hastaPeriodo === nombrePeriodo(pSolicitado) || s.desdePeriodo === nombrePeriodo(pSolicitado)
          : true
      );

      let firmasPendientes: string[] | undefined = undefined;
      if (args.incluirFirmasPendientes) {
        const firmas = await obtenerTodasLasFirmas();
        const setSin = new Set<string>();
        for (const inc of parejasIncompletas) {
          if (inc.tipoId === "DS") {
            const nom = inc.pareja.replace(/^DS[-\s]*\d+\s*[:\-]?\s*/i, "").replace(/\.pdf$/i, "").trim();
            if (nom && !buscarFirmaEnLista([nom], firmas)) {
              setSin.add(nom);
            }
          }
        }
        firmasPendientes = Array.from(setSin).sort();
      }

      const payload: InformeAuditoriaPayload = {
        titulo: pSolicitado
          ? `INFORME DE AUDITORÍA CONTABLE — ${nombrePeriodo(pSolicitado).toUpperCase()}`
          : "INFORME MAESTRO DE AUDITORÍA CONTABLE CONSOLIDADO",
        subtitulo: "Fundación Una Mano Amiga a Tiempo · NIT 901.369.891-9 · Yumbo, Valle del Cauca",
        fechaGeneracion: fechaHoyStr,
        resumenGeneral: {
          totalPeriodos: objetivos.length,
          totalLotes,
          totalArchivos,
          lotesCompletos,
          lotesIncompletos,
          parejasIncompletasTotal,
          saltosConsecutivosTotal,
        },
        seccionesConsecutivos,
        saltosIntermensuales: saltosIntermensuales.map((s) => ({
          tipoLabel: s.tipoLabel,
          desdePeriodo: s.desdePeriodo,
          hastaPeriodo: s.hastaPeriodo,
          cierreAnterior: s.cierreAnterior,
          aperturaActual: s.aperturaActual,
          rangoFaltante: s.rangoFaltante,
          faltantesCount: s.faltantesCount,
        })),
        parejasIncompletas,
        firmasPendientes,
      };

      acciones.informeAuditoria = payload;
      acciones.herramientasUsadas.push({
        nombre: name,
        etiqueta: "Informe Ejecutivo PDF",
        detalle: pSolicitado ? nombrePeriodo(pSolicitado) : `Consolidado (${objetivos.length} meses)`,
      });

      return {
        exito: true,
        resumen: payload.resumenGeneral,
        saltosIntermensuales: payload.saltosIntermensuales.length,
        firmasPendientesCount: firmasPendientes?.length ?? 0,
      };
    }

    // 14. MEJORAR FIRMA DE UN CONTRATISTA AUTOMÁTICAMENTE EN LA NUBE
    case "mejorar_firma_contratista": {
      const nombre = String(args.nombre || "").trim();
      if (!nombre) {
        return { error: "Necesito el nombre de la persona cuya firma quieres mejorar." };
      }

      const listaFirmas = await obtenerTodasLasFirmas(true);
      const firmaObj = buscarObjetoFirmaEnLista([nombre], listaFirmas);
      if (!firmaObj) {
        return {
          error: `No encontré ninguna firma registrada en Cloudinary para "${nombre}". El usuario puede subirla o pegarla con Ctrl+V en Cuentas de Cobro & Firmas.`,
        };
      }

      const quitarFondo = args.quitarFondo !== undefined ? Boolean(args.quitarFondo) : true;
      const blancoYNegro = args.blancoYNegro !== undefined ? Boolean(args.blancoYNegro) : true;
      const nitidez = args.nitidez !== undefined ? Number(args.nitidez) : 65;
      const intensidadTinta = args.intensidadTinta !== undefined ? Number(args.intensidadTinta) : 62;
      const umbralFondo = args.umbralFondo !== undefined ? Number(args.umbralFondo) : 215;

      try {
        const resultado = await mejorarFirmaEnCloudinary({
          nombre: firmaObj.nombreOriginal,
          publicId: firmaObj.publicId,
          urlActual: firmaObj.url,
          ajustes: {
            quitarFondo,
            blancoYNegro,
            autoTrim: true,
            nitidez,
            intensidadTinta,
            umbralFondo,
          },
        });

        // Actualizar inmediatamente el caché en memoria para que si Amiga IA regenera
        // la cuenta de cobro en el siguiente paso del mismo turno, ya use la firma nueva!
        firmaObj.url = resultado.urlNueva;
        lastFetchFirmas = Date.now();

        const etiquetas: string[] = [];
        if (quitarFondo) etiquetas.push("Sin fondo (PNG transparente)");
        if (blancoYNegro) etiquetas.push("Blanco y Negro");
        if (nitidez > 0) etiquetas.push(`Nitidez ${nitidez}%`);
        if (intensidadTinta > 72) etiquetas.push("Trazo reforzado");
        etiquetas.push("Auto-márgenes");

        acciones.firmasMejoradas.push({
          nombre: resultado.nombre,
          publicId: resultado.publicId,
          urlAnterior: resultado.urlAnterior,
          urlNueva: resultado.urlNueva,
          width: resultado.width,
          height: resultado.height,
          resumenAjustes: etiquetas.join(" · "),
        });

        acciones.herramientasUsadas.push({
          nombre: name,
          etiqueta: "Mejora Automática de Firma",
          detalle: `${resultado.nombre} (${resultado.width}×${resultado.height}px)`,
        });

        return {
          exito: true,
          nombre: resultado.nombre,
          urlNueva: resultado.urlNueva,
          dimensiones: `${resultado.width}x${resultado.height}`,
          ajustesAplicados: etiquetas.join(", "),
          nota: "La firma ya quedó actualizada y guardada en Cloudinary. Si estabas generando una cuenta de cobro para esta persona, llama ahora a generar_cuentas_cobro para entregarle el PDF nuevo con esta firma mejorada.",
        };
      } catch (e: any) {
        return { error: `No se pudo procesar la firma de ${firmaObj.nombreOriginal}: ${e.message}` };
      }
    }

    default:
      return { error: `Herramienta desconocida: ${name}` };
  }
}
