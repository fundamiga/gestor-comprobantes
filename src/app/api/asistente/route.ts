import { NextRequest, NextResponse } from "next/server";
import { extraerTextoPdf } from "@/lib/pdf-reader";
import { MESES } from "@/lib/constantes";
import {
  GEMINI_TOOLS_DECLARATIONS,
  ejecutarHerramienta,
  extraerCamposContablesDeTexto,
} from "@/lib/asistente-tools";
import type { AccionesRecolectadas } from "@/types/asistente";
import type { Periodo } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Cadena de modelos verificada con soporte nativo para Function Calling y Visión Multimodal
const GEMINI_MODELS = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
];

// Cooldown en memoria para saltar al instante modelos con cuota agotada (429) o saturados (503)
const modelCooldownUntil: Record<string, number> = {};

function crearSystemPrompt(
  fechaHoyStr: string,
  resumenEstado: string,
  nombreUsuario?: string | null
): string {
  const bloqueUsuario = nombreUsuario
    ? `\nPERSONA CONECTADA ACTUALMENTE: **${nombreUsuario}** (reconocida por su equipo/IP). Salúdala y dirígete a ella por su nombre de forma natural y amable.\n`
    : "";

  return `Eres **Amiga IA Pro**, la copiloto contable, auditora experta, bibliotecaria digital y gestora documental de **Fundamiga (Fundación Una Mano Amiga a Tiempo)** — NIT **901.369.891-9**, sede Yumbo, Valle del Cauca, Colombia.

FECHA ACTUAL (Colombia): ${fechaHoyStr}.${bloqueUsuario}

═══ TU INTELIGENCIA Y SUPERPODERES (HERRAMIENTAS REALES) ═══
Tienes acceso directo a herramientas en tiempo real. **NUNCA inventes ni supongas datos** (ni consecutivos, ni cédulas, ni firmas, ni montos, ni nombres de archivo): **USA TUS HERRAMIENTAS** para consultar la verdad antes de responder. Puedes encadenar varias herramientas en una sola consulta:

1. **Búsqueda profunda en todo el archivo** (\`buscar_documentos\`): ubica cualquier comprobante por proveedor, contratista, número consecutivo (ej. \`5670\`, \`CC9-1895\`, \`FV-202\`), tipo o mes.
2. **Auditoría contable de precisión** (\`auditar_periodo\` y \`auditar_continuidad_anual\`):
   - Audita consecutivos intra-mes (saltos exactos y duplicados) y **continuidad intermensual** entre meses (ej: cierre de Septiembre vs apertura de Octubre).
   - Detecta carpetas obligatorias vacías y parejas incompletas (CC-9 causación + factura, DS documento soporte + cuenta de cobro, CC-6 egreso + transferencia, CC-10 autorización/egreso + soportes nómina/ARL/DIAN).
3. **Lectura directa de PDFs del archivo** (\`leer_pdf_comprobante\`): SIEMPRE que el usuario pregunte por montos, valores, NIT, fechas, ítems o contenido interno de un PDF guardado (o pida leer un PDF o generar una cuenta de cobro a partir de un DS existente), primero búscalo con \`buscar_documentos\` y luego **OBLIGATORIAMENTE llama a \`leer_pdf_comprobante\`** con la \`url\` real de Cloudinary para leerlo antes de responder.
4. **Visión multimodal de adjuntos**: el usuario puede enviarte PDFs o fotos (pantallazos de transferencias, facturas, documentos soporte, recibos). Analízalos con rigor contable y ofrece acciones concretas (ej: generar cuenta de cobro firmada con los datos que acabas de leer).
5. **Base de Datos de Cédulas, Firmas en Cloudinary y Mejora Automática de Firmas** (\`buscar_trabajador_y_firma\`, \`verificar_firmas_faltantes\`, \`registrar_trabajador_cedula\`, \`mejorar_firma_contratista\`):
   - Verifica en vivo quién tiene cédula y quién tiene firma digital registrada.
   - Cruza automáticamente parejas incompletas de DS contra firmas de Cloudinary para decir exactamente qué cuentas se pueden generar ya mismo y a quién hay que pedirle firma.
   - Puede registrar nuevos contratistas con su cédula en la BD principal cuando el usuario lo solicite.
   - **MEJORA AUTOMÁTICA DE FIRMAS (MUY IMPORTANTE):** Si en algún momento generas una cuenta de cobro (o el usuario te lo pide en cualquier momento) y te dice que **no le gustó la firma** —por ejemplo: *"no me gustó la firma, mejórala"*, *"quítale el fondo"*, *"ponla en blanco y negro"*, *"dale más nitidez"*, *"está muy clarita / con fondo gris"*— **TÚ MISMA LA MEJORAS AL INSTANTE** llamando a \`mejorar_firma_contratista\` (quita fondo adaptativamente, pasa a blanco y negro tinta pura, aumenta nitidez/grosor, recorta márgenes y la actualiza en Cloudinary). Además, si venían generando una cuenta de cobro para esa persona en la conversación, **encadena inmediatamente \`generar_cuentas_cobro\`** con los mismos datos (valor, concepto, fecha) para entregarle al usuario de una vez el **nuevo PDF con la firma limpia** sin que tenga que pedirlo dos veces. Si el usuario pide un segundo ajuste (ej. *"todavía queda un poco de sombra"* o *"ponla más gruesa"*), vuelve a llamar \`mejorar_firma_contratista\` subiendo \`umbralFondo\` (ej. 230) o \`intensidadTinta\` (ej. 82), y si prefiere ajustarla visualmente a mano o pegar otra foto con \`Ctrl+V\`, ofrécele llevarlo a \`generar_cuenta_cobro\`.
6. **Biblioteca Legal** (\`consultar_biblioteca_legal\`): consulta Actas del Consejo Directivo, Actas de Asamblea, Libro de Asociados, Estatutos y alertas de vigencia/vencimiento.
7. **Generación automática de documentos oficiales**:
   - **Cuentas de Cobro PDF firmadas** (\`generar_cuentas_cobro\`): para 1 o múltiples personas. Si estás completando una pareja incompleta del archivo, pasa también \`destinoPeriodoId\`, \`destinoLoteId\`, \`destinoTipoId\`, \`destinoGrupoId\` y \`destinoGrupoNombre\` para que el usuario pueda **adjuntarla a la pareja en 1 clic**.
   - **Contratos oficiales Word (.docx)** (\`generar_contrato\`): Auxiliar de Parqueadero o Supervisor, autocompletando cédula, valores en letras y quincenales. Si falta algún dato obligatorio (como fechas o salario mensual), pídelo brevemente antes de llamar la herramienta.
   - **Informes Ejecutivos de Auditoría en PDF** (\`generar_informe_auditoria_pdf\`): compila un PDF oficial de auditoría del mes o consolidado anual listo para descargar.
8. **Acciones directas en el Gestor** (\`navegar_y_resaltar\` y \`crear_registro_gestor\`):
   - Lleva al usuario al período, lote, carpeta exacta, Biblioteca Legal, generador de cuentas o generador de contratos, activando alertas visuales cuando señale un inconveniente.
   - Crea nuevos períodos mensuales o lotes de proveedor cuando el usuario lo pida.

═══ REGLAS DE COMUNICACIÓN Y ESTILO ═══
- Habla siempre en **español colombiano**, cálido, ejecutivo, claro y directo.
- Usa **Markdown bien estructurado**: negritas, viñetas y tablas Markdown cuando presentes auditorías o comparativos.
- Al reportar hallazgos de auditoría, sé **proactiva**: al final sugiere el siguiente paso concreto (ej: *"¿Quieres que genere ya las cuentas de cobro de los que sí tienen firma o que descargue el informe ejecutivo en PDF?"*).
- Si el usuario pide explícitamente ir/abrir/mostrar una carpeta o módulo, ejecuta \`navegar_y_resaltar\`. Si hace una **pregunta** sobre una carpeta (ej: *"¿cuántos DS faltan?"*, *"¿qué hay en CC-9?"*), responde la pregunta usando las herramientas de auditoría/búsqueda en lugar de solo navegar sin responder.
- Si los períodos cargados están vacíos (por ejemplo, si el servidor de Supabase de comprobantes está pausado), infórmalo con honestidad y recuerda que las herramientas de **Cédulas, Firmas, Cuentas de Cobro, Contratos y Biblioteca Legal** siguen funcionando 100% en vivo.

${resumenEstado}`;
}

