"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Send,
  Loader2,
  Download,
  User,
  ExternalLink,
  Sparkles,
  AlertTriangle,
  FolderSearch,
  Paperclip,
  Mic,
  MicOff,
  Maximize2,
  Minimize2,
  RotateCcw,
  FileText,
  FileSignature,
  Scale,
  CheckCircle2,
  UploadCloud,
  FileBarChart2,
  ShieldCheck,
  Image as ImageIcon,
  Zap,
  GitCompareArrows,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { useAsistenteContext } from "@/lib/asistente-context";
import { useVisitante } from "@/lib/visitante-context";
import { MESES, TIPOS_DOCUMENTO } from "@/lib/constantes";
import { uid } from "@/lib/utils";
import { subirACloudinary } from "@/lib/cloudinary";
import type {
  AccionesRecolectadas,
  CuentaCobroAccion,
  ContratoAccion,
  DocumentoEncontradoAccion,
  TrabajadorEncontradoAccion,
  FirmaMejoradaAccion,
  NavegacionAccion,
  InformeAuditoriaPayload,
} from "@/types/asistente";

// ─── Tipos locales de la UI ───────────────────────────────────────────────────

interface ArchivoPDFGenerado {
  url: string;
  blob?: Blob;
  nombre: string;
  persona: string;
  cedula: string;
  valor: number;
  firmaUrl: string | null;
  destinoPeriodoId?: string;
  destinoLoteId?: string;
  destinoTipoId?: string;
  destinoGrupoId?: string;
  destinoGrupoNombre?: string;
  adjuntado?: boolean;
}

interface ContratoGenerado {
  url: string;
  nombre: string;
  contratista: string;
  tipo: "auxiliar" | "supervisor";
  valorMensual: string;
}

interface InformeGenerado {
  url: string;
  nombre: string;
  titulo: string;
  totalArchivos: number;
  parejasIncompletas: number;
  saltos: number;
}

interface AdjuntoPendiente {
  nombre: string;
  mimeType: string;
  base64: string;
  tamanioKb: number;
}

interface Mensaje {
  id: string;
  rol: "user" | "assistant";
  texto: string;
  adjuntoNombre?: string;
  adjuntoTipo?: string;
  modelo?: string;
  herramientas?: { nombre: string; etiqueta: string; detalle?: string }[];
  navAccion?: NavegacionAccion;
  archivosPdf?: ArchivoPDFGenerado[];
  contratosDocx?: ContratoGenerado[];
  informePdf?: InformeGenerado;
  documentosEncontrados?: DocumentoEncontradoAccion[];
  trabajadoresEncontrados?: TrabajadorEncontradoAccion[];
  firmasMejoradas?: FirmaMejoradaAccion[];
}

const STORAGE_KEY = "amiga_ia_chat_v2";