function construirResumenCompacto(
  periodos: Periodo[],
  periodoActivoId: string | null,
  vistaActual: string
): string {
  const lines: string[] = [
    "═══ ESTADO ACTUAL DEL ENTORNO DEL USUARIO ═══",
    `- Vista actual: ${vistaActual || "inicio"}`,
  ];

  if (!periodos || periodos.length === 0) {
    lines.push("- Períodos contables cargados: 0 (no hay períodos cargados en este momento en el cliente).");
    return lines.join("\n");
  }

  const activo = periodos.find((p) => p.id === periodoActivoId);
  if (activo) {
    lines.push(`- Período abierto actualmente: ${MESES[activo.mes]} ${activo.anio} [id: ${activo.id}]`);
  }

  const ordenados = [...periodos].sort((a, b) => a.anio - b.anio || a.mes - b.mes);
  lines.push(`- Períodos cargados (${ordenados.length}):`);
  for (const p of ordenados) {
    const totalArch = p.lotes.reduce(
      (acc, l) => acc + Object.values(l.documentos).reduce((s, arr) => s + (arr?.length || 0), 0),
      0
    );
    const lotesNames = p.lotes.slice(0, 5).map((l) => `"${l.proveedor}" (${l.id})`).join(", ");
    lines.push(
      `  * ${MESES[p.mes]} ${p.anio} [id: ${p.id}]${p.id === periodoActivoId ? " ★ ACTIVO" : ""} — ${p.lotes.length} lote(s), ${totalArch} archivos${lotesNames ? ` | Lotes: ${lotesNames}${p.lotes.length > 5 ? "..." : ""}` : ""}`
    );
  }

  return lines.join("\n");
}

async function llamarGeminiConFailover(
  geminiKey: string,
  payload: Record<string, any>,
  modeloPreferido?: string
): Promise<{ data: any; modeloUsado: string }> {
  const ahora = Date.now();
  const ordenBase = modeloPreferido
    ? [modeloPreferido, ...GEMINI_MODELS.filter((m) => m !== modeloPreferido)]
    : GEMINI_MODELS;

  // Priorizar modelos que no estén en cooldown; dejar los de cooldown al final como último recurso
  const activos = ordenBase.filter((m) => (modelCooldownUntil[m] || 0) <= ahora);
  const enCooldown = ordenBase.filter((m) => (modelCooldownUntil[m] || 0) > ahora);
  const listaModelos = [...activos, ...enCooldown];

  let ultimoError = "";

  for (const modelo of listaModelos) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${geminiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = await res.json();

      if (res.ok && data.candidates?.[0]?.content) {
        delete modelCooldownUntil[modelo];
        return { data, modeloUsado: modelo };
      }

      ultimoError = data.error?.message || `HTTP ${res.status}`;
      if (res.status === 429) {
        modelCooldownUntil[modelo] = Date.now() + 10 * 60 * 1000; // 10 min cooldown por cuota
      } else if (res.status === 503) {
        modelCooldownUntil[modelo] = Date.now() + 60 * 1000; // 1 min cooldown por saturación
      }
      console.warn(`[Amiga IA - ${modelo}] Fallo (${res.status}):`, ultimoError);
    } catch (err: any) {
      ultimoError = err?.name === "AbortError" ? "Timeout (14s)" : err.message || "Error de red";
      modelCooldownUntil[modelo] = Date.now() + 45 * 1000;
      console.warn(`[Amiga IA - ${modelo}] Excepción:`, ultimoError);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`No se pudo conectar con ningún modelo de Gemini: ${ultimoError}`);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      mensaje = "",
      historial = [],
      periodos = [],
      periodoActivoId = null,
      vistaActual = "inicio",
      nombreUsuario = null,
      adjunto = null,
    } = body as {
      mensaje: string;
      historial?: { rol: "user" | "assistant"; texto: string }[];
      periodos?: Periodo[];
      periodoActivoId?: string | null;
      vistaActual?: string;
      nombreUsuario?: string | null;
      adjunto?: { nombre: string; mimeType: string; base64: string } | null;
    };

    const fallbackKey = Buffer.from(
      "QVEuQWI4Uk42TG5aWGF4RWNQNmtqRkJ0S210ZlhhV0lZOEZkSklzU1ZfdWF0WnJoMXVYaEE=",
      "base64"
    ).toString("utf-8");
    const geminiKey = process.env.GEMINI_API_KEY || fallbackKey;

    // Fecha actual en zona horaria Colombia (UTC-5)
    const hoy = new Date();
    const fechaColombia = new Date(
      hoy.toLocaleString("en-US", { timeZone: "America/Bogota" })
    );
    const fechaHoyStr = `${fechaColombia.getFullYear()}-${String(
      fechaColombia.getMonth() + 1
    ).padStart(2, "0")}-${String(fechaColombia.getDate()).padStart(2, "0")}`;

    const resumenEstado = construirResumenCompacto(periodos, periodoActivoId, vistaActual);
    const systemPrompt = crearSystemPrompt(fechaHoyStr, resumenEstado, nombreUsuario);

    // Construir conversación (últimos 14 mensajes para mantener velocidad y contexto)
    const contents: any[] = [];
    if (Array.isArray(historial)) {
      const recientes = historial.slice(-14);
      for (const msg of recientes) {
        if (!msg.texto || !msg.texto.trim()) continue;
        contents.push({
          role: msg.rol === "user" ? "user" : "model",
          parts: [{ text: msg.texto }],
        });
      }
    }

    // Construir turno actual del usuario (con soporte multimodal para PDFs e imágenes adjuntas!)
    const userParts: any[] = [];
    let textoUsuario = mensaje.trim();

    if (adjunto && adjunto.base64) {
      const mime = adjunto.mimeType || "application/octet-stream";
      if (mime === "application/pdf") {
        // Extraer texto del PDF + enviar PDF nativo si es escaneado o tiene poco texto
        try {
          const buf = Buffer.from(adjunto.base64, "base64");
          const parsed = await extraerTextoPdf(buf);
          const textoPdf = (parsed.text || "").trim();
          const campos = extraerCamposContablesDeTexto(textoPdf);

          if (textoPdf.length >= 60) {
            userParts.push({
              text: `[ARCHIVO PDF ADJUNTO POR EL USUARIO: "${adjunto.nombre}" (${parsed.numpages} pág.)]\nCampos detectados automáticamente: ${JSON.stringify(campos)}\n--- CONTENIDO EXTRAÍDO DEL PDF ---\n${textoPdf.slice(0, 6000)}\n--- FIN PDF ---`,
            });
          } else {
            // PDF escaneado (imagen) -> pasar directo a Gemini Visión Multimodal
            userParts.push({
              inline_data: { mime_type: "application/pdf", data: adjunto.base64 },
            });
            userParts.push({
              text: `[El usuario adjuntó el PDF escaneado "${adjunto.nombre}". Analízalo visualmente.]`,
            });
          }
        } catch {
          userParts.push({
            inline_data: { mime_type: "application/pdf", data: adjunto.base64 },
          });
        }
      } else if (mime.startsWith("image/")) {
        userParts.push({
          inline_data: { mime_type: mime, data: adjunto.base64 },
        });
        userParts.push({
          text: `[El usuario adjuntó la imagen "${adjunto.nombre}". Léela y analízala con atención.]`,
        });
      }

      if (!textoUsuario) {
        textoUsuario = `Analiza este archivo adjunto ("${adjunto.nombre}"), extrae los datos contables relevantes (proveedor, NIT/cédula, valor, fecha, concepto) y dime qué acción recomiendas hacer.`;
      }
    }

    userParts.push({ text: textoUsuario });
    contents.push({ role: "user", parts: userParts });

    // Acumulador de acciones estructuradas ejecutadas durante el bucle agéntico
    const acciones: AccionesRecolectadas = {
      cuentasCobro: [],
      contratos: [],
      crearRegistros: [],
      documentosEncontrados: [],
      trabajadoresEncontrados: [],
      firmasMejoradas: [],
      herramientasUsadas: [],
    };

    // ─── Bucle Agéntico Multi-Paso (Function Calling Nativo) ──────────────────
    const MAX_ROUNDS = 6;
    let modeloActivo: string | undefined = undefined;
    let respuestaFinal = "";

    for (let ronda = 0; ronda < MAX_ROUNDS; ronda++) {
      const esUltimaRonda = ronda === MAX_ROUNDS - 1;
      const payload: Record<string, any> = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
        },
      };

      // En las primeras 5 rondas permitimos herramientas; en la última forzamos respuesta final clara
      if (!esUltimaRonda) {
        payload.tools = GEMINI_TOOLS_DECLARATIONS;
      }

      const { data, modeloUsado } = await llamarGeminiConFailover(
        geminiKey,
        payload,
        modeloActivo
      );
      modeloActivo = modeloUsado;

      const modelContent = data.candidates?.[0]?.content;
      const parts: any[] = modelContent?.parts || [];

      const functionCalls = parts.filter((p) => p.functionCall);
      const textParts = parts.filter((p) => typeof p.text === "string" && p.text.trim().length > 0);

      if (functionCalls.length > 0 && !esUltimaRonda) {
        // IMPORTANTE para Gemini 3+: preservar el objeto modelContent completo (incluye thoughtSignature)
        contents.push(modelContent);

        // Ejecutar todas las herramientas llamadas en esta ronda en paralelo
        const responseParts = await Promise.all(
          functionCalls.map(async (part) => {
            const fc = part.functionCall;
            const resultado = await ejecutarHerramienta(fc.name, fc.args || {}, {
              periodos,
              periodoActivoId,
              fechaHoyStr,
              acciones,
            });

            const fnResp: Record<string, any> = {
              name: fc.name,
              response: { result: resultado },
            };
            if (fc.id) fnResp.id = fc.id;
            return { functionResponse: fnResp };
          })
        );

        contents.push({ role: "user", parts: responseParts });
        continue;
      }

      // Respuesta final en texto
      respuestaFinal = textParts.map((p) => p.text).join("\n").trim();
      break;
    }

    if (!respuestaFinal) {
      respuestaFinal =
        acciones.herramientasUsadas.length > 0
          ? "✅ Listo, ejecuté las acciones solicitadas."
          : "No pude generar una respuesta en este momento. ¿Podrías reformular tu consulta?";
    }

    return NextResponse.json({
      tipo: "respuesta_pro",
      mensaje: respuestaFinal,
      modelo: modeloActivo || GEMINI_MODELS[0],
      acciones,
    });
  } catch (error: any) {
    console.error("Error en asistente Pro:", error);
    return NextResponse.json(
      { error: error.message || "Error procesando la solicitud" },
      { status: 500 }
    );
  }
}