const MENSAJE_BIENVENIDA: Mensaje = {
  id: "bienvenida",
  rol: "assistant",
  texto:
    "¡Hola! Soy **Amiga IA Pro**, tu auditora contable, bibliotecaria y copiloto de Fundamiga.\n\nAhora tengo **14 herramientas en tiempo real** para:\n- **Auditar meses y continuidad intermensual** (consecutivos, saltos, duplicados y parejas incompletas)\n- **Leer PDFs e imágenes** del archivo o que adjuntes aquí (incluso pantallazos)\n- **Cruzar cédulas y firmas en Cloudinary** y **mejorar firmas automáticamente** (quitar fondo, blanco y negro y nitidez si no te gustó cómo salió en una cuenta de cobro)\n- **Generar Cuentas de Cobro PDF**, **Contratos Word (.docx)** e **Informes Ejecutivos de Auditoría PDF**\n- **Consultar la Biblioteca Legal** y **navegar / crear lotes** directamente en el Gestor\n\n¿Qué revisamos o generamos hoy?",
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInlineMarkdown(line: string): string {
  const safe = escapeHtml(line);
  return safe
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;font-weight:700;">$1</a>'
    )
    .replace(/`([^`]+)`/g, '<code style="background:#e2e8f0;color:#0f172a;padding:1px 5px;border-radius:4px;font-size:11.5px;font-family:monospace;">$1</code>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx !== -1 ? result.slice(idx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ChatAsistente() {
  const router = useRouter();
  const { nombre: nombreVisitante } = useVisitante();
  const {
    periodos,
    periodoActivoId,
    vistaActual,
    navegarA,
    setHighlight,
    abrirBibliotecaLegal,
    irInicio,
    crearPeriodo,
    crearLote,
    agregarArchivo,
  } = useAsistenteContext();

  const [abierto, setAbierto] = useState(false);
  const [expandido, setExpandido] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([MENSAJE_BIENVENIDA]);
  const [input, setInput] = useState("");
  const [cargando, setCargando] = useState(false);
  const [estadoCarga, setEstadoCarga] = useState("Analizando y consultando herramientas...");
  const [adjunto, setAdjunto] = useState<AdjuntoPendiente | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [escuchandoVoz, setEscuchandoVoz] = useState(false);
  const [adjuntandoKey, setAdjuntandoKey] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  // Personalizar el saludo de bienvenida si se reconoció al visitante por equipo/IP
  useEffect(() => {
    if (!nombreVisitante) return;
    setMensajes((prev) =>
      prev.map((m) =>
        m.id === "bienvenida"
          ? {
              ...m,
              texto: MENSAJE_BIENVENIDA.texto.replace(
                "¡Hola! Soy **Amiga IA Pro**",
                `¡Hola **${nombreVisitante}**! Soy **Amiga IA Pro**`
              ),
            }
          : m
      )
    );
  }, [nombreVisitante]);

  // Restaurar historial ligero desde localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMensajes(parsed);
        }
      }
    } catch (_) {}
  }, []);

  // Guardar historial ligero (sin blob URLs temporales)
  useEffect(() => {
    try {
      const toSave = mensajes.slice(-24).map((m) => ({
        id: m.id,
        rol: m.rol,
        texto: m.texto,
        adjuntoNombre: m.adjuntoNombre,
        adjuntoTipo: m.adjuntoTipo,
        modelo: m.modelo,
        herramientas: m.herramientas,
        navAccion: m.navAccion,
        documentosEncontrados: m.documentosEncontrados,
        trabajadoresEncontrados: m.trabajadoresEncontrados,
        firmasMejoradas: m.firmasMejoradas,
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (_) {}
  }, [mensajes]);

  useEffect(() => {
    const handleAbrir = () => setAbierto(true);
    window.addEventListener("abrir-chat-asistente", handleAbrir);
    return () => window.removeEventListener("abrir-chat-asistente", handleAbrir);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensajes, cargando]);

  useEffect(() => {
    if (abierto) setTimeout(() => inputRef.current?.focus(), 200);
  }, [abierto]);

  // ─── Ejecutar Navegación Inteligente ────────────────────────────────────────
  const ejecutarNavegacion = useCallback(
    (nav: NavegacionAccion, cerrarSiAlerta = false) => {
      if (nav.destino === "biblioteca_legal") {
        abrirBibliotecaLegal?.();
      } else if (nav.destino === "inicio") {
        irInicio?.();
      } else if (nav.destino === "generar_cuenta_cobro") {
        router.push("/generar-cuenta-cobro");
      } else if (nav.destino === "crear_contrato") {
        router.push("/crear-contrato");
      } else {
        navegarA(nav.loteId, nav.tipoId, nav.periodoId);
      }

      if (nav.alerta) {
        setHighlight({
          tipoId: nav.tipoId || undefined,
          loteId: nav.loteId || undefined,
          grupoNombre: nav.alerta.grupoNombre,
          mensaje: nav.alerta.mensaje,
          tipo: nav.alerta.tipo,
        });
        if (cerrarSiAlerta) setAbierto(false);
      }
    },
    [abrirBibliotecaLegal, irInicio, navegarA, router, setHighlight]
  );

  // ─── Generadores de Archivos desde Acciones de Amiga IA ─────────────────────
  const generarPdfCuenta = async (c: CuentaCobroAccion): Promise<ArchivoPDFGenerado | null> => {
    try {
      const res = await fetch("/api/generar-cuenta-cobro-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(c),
      });
      if (!res.ok) throw new Error("Error generando PDF");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const nombre = `Cuenta_Cobro_${c.nombre.replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ]+/g, "_")}.pdf`;
      return {
        url,
        blob,
        nombre,
        persona: c.nombre,
        cedula: c.cedula,
        valor: c.valor,
        firmaUrl: c.firmaUrl,
        destinoPeriodoId: c.destinoPeriodoId,
        destinoLoteId: c.destinoLoteId,
        destinoTipoId: c.destinoTipoId,
        destinoGrupoId: c.destinoGrupoId,
        destinoGrupoNombre: c.destinoGrupoNombre,
      };
    } catch (e: any) {
      toast.error(`Error generando cuenta para ${c.nombre}: ${e.message}`);
      return null;
    }
  };

  const generarDocxContrato = async (ct: ContratoAccion): Promise<ContratoGenerado | null> => {
    try {
      const res = await fetch("/api/generar-contrato", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ct),
      });
      if (!res.ok) throw new Error("Error generando contrato Word");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const prefijo = ct.tipoContrato === "supervisor" ? "Contrato_Supervisor" : "Contrato_Auxiliar";
      const nombre = `${prefijo}_${ct.nombreContratista.replace(/\s+/g, "_")}.docx`;
      return {
        url,
        nombre,
        contratista: ct.nombreContratista,
        tipo: ct.tipoContrato,
        valorMensual: ct.valorMensualNumero,
      };
    } catch (e: any) {
      toast.error(`Error generando contrato: ${e.message}`);
      return null;
    }
  };

  const generarPdfInforme = async (payload: InformeAuditoriaPayload): Promise<InformeGenerado | null> => {
    try {
      const res = await fetch("/api/generar-informe-auditoria", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Error compilando informe PDF");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const nombre = `Informe_Auditoria_Fundamiga_${payload.fechaGeneracion}.pdf`;
      return {
        url,
        nombre,
        titulo: payload.titulo,
        totalArchivos: payload.resumenGeneral.totalArchivos,
        parejasIncompletas: payload.resumenGeneral.parejasIncompletasTotal,
        saltos: payload.resumenGeneral.saltosConsecutivosTotal,
      };
    } catch (e: any) {
      toast.error(`Error generando informe PDF: ${e.message}`);
      return null;
    }
  };

  // ─── Adjuntar cuenta de cobro generada directo a una pareja del Gestor ──────
  const handleAdjuntarCuentaAGestor = async (msgId: string, idx: number, arch: ArchivoPDFGenerado) => {
    if (!arch.blob || !arch.destinoPeriodoId || !arch.destinoLoteId || !agregarArchivo) {
      toast.error("No se pudo adjuntar automáticamente; descárgalo y súbelo manualmente.");
      return;
    }

    const key = `${msgId}-${idx}`;
    setAdjuntandoKey(key);
    const toastId = toast.loading(`Subiendo "${arch.nombre}" a Cloudinary y adjuntando al Gestor...`);
    try {
      const file = new File([arch.blob], arch.nombre, { type: "application/pdf" });
      const cloudUrl = await subirACloudinary(file);
      await agregarArchivo(
        arch.destinoPeriodoId,
        arch.destinoLoteId,
        arch.destinoTipoId || "DS",
        {
          id: uid(),
          nombre: arch.nombre,
          tipo: "application/pdf",
          url: cloudUrl,
          fechaSubida: new Date().toLocaleDateString("es-CO"),
          tamanioKb: Math.max(1, Math.round(file.size / 1024)),
          grupoId: arch.destinoGrupoId || "grupo_inicial",
          grupoNombre: arch.destinoGrupoNombre || arch.persona,
          grupoOrden: 2,
        }
      );

      setMensajes((prev) =>
        prev.map((m) => {
          if (m.id !== msgId || !m.archivosPdf) return m;
          const updated = m.archivosPdf.map((a, i) => (i === idx ? { ...a, adjuntado: true } : a));
          return { ...m, archivosPdf: updated };
        })
      );
      toast.success("¡Cuenta de cobro adjuntada y pareja completada!", { id: toastId });
    } catch (e: any) {
      toast.error(`Error subiendo al Gestor: ${e.message}`, { id: toastId });
    } finally {
      setAdjuntandoKey(null);
    }
  };

  // ─── Manejo de archivos adjuntos (Click, Drag & Drop, Pegar Ctrl+V) ─────────
  const procesarArchivoAdjunto = async (file: File) => {
    const esPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const esImg = file.type.startsWith("image/");
    if (!esPdf && !esImg) {
      toast.error("Solo puedes adjuntar archivos PDF o imágenes (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      toast.error("El archivo supera el límite de 6 MB.");
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      setAdjunto({
        nombre: file.name || (esImg ? "captura.png" : "documento.pdf"),
        mimeType: file.type || (esPdf ? "application/pdf" : "image/png"),
        base64,
        tamanioKb: Math.max(1, Math.round(file.size / 1024)),
      });
      toast.success(`Adjuntado: ${file.name || "imagen"}`);
    } catch {
      toast.error("No se pudo leer el archivo.");
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await procesarArchivoAdjunto(file);
          break;
        }
      }
    }
  };

  // ─── Dictado por Voz (Web Speech API es-CO) ─────────────────────────────────
  const toggleVoz = () => {
    if (escuchandoVoz) {
      recognitionRef.current?.stop();
      setEscuchandoVoz(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error("Tu navegador no soporta dictado por voz.");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "es-CO";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => setEscuchandoVoz(true);
    rec.onend = () => setEscuchandoVoz(false);
    rec.onerror = () => {
      setEscuchandoVoz(false);
      toast.error("No se pudo captar audio. Verifica el permiso del micrófono.");
    };
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognitionRef.current = rec;
    rec.start();
  };

  // ─── Envío de Mensajes al Motor Agéntico ────────────────────────────────────
  const enviarMensajeTexto = async (textoAEnviar: string) => {
    const texto = textoAEnviar.trim();
    const adjuntoActual = adjunto;
    if ((!texto && !adjuntoActual) || cargando) return;

    const msgUser: Mensaje = {
      id: Date.now().toString(),
      rol: "user",
      texto: texto || `Analiza el archivo adjunto: ${adjuntoActual?.nombre}`,
      adjuntoNombre: adjuntoActual?.nombre,
      adjuntoTipo: adjuntoActual?.mimeType,
    };

    const historialParaApi = mensajes
      .filter((m) => m.id !== "bienvenida")
      .slice(-14)
      .map((m) => ({ rol: m.rol, texto: m.texto }));

    setMensajes((prev) => [...prev, msgUser]);
    setInput("");
    setAdjunto(null);
    setCargando(true);
    setEstadoCarga(
      adjuntoActual
        ? `Leyendo "${adjuntoActual.nombre}" con visión IA...`
        : "Razonando y consultando herramientas en vivo..."
    );

    try {
      const res = await fetch("/api/asistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensaje: texto,
          historial: historialParaApi,
          periodos,
          periodoActivoId,
          vistaActual,
          nombreUsuario: nombreVisitante || null,
          adjunto: adjuntoActual
            ? {
                nombre: adjuntoActual.nombre,
                mimeType: adjuntoActual.mimeType,
                base64: adjuntoActual.base64,
              }
            : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error conectando con Amiga IA");

      const acciones: AccionesRecolectadas | undefined = data.acciones;

      // 1. Ejecutar creaciones en el gestor (períodos o lotes) si las solicitó la IA
      if (acciones?.crearRegistros && acciones.crearRegistros.length > 0) {
        for (const reg of acciones.crearRegistros) {
          if (reg.tipoRegistro === "periodo" && typeof reg.mes === "number" && reg.anio && crearPeriodo) {
            const nuevoP = await crearPeriodo(reg.mes, reg.anio);
            toast.success(`Período ${MESES[nuevoP.mes]} ${nuevoP.anio} listo en el Gestor`);
          } else if (reg.tipoRegistro === "lote" && reg.periodoId && reg.proveedor && crearLote) {
            await crearLote(reg.periodoId, {
              proveedor: reg.proveedor,
              referencia: reg.referencia || "",
              tipoPago: reg.tipoPago || "otro",
            });
            toast.success(`Lote "${reg.proveedor}" creado en el Gestor`);
          }
        }
      }

      // 2. Ejecutar navegación si la IA invocó navegar_y_resaltar
      if (acciones?.navegacion) {
        ejecutarNavegacion(acciones.navegacion, Boolean(acciones.navegacion.alerta));
      }

      // 3. Generar PDFs de Cuentas de Cobro, Contratos DOCX e Informe Auditoría en paralelo
      let archivosPdf: ArchivoPDFGenerado[] = [];
      let contratosDocx: ContratoGenerado[] = [];
      let informePdf: InformeGenerado | undefined = undefined;

      const tareas: Promise<void>[] = [];

      if (acciones?.cuentasCobro && acciones.cuentasCobro.length > 0) {
        setEstadoCarga(`Generando ${acciones.cuentasCobro.length} cuenta(s) de cobro PDF...`);
        tareas.push(
          Promise.all(acciones.cuentasCobro.map(generarPdfCuenta)).then((resList) => {
            archivosPdf = resList.filter((x): x is ArchivoPDFGenerado => x !== null);
          })
        );
      }

      if (acciones?.contratos && acciones.contratos.length > 0) {
        setEstadoCarga(`Generando ${acciones.contratos.length} contrato(s) Word (.docx)...`);
        tareas.push(
          Promise.all(acciones.contratos.map(generarDocxContrato)).then((resList) => {
            contratosDocx = resList.filter((x): x is ContratoGenerado => x !== null);
          })
        );
      }

      if (acciones?.informeAuditoria) {
        setEstadoCarga("Compilando Informe Ejecutivo de Auditoría PDF...");
        tareas.push(
          generarPdfInforme(acciones.informeAuditoria).then((inf) => {
            if (inf) informePdf = inf;
          })
        );
      }

      if (tareas.length > 0) {
        await Promise.all(tareas);
      }

      const msgAssistant: Mensaje = {
        id: `${Date.now()}_pro`,
        rol: "assistant",
        texto: data.mensaje || "Listo.",
        modelo: data.modelo,
        herramientas: acciones?.herramientasUsadas || [],
        navAccion: acciones?.navegacion,
        archivosPdf: archivosPdf.length > 0 ? archivosPdf : undefined,
        contratosDocx: contratosDocx.length > 0 ? contratosDocx : undefined,
        informePdf,
        documentosEncontrados:
          acciones?.documentosEncontrados && acciones.documentosEncontrados.length > 0
            ? acciones.documentosEncontrados.slice(0, 6)
            : undefined,
        trabajadoresEncontrados:
          acciones?.trabajadoresEncontrados && acciones.trabajadoresEncontrados.length > 0
            ? acciones.trabajadoresEncontrados.slice(0, 6)
            : undefined,
        firmasMejoradas:
          acciones?.firmasMejoradas && acciones.firmasMejoradas.length > 0
            ? acciones.firmasMejoradas
            : undefined,
      };

      setMensajes((prev) => [...prev, msgAssistant]);
    } catch (err: any) {
      setMensajes((prev) => [
        ...prev,
        {
          id: `${Date.now()}_err`,
          rol: "assistant",
          texto: `No pude completar esa acción: ${err.message || "Error de conexión"}. Intenta de nuevo en un segundo.`,
        },
      ]);
    } finally {
      setCargando(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      enviarMensajeTexto(input);
    }
  };

  const limpiarChat = () => {
    setMensajes([MENSAJE_BIENVENIDA]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    toast.success("Conversación reiniciada");
  };

  // ─── Botones contextuales "Ir →" en líneas de problema ──────────────────────
  const tipoNavMap: { regex: RegExp; id: string }[] = [
    { regex: /\bds\b|\bdocumento[\s-]?soporte\b/i, id: "DS" },
    { regex: /\bcc[-\s]?11\b/i, id: "CC11" },
    { regex: /\bcc[-\s]?10\b|\baprobaci[oó]n\b/i, id: "CC10" },
    { regex: /\bcc[-\s]?9\b|\bcausaci[oó]n\b/i, id: "CC9" },
    { regex: /\bcc[-\s]?6\b|\begreso\b/i, id: "CC6" },
    { regex: /\bcc[-\s]?1\b/i, id: "CC1" },
    { regex: /\bfv\b|\bfactura\b/i, id: "FV" },
    { regex: /\bnc\b|\bnota\s+cr[eé]dito\b/i, id: "NC" },
    { regex: /\bconciliaci[oó]n\b/i, id: "BANC_CONCIL" },
    { regex: /\bingreso\b/i, id: "ING" },
    { regex: /\btraslado\b|\btd\b/i, id: "TD" },
  ];

  const extraerBotonesDeLinea = (linea: string) => {
    const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const t = norm(linea);
    const botones: { loteId?: string; tipoId?: string; periodoId?: string; label: string }[] = [];

    let tipoEnLinea: string | undefined;
    for (const entry of tipoNavMap) {
      if (entry.regex.test(linea)) {
        tipoEnLinea = entry.id;
        break;
      }
    }

    const todosLotes = periodos.flatMap((p) => p.lotes.map((l) => ({ ...l, periodoId: p.id })));
    const lotesDetectados = todosLotes.filter((lote) => {
      const palabras = norm(lote.proveedor).split(/\s+/).filter((w) => w.length >= 4);
      return palabras.some((p) => t.includes(p));
    });

    if (lotesDetectados.length > 0) {
      for (const lote of lotesDetectados.slice(0, 1)) {
        const tipoDef = tipoEnLinea ? TIPOS_DOCUMENTO.find((td) => td.id === tipoEnLinea) : null;
        botones.push({
          loteId: lote.id,
          tipoId: tipoEnLinea,
          periodoId: lote.periodoId,
          label: tipoDef ? `${lote.proveedor} › ${tipoDef.label}` : lote.proveedor,
        });
      }
    } else if (tipoEnLinea && periodos.length > 0) {
      const tipoDef = TIPOS_DOCUMENTO.find((td) => td.id === tipoEnLinea);
      const pId = periodoActivoId || periodos[periodos.length - 1]?.id;
      if (pId) {
        botones.push({
          tipoId: tipoEnLinea,
          periodoId: pId,
          label: tipoDef?.label || tipoEnLinea,
        });
      }
    }
    return botones;
  };

  // ─── Renderizador de Markdown Completo (Tablas, Títulos, Listas, Inline) ────
  const renderMarkdown = (texto: string, esAssistant = false) => {
    const lines = texto.split("\n");
    const blocks: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 1. Detectar Tabla Markdown
      if (
        line.trim().startsWith("|") &&
        i + 1 < lines.length &&
        /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())
      ) {
        const parseRow = (r: string) =>
          r
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim());

        const headers = parseRow(line);
        i += 2; // saltar header y separador
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(parseRow(lines[i]));
          i++;
        }

        blocks.push(
          <div
            key={`tbl-${i}`}
            style={{
              overflowX: "auto",
              margin: "8px 0",
              borderRadius: 10,
              border: "1px solid #e2e8f0",
              background: "#fff",
            }}
          >
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: "#0f172a", color: "#fff" }}>
                  {headers.map((h, hi) => (
                    <th
                      key={hi}
                      style={{
                        padding: "6px 8px",
                        textAlign: "left",
                        fontWeight: 800,
                        whiteSpace: "nowrap",
                      }}
                      dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(h) }}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr
                    key={ri}
                    style={{
                      background: ri % 2 === 1 ? "#f8fafc" : "#fff",
                      borderTop: "1px solid #e2e8f0",
                    }}
                  >
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        style={{ padding: "5px 8px", color: "#1e293b", verticalAlign: "top" }}
                        dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(cell) }}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // 2. Separador horizontal
      if (/^[-*_]{3,}$/.test(line.trim())) {
        blocks.push(<hr key={`hr-${i}`} style={{ border: "none", borderTop: "1px solid #e2e8f0", margin: "8px 0" }} />);
        i++;
        continue;
      }

      // 3. Encabezados (### / ## / #)
      const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        blocks.push(
          <div
            key={`h-${i}`}
            style={{
              fontWeight: 900,
              fontSize: level === 1 ? 14.5 : level === 2 ? 13.5 : 12.8,
              color: esAssistant ? "#065f46" : "#fff",
              marginTop: i > 0 ? 8 : 0,
              marginBottom: 4,
            }}
            dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(headingMatch[2]) }}
          />
        );
        i++;
        continue;
      }

      // 4. Línea vacía
      if (!line.trim()) {
        blocks.push(<div key={`sp-${i}`} style={{ height: 5 }} />);
        i++;
        continue;
      }

      // 5. Línea de texto normal o viñeta
      const isBullet = /^\s*[-*•]\s+/.test(line);
      const cleanLine = isBullet ? line.replace(/^\s*[-*•]\s+/, "") : line;
      const esLineaProblema =
        esAssistant &&
        /\bfalt[ae]\b|\bincompleto?\b|\bhu[eé]rfan[ao]\b|\bsalto\b|\bgap\b|\brepetid[ao]\b|\bduplicad[ao]\b|\bvencid[ao]\b/i.test(
          line
        );
      const botones = esLineaProblema ? extraerBotonesDeLinea(line) : [];

      blocks.push(
        <div
          key={`ln-${i}`}
          style={{
            display: isBullet ? "flex" : "block",
            gap: isBullet ? 6 : 0,
            paddingLeft: isBullet ? 2 : 0,
            marginBottom: 2,
          }}
        >
          {isBullet && <span style={{ color: esAssistant ? "#10b981" : "#fff", fontWeight: 900 }}>•</span>}
          <span style={{ flex: 1 }}>
            <span dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(cleanLine) }} />
            {botones.map((b, bi) => (
              <button
                key={bi}
                onClick={() => {
                  const textoLimpio = cleanLine.replace(/\*\*/g, "").replace(/\*/g, "").trim();
                  const tipoProblem: "pareja_incompleta" | "consecutivo" | "tipo_faltante" | "general" =
                    /hu[eé]rfan[ao]|pareja|incompleto?/i.test(cleanLine)
                      ? "pareja_incompleta"
                      : /salto|consecutiv|falt[ae]\s+#?\d|gap|\d{4}.*\d{4}/i.test(cleanLine)
                      ? "consecutivo"
                      : /carpeta/i.test(cleanLine)
                      ? "tipo_faltante"
                      : "general";

                  const grupoNombre = b.loteId
                    ? periodos.flatMap((p) => p.lotes).find((l) => l.id === b.loteId)?.proveedor
                    : undefined;

                  setHighlight({
                    tipoId: b.tipoId,
                    loteId: b.loteId,
                    grupoNombre,
                    mensaje: textoLimpio.length > 130 ? textoLimpio.slice(0, 127) + "…" : textoLimpio,
                    tipo: tipoProblem,
                  });
                  navegarA(b.loteId, b.tipoId, b.periodoId);
                  setAbierto(false);
                }}
                title={`Ir a: ${b.label}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  marginLeft: 6,
                  background: "#1a73e8",
                  color: "#fff",
                  border: "none",
                  borderRadius: 7,
                  padding: "1px 7px",
                  fontSize: 10.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  verticalAlign: "middle",
                }}
              >
                <ExternalLink size={9.5} /> Ir →
              </button>
            ))}
          </span>
        </div>
      );
      i++;
    }

    return blocks;
  };

  // Chips dinámicos según contexto actual
  const periodoActivoObj = periodos.find((p) => p.id === periodoActivoId);
  const nombreMesActivo = periodoActivoObj ? `${MESES[periodoActivoObj.mes]} ${periodoActivoObj.anio}` : null;

  const chipsRapidos = [
    {
      label: nombreMesActivo ? `Auditar ${MESES[periodoActivoObj!.mes]}` : "Auditar último mes",
      prompt: nombreMesActivo
        ? `Haz una auditoría completa de ${nombreMesActivo}: consecutivos, saltos, duplicados y parejas incompletas.`
        : "Haz una auditoría completa del período más reciente cargado: consecutivos, saltos y parejas incompletas.",
      icon: <FolderSearch size={12} style={{ color: "#10b981" }} />,
    },
    {
      label: "Continuidad anual",
      prompt: "Revisa la continuidad intermensual de consecutivos de todos los meses cargados y dime si hay saltos entre un mes y otro.",
      icon: <GitCompareArrows size={12} style={{ color: "#f59e0b" }} />,
    },
    {
      label: "Firmas faltantes DS",
      prompt: nombreMesActivo
        ? `Verifica las parejas incompletas de DS en ${nombreMesActivo} contra las firmas en Cloudinary y dime quién tiene firma lista y a quién le falta.`
        : "Verifica cuántas cédulas y firmas digitales tenemos registradas actualmente y si hay DS incompletos sin firma.",
      icon: <ShieldCheck size={12} style={{ color: "#3b82f6" }} />,
    },
    {
      label: "Informe PDF",
      prompt: nombreMesActivo
        ? `Genera el Informe Ejecutivo de Auditoría en PDF de ${nombreMesActivo} incluyendo firmas pendientes.`
        : "Genera el Informe Ejecutivo Maestro de Auditoría en PDF consolidado de los meses cargados.",
      icon: <FileBarChart2 size={12} style={{ color: "#059669" }} />,
    },
    {
      label: "Biblioteca Legal",
      prompt: "Consulta la Biblioteca Legal y dime qué documentos legales tenemos subidos y si alguno está vencido o próximo a vencer.",
      icon: <Scale size={12} style={{ color: "#7c3aed" }} />,
    },
  ];

  return (
    <>
      {/* Botón flotante */}
      <button
        onClick={() => setAbierto(!abierto)}
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 1000,
          width: 62,
          height: 62,
          borderRadius: "50%",
          background: abierto
            ? "linear-gradient(135deg, #10b981 0%, #047857 100%)"
            : "#ffffff",
          border: abierto
            ? "2px solid rgba(255,255,255,0.35)"
            : "2.5px solid #10b981",
          padding: 0,
          overflow: "visible",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 10px 28px rgba(5, 150, 105, 0.42)",
          transition: "transform 0.15s ease",
        }}
        title="Amiga IA Pro — Auditora y Copiloto Contable"
      >
        {abierto ? (
          <X size={24} color="#fff" />
        ) : (
          <>
            <img
              src="/amiga-avatar.webp"
              alt="Amiga IA Fundamiga"
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                objectFit: "cover",
                display: "block",
              }}
            />
            <span
              style={{
                position: "absolute",
                bottom: 2,
                right: 2,
                width: 13,
                height: 13,
                borderRadius: "50%",
                background: "#10b981",
                border: "2px solid #ffffff",
                boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
              }}
            />
          </>
        )}
      </button>

      {/* Panel de chat */}
      <AnimatePresence>
        {abierto && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            onDragOver={(e) => {
              e.preventDefault();
              setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastrando(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) procesarArchivoAdjunto(file);
            }}
            style={{
              position: "fixed",
              bottom: 92,
              right: 24,
              zIndex: 999,
              width: expandido ? 680 : 440,
              maxWidth: "calc(100vw - 32px)",
              height: expandido ? "min(760px, calc(100vh - 115px))" : "min(610px, calc(100vh - 120px))",
              background: "#ffffff",
              borderRadius: 22,
              boxShadow: "0 24px 64px rgba(15, 23, 42, 0.26)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              border: arrastrando ? "2px dashed #10b981" : "1px solid #e2e8f0",
              transition: "width 0.22s ease, height 0.22s ease",
            }}
          >
            {/* Overlay Drag & Drop */}
            {arrastrando && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 50,
                  background: "rgba(16, 185, 129, 0.14)",
                  backdropFilter: "blur(3px)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  pointerEvents: "none",
                }}
              >
                <UploadCloud size={42} color="#059669" />
                <p style={{ margin: 0, fontWeight: 900, fontSize: 15, color: "#065f46" }}>
                  Suelta aquí tu PDF o imagen para analizarla
                </p>
              </div>
            )}

            {/* Header */}
            <div
              style={{
                background: "linear-gradient(135deg, #065f46 0%, #059669 55%, #10b981 100%)",
                padding: "13px 16px",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  background: "#ffffff",
                  borderRadius: "50%",
                  overflow: "hidden",
                  border: "2px solid rgba(255,255,255,0.88)",
                  boxShadow: "0 3px 10px rgba(0,0,0,0.18)",
                  flexShrink: 0,
                }}
              >
                <img
                  src="/amiga-avatar.webp"
                  alt="Amiga IA"
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <p style={{ margin: 0, fontWeight: 900, fontSize: 14.5, color: "#fff" }}>Amiga IA</p>
                  <span
                    style={{
                      background: "rgba(255,255,255,0.25)",
                      color: "#fff",
                      fontSize: 9.5,
                      fontWeight: 900,
                      padding: "2px 7px",
                      borderRadius: 99,
                      letterSpacing: "0.04em",
                    }}
                  >
                    PRO · 14 TOOLS
                  </span>
                </div>
                <p
                  style={{
                    margin: "1px 0 0",
                    fontSize: 11,
                    color: "rgba(255,255,255,0.88)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {vistaActual === "legal"
                    ? "Viendo: Biblioteca Legal"
                    : nombreMesActivo
                    ? `Viendo: ${nombreMesActivo} · ${periodos.length} mes(es) en archivo`
                    : `${periodos.length} período(s) · Visión PDF, Firmas & Auditoría`}
                </p>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                <button
                  onClick={limpiarChat}
                  title="Nueva conversación"
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    border: "none",
                    color: "#fff",
                    cursor: "pointer",
                    padding: 6,
                    borderRadius: 8,
                    display: "flex",
                  }}
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  onClick={() => setExpandido(!expandido)}
                  title={expandido ? "Tamaño compacto" : "Expandir panel"}
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    border: "none",
                    color: "#fff",
                    cursor: "pointer",
                    padding: 6,
                    borderRadius: 8,
                    display: "flex",
                  }}
                >
                  {expandido ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>
                <button
                  onClick={() => setAbierto(false)}
                  title="Cerrar"
                  style={{
                    background: "rgba(255,255,255,0.14)",
                    border: "none",
                    color: "#fff",
                    cursor: "pointer",
                    padding: 6,
                    borderRadius: 8,
                    display: "flex",
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Chips de acciones rápidas */}
            <div
              style={{
                display: "flex",
                gap: 6,
                padding: "8px 12px",
                background: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
                overflowX: "auto",
                whiteSpace: "nowrap",
              }}
            >
              {chipsRapidos.map((chip, idx) => (
                <button
                  key={idx}
                  disabled={cargando}
                  onClick={() => enviarMensajeTexto(chip.prompt)}
                  style={{
                    background: "#fff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 99,
                    padding: "5px 10px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#0f172a",
                    cursor: cargando ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    flexShrink: 0,
                    boxShadow: "0 1px 2px rgba(15,23,42,0.04)",
                  }}
                >
                  {chip.icon} {chip.label}
                </button>
              ))}
            </div>

            {/* Lista de Mensajes */}
            <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 4px" }}>
              {mensajes.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    display: "flex",
                    justifyContent: msg.rol === "user" ? "flex-end" : "flex-start",
                    marginBottom: 14,
                    gap: 8,
                    alignItems: "flex-end",
                  }}
                >
                  {msg.rol === "assistant" && (
                    <div
                      style={{
                        width: 30,
                        height: 30,
                        background: "#ffffff",
                        borderRadius: "50%",
                        overflow: "hidden",
                        border: "1.5px solid #a7f3d0",
                        flexShrink: 0,
                      }}
                    >
                      <img
                        src="/amiga-avatar.webp"
                        alt="Amiga IA"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    </div>
                  )}

                  <div
                    style={{
                      maxWidth: expandido ? "88%" : "86%",
                      background: msg.rol === "user" ? "linear-gradient(135deg, #059669, #10b981)" : "#f8fafc",
                      color: msg.rol === "user" ? "#fff" : "#0f172a",
                      borderRadius: msg.rol === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                      padding: "10px 14px",
                      fontSize: 12.8,
                      lineHeight: 1.52,
                      border: msg.rol === "assistant" ? "1px solid #e2e8f0" : "none",
                      boxShadow: msg.rol === "assistant" ? "0 1px 3px rgba(15,23,42,0.04)" : "0 2px 8px rgba(16,185,129,0.22)",
                    }}
                  >
                    {/* Badge de archivo adjunto en mensaje del usuario */}
                    {msg.adjuntoNombre && (
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          background: "rgba(255,255,255,0.22)",
                          padding: "3px 8px",
                          borderRadius: 8,
                          fontSize: 11,
                          fontWeight: 700,
                          marginBottom: 6,
                        }}
                      >
                        {msg.adjuntoTipo?.startsWith("image/") ? <ImageIcon size={12} /> : <FileText size={12} />}
                        <span>{msg.adjuntoNombre}</span>
                      </div>
                    )}

                    {/* Badges de herramientas ejecutadas por Amiga IA */}
                    {msg.rol === "assistant" && msg.herramientas && msg.herramientas.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 4,
                          marginBottom: 8,
                          paddingBottom: 7,
                          borderBottom: "1px dashed #e2e8f0",
                        }}
                      >
                        {msg.herramientas.map((h, hi) => (
                          <span
                            key={hi}
                            title={h.detalle || h.etiqueta}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              background: "#ecfdf5",
                              border: "1px solid #a7f3d0",
                              color: "#065f46",
                              borderRadius: 99,
                              padding: "2px 8px",
                              fontSize: 10,
                              fontWeight: 800,
                            }}
                          >
                            <Zap size={9.5} />
                            {h.etiqueta}
                            {h.detalle ? ` · ${h.detalle.length > 34 ? h.detalle.slice(0, 32) + "…" : h.detalle}` : ""}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Contenido principal Markdown */}
                    <div>{renderMarkdown(msg.texto, msg.rol === "assistant")}</div>

                    {/* Botón de Navegación Interactiva */}
                    {msg.navAccion && (
                      <button
                        onClick={() => {
                          ejecutarNavegacion(msg.navAccion!, true);
                          setAbierto(false);
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          marginTop: 10,
                          background: "#1a73e8",
                          color: "#fff",
                          borderRadius: 10,
                          padding: "7px 13px",
                          fontSize: 12,
                          fontWeight: 800,
                          border: "none",
                          cursor: "pointer",
                          fontFamily: "inherit",
                          boxShadow: "0 2px 6px rgba(26,115,232,0.3)",
                        }}
                      >
                        <ExternalLink size={13} /> Ir a: {msg.navAccion.label}
                      </button>
                    )}

                    {/* Tarjeta de Informe Ejecutivo de Auditoría PDF */}
                    {msg.informePdf && (
                      <div
                        style={{
                          marginTop: 10,
                          background: "#ffffff",
                          border: "1.5px solid #10b981",
                          borderRadius: 12,
                          padding: "10px 12px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                          <FileBarChart2 size={18} color="#059669" />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 11.5, fontWeight: 900, color: "#0f172a" }}>
                              {msg.informePdf.titulo}
                            </div>
                            <div style={{ fontSize: 10.5, color: "#64748b" }}>
                              {msg.informePdf.totalArchivos} archivos · {msg.informePdf.parejasIncompletas} parejas incompletas · {msg.informePdf.saltos} saltos
                            </div>
                          </div>
                        </div>
                        <a
                          href={msg.informePdf.url}
                          download={msg.informePdf.nombre}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                            background: "linear-gradient(135deg, #059669, #10b981)",
                            color: "#fff",
                            borderRadius: 9,
                            padding: "8px 12px",
                            fontSize: 12,
                            fontWeight: 800,
                            textDecoration: "none",
                          }}
                        >
                          <Download size={14} /> Descargar Informe de Auditoría (PDF)
                        </a>
                      </div>
                    )}

                    {/* Tarjetas de Firmas Mejoradas Automáticamente */}
                    {msg.firmasMejoradas && msg.firmasMejoradas.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                        {msg.firmasMejoradas.map((fm, idx) => (
                          <div
                            key={idx}
                            style={{
                              background: "#fff",
                              border: "1.5px solid #a7f3d0",
                              borderRadius: 12,
                              padding: "10px 12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: 8,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <div>
                                <div style={{ fontSize: 12, fontWeight: 900, color: "#065f46" }}>
                                  ✨ Firma mejorada · {fm.nombre}
                                </div>
                                <div style={{ fontSize: 10, color: "#64748b" }}>
                                  {fm.resumenAjustes} · {fm.width}×{fm.height}px
                                </div>
                              </div>
                              <span
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: 800,
                                  background: "#d1fae5",
                                  color: "#065f46",
                                  padding: "2px 7px",
                                  borderRadius: 99,
                                  flexShrink: 0,
                                }}
                              >
                                Guardada
                              </span>
                            </div>
                            <div
                              style={{
                                width: "100%",
                                height: 84,
                                background: "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 0 0 / 12px 12px",
                                borderRadius: 9,
                                border: "1px solid #cbd5e1",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                padding: 6,
                              }}
                            >
                              <img
                                src={fm.urlNueva}
                                alt={`Firma mejorada de ${fm.nombre}`}
                                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Tarjetas de Cuentas de Cobro PDF */}
                    {msg.archivosPdf && msg.archivosPdf.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                        {msg.archivosPdf.map((arch, idx) => {
                          const puedeAdjuntar = Boolean(arch.destinoPeriodoId && arch.destinoLoteId && arch.blob && agregarArchivo);
                          const isAdjuntando = adjuntandoKey === `${msg.id}-${idx}`;
                          return (
                            <div
                              key={idx}
                              style={{
                                background: "#fff",
                                border: "1px solid #a7f3d0",
                                borderRadius: 11,
                                padding: "8px 10px",
                                display: "flex",
                                flexDirection: "column",
                                gap: 6,
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 800, fontSize: 12, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                    {arch.persona}
                                  </div>
                                  <div style={{ fontSize: 10.5, color: "#64748b" }}>
                                    C.C. {arch.cedula} · ${arch.valor.toLocaleString("es-CO")}
                                  </div>
                                </div>
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    padding: "2px 7px",
                                    borderRadius: 99,
                                    background: arch.firmaUrl ? "#d1fae5" : "#fef3c7",
                                    color: arch.firmaUrl ? "#065f46" : "#92400e",
                                    flexShrink: 0,
                                  }}
                                >
                                  {arch.firmaUrl ? "Con firma" : "Sin firma"}
                                </span>
                              </div>
                              <div style={{ display: "flex", gap: 6 }}>
                                <a
                                  href={arch.url}
                                  download={arch.nombre}
                                  style={{
                                    flex: 1,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 5,
                                    background: "#10b981",
                                    color: "#fff",
                                    borderRadius: 8,
                                    padding: "6px 10px",
                                    fontSize: 11.5,
                                    fontWeight: 800,
                                    textDecoration: "none",
                                  }}
                                >
                                  <Download size={13} /> Descargar PDF
                                </a>
                                {arch.firmaUrl && !cargando && (
                                  <button
                                    type="button"
                                    title="Si no te gustó cómo salió la firma, Amiga IA le quita el fondo, la mejora y regenera la cuenta de cobro"
                                    onClick={() =>
                                      enviarMensajeTexto(
                                        `No me gustó cómo salió la firma de ${arch.persona} en esta cuenta de cobro. Mejórala quitándole el fondo, pásala a blanco y negro nítida y vuélveme a generar la cuenta de cobro por $${arch.valor.toLocaleString("es-CO")}.`
                                      )
                                    }
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      gap: 4,
                                      background: "#f0fdf4",
                                      color: "#047857",
                                      border: "1px solid #a7f3d0",
                                      borderRadius: 8,
                                      padding: "6px 9px",
                                      fontSize: 11,
                                      fontWeight: 800,
                                      cursor: "pointer",
                                      fontFamily: "inherit",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <Sparkles size={12} /> Mejorar firma
                                  </button>
                                )}
                                {puedeAdjuntar && (
                                  <button
                                    disabled={arch.adjuntado || isAdjuntando}
                                    onClick={() => handleAdjuntarCuentaAGestor(msg.id, idx, arch)}
                                    style={{
                                      flex: 1,
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      gap: 5,
                                      background: arch.adjuntado ? "#d1fae5" : "#1a73e8",
                                      color: arch.adjuntado ? "#065f46" : "#fff",
                                      border: "none",
                                      borderRadius: 8,
                                      padding: "6px 10px",
                                      fontSize: 11,
                                      fontWeight: 800,
                                      cursor: arch.adjuntado || isAdjuntando ? "default" : "pointer",
                                      fontFamily: "inherit",
                                    }}
                                  >
                                    {arch.adjuntado ? (
                                      <>
                                        <CheckCircle2 size={13} /> Pareja completada
                                      </>
                                    ) : isAdjuntando ? (
                                      <>
                                        <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> Subiendo...
                                      </>
                                    ) : (
                                      <>
                                        <UploadCloud size={13} /> Adjuntar a pareja
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Tarjetas de Contratos Word (.docx) */}
                    {msg.contratosDocx && msg.contratosDocx.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                        {msg.contratosDocx.map((ct, idx) => (
                          <a
                            key={idx}
                            href={ct.url}
                            download={ct.nombre}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                              background: "linear-gradient(135deg, #7c3aed, #6d28d9)",
                              color: "#fff",
                              borderRadius: 10,
                              padding: "9px 12px",
                              fontSize: 12,
                              fontWeight: 800,
                              textDecoration: "none",
                            }}
                          >
                            <span style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              <FileSignature size={15} style={{ flexShrink: 0 }} />
                              Contrato {ct.tipo === "supervisor" ? "Supervisor" : "Auxiliar"} · {ct.contratista}
                            </span>
                            <span style={{ fontSize: 10, background: "rgba(255,255,255,0.22)", padding: "2px 7px", borderRadius: 6, flexShrink: 0 }}>
                              .DOCX
                            </span>
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Tarjetas de Trabajadores / Cédulas / Firmas */}
                    {msg.trabajadoresEncontrados && msg.trabajadoresEncontrados.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                        {msg.trabajadoresEncontrados.map((t, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              background: "#fff",
                              border: "1px solid #e2e8f0",
                              borderRadius: 10,
                              padding: "7px 10px",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 800, fontSize: 12, color: "#0f172a" }}>{t.nombre}</div>
                              <div style={{ fontSize: 10.5, color: "#64748b" }}>
                                C.C. {t.cedula} {t.cargo ? `· ${t.cargo}` : ""}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                              {t.firmaUrl ? (
                                <a
                                  href={t.firmaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Ver firma registrada en Cloudinary"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                    background: "#ecfdf5",
                                    border: "1px solid #a7f3d0",
                                    color: "#065f46",
                                    borderRadius: 8,
                                    padding: "3px 7px",
                                    fontSize: 10,
                                    fontWeight: 800,
                                    textDecoration: "none",
                                  }}
                                >
                                  <CheckCircle2 size={11} /> Ver firma
                                </a>
                              ) : (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    background: "#fef3c7",
                                    color: "#92400e",
                                    borderRadius: 8,
                                    padding: "3px 7px",
                                    fontSize: 10,
                                    fontWeight: 800,
                                  }}
                                >
                                  <AlertTriangle size={11} /> Sin firma
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Tarjetas de Documentos Encontrados */}
                    {msg.documentosEncontrados && msg.documentosEncontrados.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 10 }}>
                        {msg.documentosEncontrados.map((d, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              background: "#fff",
                              border: "1px solid #e2e8f0",
                              borderRadius: 9,
                              padding: "6px 9px",
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 11.5, fontWeight: 800, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {d.nombre}
                              </div>
                              <div style={{ fontSize: 10, color: "#64748b" }}>
                                {d.periodoNombre} › {d.tipoLabel}
                                {d.parejaCompleta === false ? " · ⚠️ Pareja incompleta" : ""}
                              </div>
                            </div>
                            <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                              {d.url && (
                                <a
                                  href={d.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    background: "#f1f5f9",
                                    color: "#0f172a",
                                    borderRadius: 7,
                                    padding: "4px 7px",
                                    fontSize: 10,
                                    fontWeight: 800,
                                    textDecoration: "none",
                                  }}
                                >
                                  Abrir
                                </a>
                              )}
                              <button
                                onClick={() => {
                                  navegarA(d.loteId, d.tipoId, d.periodoId);
                                  setAbierto(false);
                                }}
                                style={{
                                  background: "#1a73e8",
                                  color: "#fff",
                                  border: "none",
                                  borderRadius: 7,
                                  padding: "4px 7px",
                                  fontSize: 10,
                                  fontWeight: 800,
                                  cursor: "pointer",
                                  fontFamily: "inherit",
                                }}
                              >
                                Ir →
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {msg.rol === "user" && (
                    <div
                      style={{
                        width: 28,
                        height: 28,
                        background: "#dbeafe",
                        borderRadius: "50%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <User size={14} style={{ color: "#2563eb" }} />
                    </div>
                  )}
                </div>
              ))}

              {cargando && (
                <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "flex-end" }}>
                  <div
                    style={{
                      width: 30,
                      height: 30,
                      background: "#ffffff",
                      borderRadius: "50%",
                      overflow: "hidden",
                      border: "1.5px solid #a7f3d0",
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src="/amiga-avatar.webp"
                      alt="Amiga IA"
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  </div>
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: "16px 16px 16px 4px",
                      padding: "10px 14px",
                      display: "flex",
                      gap: 7,
                      alignItems: "center",
                    }}
                  >
                    <Loader2 size={14} style={{ color: "#10b981", animation: "spin 1s linear infinite" }} />
                    <span style={{ fontSize: 12, color: "#475569", fontWeight: 600 }}>{estadoCarga}</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Preview de adjunto pendiente */}
            {adjunto && (
              <div
                style={{
                  margin: "0 14px 6px",
                  padding: "7px 10px",
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  borderRadius: 10,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  {adjunto.mimeType.startsWith("image/") ? (
                    <ImageIcon size={15} color="#059669" />
                  ) : (
                    <FileText size={15} color="#059669" />
                  )}
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: "#065f46", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {adjunto.nombre} ({adjunto.tamanioKb} KB)
                  </span>
                </div>
                <button
                  onClick={() => setAdjunto(null)}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "#047857", padding: 2 }}
                  title="Quitar adjunto"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Barra de Entrada */}
            <div
              style={{
                padding: "10px 12px 12px",
                borderTop: "1px solid #e2e8f0",
                background: "#fff",
                display: "flex",
                gap: 6,
                alignItems: "flex-end",
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) procesarArchivoAdjunto(f);
                  e.target.value = "";
                }}
              />

              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={cargando}
                title="Adjuntar PDF o imagen (también puedes arrastrar o pegar con Ctrl+V)"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "#f1f5f9",
                  border: "1px solid #e2e8f0",
                  cursor: cargando ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#475569",
                  flexShrink: 0,
                }}
              >
                <Paperclip size={16} />
              </button>

              <button
                onClick={toggleVoz}
                disabled={cargando}
                title={escuchandoVoz ? "Detener dictado" : "Dictar por voz"}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: escuchandoVoz ? "#fee2e2" : "#f1f5f9",
                  border: escuchandoVoz ? "1px solid #f87171" : "1px solid #e2e8f0",
                  cursor: cargando ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: escuchandoVoz ? "#dc2626" : "#475569",
                  flexShrink: 0,
                }}
              >
                {escuchandoVoz ? <MicOff size={16} /> : <Mic size={16} />}
              </button>

              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Pregúntale a Amiga IA, adjunta un PDF/foto o pide un informe..."
                rows={1}
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  border: "1.5px solid #e2e8f0",
                  borderRadius: 12,
                  fontSize: 12.8,
                  fontFamily: "inherit",
                  outline: "none",
                  resize: "none",
                  lineHeight: 1.4,
                  maxHeight: 110,
                  overflowY: "auto",
                }}
              />

              <button
                onClick={() => enviarMensajeTexto(input)}
                disabled={(!input.trim() && !adjunto) || cargando}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: "50%",
                  background: (input.trim() || adjunto) && !cargando ? "linear-gradient(135deg, #059669, #10b981)" : "#e2e8f0",
                  border: "none",
                  cursor: (input.trim() || adjunto) && !cargando ? "pointer" : "not-allowed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  transition: "background 0.2s",
                }}
              >
                <Send size={16} color={(input.trim() || adjunto) && !cargando ? "#fff" : "#94a3b8"} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </>
  );
}
