"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { ArrowLeft, FileText, UploadCloud, FileDown, Loader2, Search, UserPlus, PenTool, X, Users, Trash2, Edit2, Check, Image as ImageIcon, Link as LinkIcon, Eye, Clipboard, Wand2 } from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { EditorFirma } from "@/components/firmas/EditorFirma";

interface Proveedor {
  id?: string;
  nombre: string;
  cedula: string;
}

interface FirmaEntry {
  nombre: string;
  url: string;
  publicId?: string;
  folder?: string;
}

export default function GenerarCuentaCobroPage() {
  const [nombre, setNombre] = useState("");
  const [nit, setNit] = useState("");
  const [concepto, setConcepto] = useState("Honorarios / Servicios");
  const [valor, setValor] = useState("");
  const [fecha, setFecha] = useState("");
  const [firma, setFirma] = useState<File | null>(null);
  const [firmaUrl, setFirmaUrl] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  // Autocompletado Proveedores
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [firmasCloud, setFirmasCloud] = useState<FirmaEntry[]>([]);
  const [sugerencias, setSugerencias] = useState<Proveedor[]>([]);
  const [mostrarSugerencias, setMostrarSugerencias] = useState(false);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Autocompletado Firmas (Manual)
  const [busquedaFirma, setBusquedaFirma] = useState("");
  const [sugerenciasFirma, setSugerenciasFirma] = useState<FirmaEntry[]>([]);
  const [mostrarSugerenciasFirma, setMostrarSugerenciasFirma] = useState(false);
  const wrapperFirmaRef = useRef<HTMLDivElement>(null);

  // Modales
  const [modalFirma, setModalFirma] = useState(false);
  const [modalProveedor, setModalProveedor] = useState(false);
  const [modalLista, setModalLista] = useState(false);
  const [modalGestionFirmas, setModalGestionFirmas] = useState(false);
  const [firmaVistaPrevia, setFirmaVistaPrevia] = useState<FirmaEntry | null>(null);
  
  const [nuevoFirmaNombre, setNuevoFirmaNombre] = useState("");
  const [nuevoFirmaArchivo, setNuevoFirmaArchivo] = useState<File | null>(null);
  const [nuevoFirmaPreview, setNuevoFirmaPreview] = useState<string | null>(null);
  const [reemplazandoPublicId, setReemplazandoPublicId] = useState<string | null>(null);
  const [reemplazandoUrlActual, setReemplazandoUrlActual] = useState<string | null>(null);
  const [cargandoFirmaExistente, setCargandoFirmaExistente] = useState(false);
  const [subiendoFirma, setSubiendoFirma] = useState(false);
  const [arrastrandoFirma, setArrastrandoFirma] = useState(false);
  const [filtroGestionFirmas, setFiltroGestionFirmas] = useState("");
  
  const [nuevoProvNombre, setNuevoProvNombre] = useState("");
  const [nuevoProvCedula, setNuevoProvCedula] = useState("");
  const [guardandoProv, setGuardandoProv] = useState(false);

  // Editor Profesional de Firmas (Recorte + Nitidez + B/N + Quitar Fondo)
  const [modalEditorFirma, setModalEditorFirma] = useState(false);
  const [upImg, setUpImg] = useState<string | null>(null);
  const [originalFileName, setOriginalFileName] = useState("");
  const [editorDestino, setEditorDestino] = useState<"modal_nube" | "form_directo">("modal_nube");
  const [firmaFormPreview, setFirmaFormPreview] = useState<string | null>(null);

  // Edición y Eliminación en Lista
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editCedula, setEditCedula] = useState("");
  const [procesandoAccion, setProcesandoAccion] = useState(false);

  // Vincular Firma en Lista
  const [vinculandoId, setVinculandoId] = useState<string | null>(null);
  const [busquedaVincular, setBusquedaVincular] = useState("");
  const [sugerenciasVincular, setSugerenciasVincular] = useState<FirmaEntry[]>([]);
  const [mostrarSugerenciasVincular, setMostrarSugerenciasVincular] = useState(false);
  const wrapperVincularRef = useRef<HTMLDivElement>(null);

  // Cargar datos
  const cargarDatos = async (forceRefreshFirmas = false) => {
    setCargandoDatos(true);
    try {
      const urlFirmas = forceRefreshFirmas
        ? `/api/listar-firmas?refresh=true&t=${Date.now()}`
        : "/api/listar-firmas";
      const [resProv, resFirmas] = await Promise.all([
        fetch("/api/listar-proveedores", { cache: "no-store" }),
        fetch(urlFirmas, { cache: "no-store" }),
      ]);
      let provs: Proveedor[] = [];
      let firmas: FirmaEntry[] = [];
      if (resProv.ok) { const data = await resProv.json(); provs = data.proveedores || []; }
      if (resFirmas.ok) { const data = await resFirmas.json(); firmas = data.firmas || []; setFirmasCloud(firmas); }
      const nombresExcel = new Set(provs.map((p) => p.nombre.toLowerCase()));
      for (const f of firmas) {
        if (!nombresExcel.has(f.nombre.toLowerCase())) {
          provs.push({ id: undefined, nombre: f.nombre, cedula: "" });
        }
      }
      provs.sort((a, b) => a.nombre.localeCompare(b.nombre));
      setProveedores(provs);
    } catch (err) { console.error("Error cargando datos:", err); }
    finally { setCargandoDatos(false); }
  };

  useEffect(() => { cargarDatos(); }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setMostrarSugerencias(false);
      if (wrapperFirmaRef.current && !wrapperFirmaRef.current.contains(e.target as Node)) setMostrarSugerenciasFirma(false);
      if (wrapperVincularRef.current && !wrapperVincularRef.current.contains(e.target as Node)) setMostrarSugerenciasVincular(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleNombreChange = (val: string) => {
    setNombre(val); setFirmaUrl(null); setFirma(null); setFirmaFormPreview(null); setBusquedaFirma("");
    if (val.length >= 1) {
      const filtradas = proveedores.filter((p) => p.nombre.toLowerCase().includes(val.toLowerCase()));
      setSugerencias(filtradas); setMostrarSugerencias(filtradas.length > 0);
    } else { setSugerencias([]); setMostrarSugerencias(false); }
  };

  const handleBusquedaFirmaChange = (val: string) => {
    setBusquedaFirma(val);
    if (val.length >= 1) {
      const filtradas = firmasCloud.filter(f => normalizeString(f.nombre).includes(normalizeString(val)));
      setSugerenciasFirma(filtradas);
      setMostrarSugerenciasFirma(filtradas.length > 0);
    } else {
      setSugerenciasFirma([]);
      setMostrarSugerenciasFirma(false);
    }
  };

  const handleBusquedaVincularChange = (val: string) => {
    setBusquedaVincular(val);
    if (val.length >= 1) {
      const filtradas = firmasCloud.filter(f => normalizeString(f.nombre).includes(normalizeString(val)));
      setSugerenciasVincular(filtradas);
      setMostrarSugerenciasVincular(filtradas.length > 0);
    } else {
      setSugerenciasVincular([]);
      setMostrarSugerenciasVincular(false);
    }
  };

  const seleccionarFirmaManual = (firmaObj: FirmaEntry) => {
    setFirmaUrl(firmaObj.url);
    setFirma(null);
    setFirmaFormPreview(null);
    setBusquedaFirma("");
    setMostrarSugerenciasFirma(false);
    toast.success("Firma asignada manualmente.");
  };

  const normalizeString = (s: string) => {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\bjhon\b/g, "john");
  };

  const seleccionarProveedor = (prov: Proveedor) => {
    setNombre(prov.nombre); setNit(prov.cedula); setMostrarSugerencias(false); setFirma(null); setFirmaFormPreview(null);
    const nombreNorm = normalizeString(prov.nombre);
    const firmaEncontrada = firmasCloud.find((f) => {
      const fNameNorm = normalizeString(f.nombre);
      if (fNameNorm.includes(nombreNorm) || nombreNorm.includes(fNameNorm)) return true;
      const fWords = fNameNorm.split(" ").filter(Boolean);
      if (fWords.length > 0 && fWords.every(w => nombreNorm.includes(w))) return true;
      const pWords = nombreNorm.split(" ").filter(Boolean);
      return pWords.length > 0 && pWords.every(w => fNameNorm.includes(w));
    });
    if (firmaEncontrada) { setFirmaUrl(firmaEncontrada.url); toast.success("¡Nombre, cédula y firma autocompletados!"); }
    else { setFirmaUrl(null); toast.success("Nombre y cédula autocompletados."); }
  };

  // --- Editor Profesional de Firmas + Pegado Portapapeles (Ctrl+V) ---
  const abrirEditorConArchivo = useCallback(
    (file: File, destino: "modal_nube" | "form_directo" = "modal_nube") => {
      if (!file.type.startsWith("image/")) {
        toast.error("Solo se admiten imágenes (PNG, JPG, WebP).");
        return;
      }
      setEditorDestino(destino);
      setOriginalFileName(file.name || "firma_pegada.png");
      const reader = new FileReader();
      reader.onload = () => {
        setUpImg(reader.result?.toString() || "");
        setModalEditorFirma(true);
      };
      reader.readAsDataURL(file);
    },
    []
  );

  const onSelectFileParaRecorte = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      abrirEditorConArchivo(e.target.files[0], "modal_nube");
      e.target.value = "";
    }
  };

  const pegarImagenPortapapeles = async (destino: "modal_nube" | "form_directo" = "modal_nube") => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        toast.info("Presiona Ctrl+V directamente para pegar la imagen copiada.");
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.includes("png") ? "png" : "jpg";
          const file = new File([blob], `firma_pegada.${ext}`, { type: imgType });
          abrirEditorConArchivo(file, destino);
          toast.success("Imagen pegada desde el portapapeles.");
          return;
        }
      }
      toast.error("No hay ninguna imagen copiada en el portapapeles.");
    } catch {
      toast.info("Permite el portapapeles o presiona Ctrl+V directamente en esta ventana.");
    }
  };

  // Escuchar Ctrl+V automáticamente (en el modal Subir/Reemplazar Firma o en el formulario principal)
  useEffect(() => {
    if (modalEditorFirma) return;
    const handlePasteWindow = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const destino = modalFirma ? "modal_nube" : "form_directo";
            abrirEditorConArchivo(file, destino);
            toast.success("Imagen pegada con Ctrl+V.");
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePasteWindow);
    return () => window.removeEventListener("paste", handlePasteWindow);
  }, [modalFirma, modalEditorFirma, abrirEditorConArchivo]);

  const handleEditorComplete = (file: File, previewDataUrl: string) => {
    if (editorDestino === "modal_nube") {
      setNuevoFirmaArchivo(file);
      setNuevoFirmaPreview(previewDataUrl);
    } else {
      setFirma(file);
      setFirmaUrl(null);
      setFirmaFormPreview(previewDataUrl);
    }
    setModalEditorFirma(false);
    toast.success("Firma recortada y mejorada lista.");
  };

  const handleCancelarEditor = () => {
    setModalEditorFirma(false);
  };
  // -----------------------------

  const handleSubirFirma = async () => {
    if (!nuevoFirmaNombre || !nuevoFirmaArchivo) { toast.error("Nombre y archivo son obligatorios."); return; }
    setSubiendoFirma(true);
    try {
      // Si el usuario escribió un nombre que ya existe en la nube (aunque no haya venido de Reemplazar),
      // enviamos su publicId original para sobrescribir/limpiar sin crear duplicados.
      let pidOriginal = reemplazandoPublicId;
      if (!pidOriginal) {
        const nomNorm = normalizeString(nuevoFirmaNombre.trim());
        const existente = firmasCloud.find((f) => normalizeString(f.nombre) === nomNorm);
        if (existente?.publicId) pidOriginal = existente.publicId;
      }

      const fd = new FormData();
      fd.append("nombre", nuevoFirmaNombre.trim());
      fd.append("firma", nuevoFirmaArchivo);
      if (pidOriginal) fd.append("publicIdOriginal", pidOriginal);

      const res = await fetch("/api/subir-firma", { method: "POST", body: fd });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      const data = await res.json();
      toast.success(
        pidOriginal
          ? `Firma de "${data.nombre}" reemplazada exitosamente.`
          : `Firma de "${data.nombre}" subida exitosamente.`
      );

      // Si la persona reemplazada ya estaba seleccionada en el formulario principal, actualizar su firma al instante
      if (nombre && normalizeString(nombre).includes(normalizeString(data.nombre)) || (nombre && normalizeString(data.nombre).includes(normalizeString(nombre)))) {
        setFirmaUrl(data.url);
        setFirma(null);
        setFirmaFormPreview(null);
      }

      setModalFirma(false);
      setNuevoFirmaNombre("");
      setNuevoFirmaArchivo(null);
      setNuevoFirmaPreview(null);
      setReemplazandoPublicId(null);
      setReemplazandoUrlActual(null);
      setUpImg(null);
      await cargarDatos(true);
    } catch (err: any) { toast.error(err.message); }
    finally { setSubiendoFirma(false); }
  };

  const handleEliminarFirmaCloud = async (firmaObj: FirmaEntry) => {
    if (!window.confirm(`¿Seguro que deseas eliminar permanentemente la firma de "${firmaObj.nombre}" de la nube?`)) return;
    setProcesandoAccion(true);
    try {
      const qs = new URLSearchParams({ nombre: firmaObj.nombre });
      if (firmaObj.publicId) qs.set("publicId", firmaObj.publicId);
      const res = await fetch(`/api/borrar-firma?${qs.toString()}`, { method: "DELETE" });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      if (firmaUrl && firmaUrl.includes(firmaObj.url.split("?")[0])) {
        setFirmaUrl(null);
      }
      toast.success("Firma eliminada definitivamente de la nube.");
      await cargarDatos(true);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProcesandoAccion(false);
    }
  };

  const handleVincularFirma = async (nombrePersona: string, firmaObj: FirmaEntry) => {
    setProcesandoAccion(true);
    setVinculandoId(null);
    try {
      const res = await fetch("/api/vincular-firma", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombrePersona, urlFirma: firmaObj.url })
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      toast.success(`Firma vinculada a ${nombrePersona} exitosamente.`);
      await cargarDatos(true);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProcesandoAccion(false);
    }
  };

  const handleReemplazarFirma = (firmaObj: FirmaEntry) => {
    setModalGestionFirmas(false);
    setNuevoFirmaNombre(firmaObj.nombre);
    setReemplazandoPublicId(firmaObj.publicId || null);
    setReemplazandoUrlActual(firmaObj.url);
    setNuevoFirmaArchivo(null);
    setNuevoFirmaPreview(null);
    setUpImg(null);
    setModalFirma(true);
  };

  // Cargar la firma actual desde la nube (vía proxy seguro sin problemas CORS) directamente en el EditorFirma
  const handleEditarFirmaExistente = async (firmaObj: { nombre: string; url: string; publicId?: string | null }) => {
    setCargandoFirmaExistente(true);
    const toastId = toast.loading(`Cargando firma actual de "${firmaObj.nombre}" en el editor...`);
    try {
      const cleanUrl = firmaObj.url.split("?")[0];
      const res = await fetch(`/api/proxy-firma?url=${encodeURIComponent(cleanUrl)}`, { cache: "no-store" });
      if (!res.ok) throw new Error("No se pudo descargar la firma actual para editarla");
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      setModalGestionFirmas(false);
      setFirmaVistaPrevia(null);
      setNuevoFirmaNombre(firmaObj.nombre);
      setReemplazandoPublicId(firmaObj.publicId || null);
      setReemplazandoUrlActual(firmaObj.url);
      setOriginalFileName(`${firmaObj.nombre.replace(/\s+/g, "_")}.png`);
      setEditorDestino("modal_nube");
      setUpImg(dataUrl);
      setModalFirma(true);
      setModalEditorFirma(true);
      toast.success("Firma lista para recortar, limpiar fondo o dar nitidez.", { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Error abriendo la firma en el editor", { id: toastId });
    } finally {
      setCargandoFirmaExistente(false);
    }
  };

  const handleAgregarProveedor = async () => {
    if (!nuevoProvNombre || !nuevoProvCedula) { toast.error("Nombre y cédula son obligatorios."); return; }
    setGuardandoProv(true);
    try {
      const res = await fetch("/api/agregar-proveedor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nuevoProvNombre, cedula: nuevoProvCedula }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      const data = await res.json();
      toast.success(`"${data.nombre}" agregado con cédula ${data.cedula}.`);
      setModalProveedor(false); setNuevoProvNombre(""); setNuevoProvCedula("");
      await cargarDatos();
    } catch (err: any) { toast.error(err.message); }
    finally { setGuardandoProv(false); }
  };

  const handleEliminarProveedor = async (id: string, nombre: string) => {
    if (!window.confirm(`¿Estás seguro de que deseas eliminar permanentemente a "${nombre}" de la base de datos?`)) return;
    setProcesandoAccion(true);
    try {
      const res = await fetch(`/api/eliminar-proveedor?id=${id}`, { method: "DELETE" });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      toast.success("Persona eliminada correctamente.");
      await cargarDatos();
    } catch (err: any) { toast.error(err.message); }
    finally { setProcesandoAccion(false); }
  };

  const guardarEdicionProveedor = async () => {
    if (!editNombre || !editCedula || !editandoId) { toast.error("Nombre y cédula son obligatorios."); return; }
    setProcesandoAccion(true);
    try {
      const res = await fetch("/api/editar-proveedor", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editandoId, nombre: editNombre, cedula: editCedula }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      toast.success("Persona actualizada correctamente.");
      setEditandoId(null);
      await cargarDatos();
    } catch (err: any) { toast.error(err.message); }
    finally { setProcesandoAccion(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre || !nit || !valor || !fecha) { toast.error("Por favor completa los campos obligatorios."); return; }
    setCargando(true);
    try {
      const formData = new FormData();
      formData.append("nombre", nombre); formData.append("nit", nit);
      formData.append("concepto", concepto); formData.append("valor", valor);
      formData.append("fecha", fecha);
      if (firma) formData.append("firma", firma);
      if (firmaUrl) formData.append("firmaUrl", firmaUrl);
      const res = await fetch("/api/generar-cuenta-cobro-manual", { method: "POST", body: formData });
      if (!res.ok) { const errorData = await res.json(); throw new Error(errorData.error || "Error generando la cuenta de cobro"); }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `Cuenta_Cobro_${nombre.replace(/[^a-zA-Z0-9]/g, "_")}.pdf`;
      document.body.appendChild(a); a.click(); window.URL.revokeObjectURL(url); a.remove();
      toast.success("Cuenta de cobro generada exitosamente.");
    } catch (error: any) { toast.error(error.message); }
    finally { setCargando(false); }
  };

  const modalOverlay: React.CSSProperties = {
    position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", backdropFilter: "blur(6px)",
    display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
  };
  const modalBox: React.CSSProperties = {
    background: "#fff", borderRadius: 24, padding: 32, width: "100%", maxWidth: 440,
    boxShadow: "0 20px 60px rgba(0,0,0,0.15)", position: "relative",
    maxHeight: "90vh", display: "flex", flexDirection: "column"
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc" }}>
      <nav style={{ background: "rgba(255,255,255,0.8)", backdropFilter: "blur(12px)", borderBottom: "1px solid rgba(241,245,249,0.8)", padding: "14px 24px", display: "flex", alignItems: "center", position: "sticky", top: 0, zIndex: 20 }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, color: "#64748b", textDecoration: "none", fontWeight: 700, fontSize: 14 }}>
          <ArrowLeft size={18} /> Volver a Inicio
        </Link>
      </nav>

      <main style={{ maxWidth: 600, margin: "0 auto", padding: "40px 20px" }}>
        <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
            <div style={{ width: 48, height: 48, background: "#dbeafe", borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <FileText size={24} style={{ color: "#3b82f6" }} />
            </div>
            <div style={{ flex: 1 }}>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: "#0f172a" }}>Generar Cuenta de Cobro</h1>
              <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>Ingresa los datos manualmente para crear el PDF</p>
            </div>
          </div>

          {/* BOTONES DE GESTIÓN */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20 }}>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setModalLista(true)} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 16px", background: "#f8fafc", border: "1.5px solid #e2e8f0", borderRadius: 14, color: "#475569", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", transition: "all 0.2s" }}>
                <Users size={16} /> Ver Registrados
              </button>
              <button onClick={() => setModalProveedor(true)} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 16px", background: "#f0fdf4", border: "1.5px solid #bbf7d0", borderRadius: 14, color: "#15803d", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", transition: "all 0.2s" }}>
                <UserPlus size={16} /> Agregar Persona
              </button>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => { setFiltroGestionFirmas(""); setModalGestionFirmas(true); }} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 16px", background: "#fef2f2", border: "1.5px solid #fecaca", borderRadius: 14, color: "#dc2626", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", transition: "all 0.2s" }}>
                <ImageIcon size={16} /> Gestionar Firmas
              </button>
              <button onClick={() => { setNuevoFirmaNombre(""); setNuevoFirmaArchivo(null); setNuevoFirmaPreview(null); setReemplazandoPublicId(null); setReemplazandoUrlActual(null); setUpImg(null); setModalFirma(true); }} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 16px", background: "#eff6ff", border: "1.5px solid #bfdbfe", borderRadius: 14, color: "#1d4ed8", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", transition: "all 0.2s" }}>
                <PenTool size={16} /> Subir Firma
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} style={{ background: "#fff", padding: 28, borderRadius: 24, boxShadow: "0 10px 40px rgba(0,0,0,0.03)", border: "1px solid #f1f5f9", display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
              {/* NOMBRE CON AUTOCOMPLETADO */}
              <div style={{ display: "flex", flexDirection: "column", gap: 6, position: "relative" }} ref={wrapperRef}>
                <label style={{ fontSize: 13, fontWeight: 700, color: "#475569", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  Nombre *
                  {cargandoDatos && <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: "normal" }}>Cargando...</span>}
                </label>
                <div style={{ position: "relative" }}>
                  <input type="text" required value={nombre} onChange={(e) => handleNombreChange(e.target.value)}
                    onFocus={() => { if (nombre.length >= 1 && sugerencias.length > 0) setMostrarSugerencias(true); }}
                    placeholder="Escribe para buscar..." style={{ ...inputStyle, paddingRight: 36, width: "100%", boxSizing: "border-box" as const }} />
                  <Search size={16} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", color: "#94a3b8", pointerEvents: "none" }} />
                </div>
                {mostrarSugerencias && (
                  <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#fff", border: "1.5px solid #e2e8f0", borderRadius: 12, marginTop: 4, maxHeight: 200, overflowY: "auto" as const, zIndex: 50, boxShadow: "0 8px 24px rgba(0,0,0,0.1)" }}>
                    {sugerencias.map((s, i) => {
                      const nombreNorm = normalizeString(s.nombre);
                      const tieneFirma = firmasCloud.some((f) => {
                        const fNorm = normalizeString(f.nombre);
                        if (fNorm.includes(nombreNorm) || nombreNorm.includes(fNorm)) return true;
                        const fW = fNorm.split(" ").filter(Boolean);
                        if (fW.length > 0 && fW.every(w => nombreNorm.includes(w))) return true;
                        const pW = nombreNorm.split(" ").filter(Boolean);
                        return pW.length > 0 && pW.every(w => fNorm.includes(w));
                      });
                      return (
                      <div key={i} onClick={() => seleccionarProveedor(s)}
                        style={{ padding: "10px 14px", cursor: "pointer", fontSize: 14, color: "#0f172a", borderBottom: i < sugerencias.length - 1 ? "1px solid #f1f5f9" : "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#eff6ff")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "#fff")}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {s.nombre}
                          {tieneFirma && <span style={{ fontSize: 10, background: "#dcfce7", color: "#15803d", padding: "1px 6px", borderRadius: 12, fontWeight: 700 }}>✍️ Firma</span>}
                        </span>
                        <span style={{ color: "#94a3b8", fontSize: 12 }}>{s.cedula}</span>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>NIT / Cédula *</label>
                <input type="text" required value={nit} onChange={(e) => setNit(e.target.value)} placeholder="Ej. 123456789" style={inputStyle} />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Valor (COP) *</label>
                <input type="number" required value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ej. 500000" style={inputStyle} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Fecha *</label>
                <input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} style={inputStyle} />
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Concepto</label>
              <textarea value={concepto} onChange={(e) => setConcepto(e.target.value)} rows={3} style={{ ...inputStyle, resize: "none" as const }} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Firma (Imagen opcional)</label>
                <button
                  type="button"
                  onClick={() => pegarImagenPortapapeles("form_directo")}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", borderRadius: 8, padding: "4px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
                >
                  <Clipboard size={12} /> Pegar y editar firma
                </button>
              </div>
              <div style={{ border: "2px dashed #cbd5e1", borderRadius: 16, padding: 20, textAlign: "center" as const, background: firmaUrl || firma ? "#dcfce7" : "#f8fafc", cursor: "pointer", position: "relative" as const, transition: "all 0.2s" }}>
                <input type="file" accept="image/png, image/jpeg, image/jpg, image/webp"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      abrirEditorConArchivo(e.target.files[0], "form_directo");
                      e.target.value = "";
                    }
                  }}
                  style={{ position: "absolute" as const, inset: 0, opacity: 0, cursor: "pointer", width: "100%", zIndex: 10 }} />
                {firmaFormPreview || firmaUrl ? (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, position: "relative", zIndex: 5 }}>
                    <img
                      src={firmaFormPreview || firmaUrl || ""}
                      alt="Firma seleccionada"
                      style={{ maxHeight: 72, maxWidth: "100%", objectFit: "contain", background: "rgba(255,255,255,0.75)", borderRadius: 8, padding: 4 }}
                    />
                    <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: "#15803d" }}>
                      {firma ? `✅ ${firma.name} (lista y mejorada)` : "✅ Firma detectada o seleccionada"}
                    </p>
                  </div>
                ) : (
                  <>
                    <UploadCloud size={28} style={{ color: "#94a3b8", margin: "0 auto 8px", position: "relative", zIndex: 5 }} />
                    <p style={{ margin: 0, fontSize: 13, color: "#64748b", position: "relative", zIndex: 5 }}>Sube una imagen (PNG o JPG), pégala arriba o selecciona un nombre</p>
                  </>
                )}
              </div>
              
              {/* Buscador manual de firmas */}
              <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6, position: "relative" }} ref={wrapperFirmaRef}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }}>O busca la firma en la base de datos manualmente:</label>
                <div style={{ position: "relative" }}>
                  <input type="text" value={busquedaFirma} onChange={(e) => handleBusquedaFirmaChange(e.target.value)}
                    onFocus={() => { if (busquedaFirma.length >= 1 && sugerenciasFirma.length > 0) setMostrarSugerenciasFirma(true); }}
                    placeholder="Buscar firma por nombre..." style={{ ...inputStyle, paddingRight: 36, width: "100%", boxSizing: "border-box" as const, fontSize: 13, padding: "10px 14px" }} />
                  <Search size={14} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", color: "#94a3b8", pointerEvents: "none" }} />
                </div>
                {mostrarSugerenciasFirma && (
                  <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#fff", border: "1.5px solid #e2e8f0", borderRadius: 12, marginTop: 4, maxHeight: 180, overflowY: "auto" as const, zIndex: 50, boxShadow: "0 8px 24px rgba(0,0,0,0.1)" }}>
                    {sugerenciasFirma.map((s, i) => (
                      <div key={i} onClick={() => seleccionarFirmaManual(s)}
                        style={{ padding: "10px 14px", cursor: "pointer", fontSize: 13, color: "#0f172a", borderBottom: i < sugerenciasFirma.length - 1 ? "1px solid #f1f5f9" : "none", display: "flex", alignItems: "center", gap: 8 }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#eff6ff")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "#fff")}>
                        <PenTool size={14} style={{ color: "#3b82f6" }} />
                        <span>{s.nombre}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button type="submit" disabled={cargando} style={{ marginTop: 10, background: cargando ? "#93c5fd" : "#3b82f6", color: "#fff", border: "none", borderRadius: 14, padding: "14px 20px", fontSize: 15, fontWeight: 800, cursor: cargando ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontFamily: "inherit" }}>
              {cargando ? (<><Loader2 size={18} className="animate-spin" /> Generando...</>) : (<><FileDown size={18} /> Generar PDF</>)}
            </button>
          </form>
        </motion.div>
      </main>

      {/* MODAL GESTIONAR FIRMAS */}
      <AnimatePresence>
        {modalGestionFirmas && (() => {
          const palabrasFiltro = normalizeString(filtroGestionFirmas)
            .split(/\s+/)
            .filter(Boolean);
          const firmasFiltradas =
            palabrasFiltro.length === 0
              ? firmasCloud
              : firmasCloud.filter((f) => {
                  const nomNorm = normalizeString(f.nombre);
                  return palabrasFiltro.every((p) => nomNorm.includes(p));
                });

          return (
          <motion.div style={modalOverlay} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setModalGestionFirmas(false)}>
            <motion.div style={{...modalBox, maxWidth: 540}} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setModalGestionFirmas(false)} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", color: "#94a3b8" }}><X size={20} /></button>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                <div style={{ width: 40, height: 40, background: "#fef2f2", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <ImageIcon size={20} style={{ color: "#dc2626" }} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>Firmas en la Nube</h2>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
                    {filtroGestionFirmas.trim()
                      ? `Mostrando ${firmasFiltradas.length} de ${firmasCloud.length} firmas`
                      : `${firmasCloud.length} firmas disponibles`}
                  </p>
                </div>
              </div>

              {/* Buscador instantáneo de firmas (filtra al escribir, ignora tildes y orden de palabras) */}
              <div style={{ position: "relative", marginBottom: 12 }}>
                <Search size={15} style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", color: "#94a3b8", pointerEvents: "none" }} />
                <input
                  type="text"
                  autoFocus
                  value={filtroGestionFirmas}
                  onChange={(e) => setFiltroGestionFirmas(e.target.value)}
                  placeholder="Escribe el nombre para filtrar firmas..."
                  style={{ ...inputStyle, width: "100%", boxSizing: "border-box" as const, padding: "10px 36px 10px 36px", fontSize: 13.5 }}
                />
                {filtroGestionFirmas && (
                  <button
                    type="button"
                    onClick={() => setFiltroGestionFirmas("")}
                    title="Limpiar búsqueda"
                    style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "#e2e8f0", border: "none", borderRadius: "50%", width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#475569" }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 8, flex: 1 }}>
                {firmasFiltradas.map((f, i) => (
                  <div key={f.publicId || i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "#f8fafc", borderRadius: 12, border: "1px solid #e2e8f0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      <div style={{ width: 64, height: 40, background: "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 0 0 / 10px 10px", borderRadius: 8, border: "1px solid #cbd5e1", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <img src={f.url} alt={f.nombre} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                      </div>
                      <span style={{ fontSize: 14, fontWeight: 600, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nombre}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => setFirmaVistaPrevia(f)} style={{ background: "#f0fdf4", color: "#16a34a", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }} title="Ver Firma">
                        <Eye size={14} />
                      </button>
                      <button disabled={procesandoAccion || cargandoFirmaExistente} onClick={() => handleEditarFirmaExistente(f)} style={{ background: "#ecfdf5", color: "#059669", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }} title="Mejorar firma actual (quitar fondo, B/N, nitidez, recorte)">
                        <Wand2 size={14} />
                      </button>
                      <button disabled={procesandoAccion || cargandoFirmaExistente} onClick={() => handleReemplazarFirma(f)} style={{ background: "#eff6ff", color: "#3b82f6", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }} title="Editar o Reemplazar Firma">
                        <Edit2 size={14} />
                      </button>
                      <button disabled={procesandoAccion || cargandoFirmaExistente} onClick={() => handleEliminarFirmaCloud(f)} style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }} title="Eliminar Firma">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
                {firmasCloud.length === 0 && (
                  <p style={{ textAlign: "center", color: "#64748b", fontSize: 14, marginTop: 20 }}>No hay firmas en la nube aún.</p>
                )}
                {firmasCloud.length > 0 && firmasFiltradas.length === 0 && (
                  <div style={{ textAlign: "center", padding: "24px 12px", color: "#64748b" }}>
                    <p style={{ margin: "0 0 10px", fontSize: 13.5 }}>
                      No se encontraron firmas para <strong>&ldquo;{filtroGestionFirmas}&rdquo;</strong>
                    </p>
                    <button
                      type="button"
                      onClick={() => setFiltroGestionFirmas("")}
                      style={{ background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
                    >
                      Limpiar búsqueda
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* LIGHTBOX VISTA PREVIA FIRMA */}
      <AnimatePresence>
        {firmaVistaPrevia && (
          <motion.div
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 24 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setFirmaVistaPrevia(null)}
          >
            <motion.div
              initial={{ scale: 0.85, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.85, opacity: 0, y: 20 }}
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
              onClick={(e) => e.stopPropagation()}
              style={{ background: "#fff", borderRadius: 24, padding: 32, maxWidth: 480, width: "100%", boxShadow: "0 30px 80px rgba(0,0,0,0.35)", display: "flex", flexDirection: "column", alignItems: "center", gap: 20, position: "relative" }}
            >
              <button
                onClick={() => setFirmaVistaPrevia(null)}
                style={{ position: "absolute", top: 14, right: 14, background: "#f1f5f9", border: "none", borderRadius: "50%", width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#475569" }}
              >
                <X size={18} />
              </button>
              <div style={{ display: "flex", alignItems: "center", gap: 10, alignSelf: "flex-start" }}>
                <div style={{ width: 40, height: 40, background: "#f0fdf4", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Eye size={20} style={{ color: "#16a34a" }} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0f172a" }}>Vista Previa de Firma</h2>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>{firmaVistaPrevia.nombre}</p>
                </div>
              </div>
              <div style={{ width: "100%", background: "repeating-conic-gradient(#e2e8f0 0% 25%, #f8fafc 0% 50%) 0 0 / 16px 16px", borderRadius: 16, border: "1.5px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 180, padding: 16 }}>
                <img
                  src={firmaVistaPrevia.url}
                  alt={firmaVistaPrevia.nombre}
                  style={{ maxWidth: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 8, filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.12))" }}
                />
              </div>
              <div style={{ display: "flex", gap: 8, width: "100%", flexWrap: "wrap" }}>
                <button
                  disabled={cargandoFirmaExistente}
                  onClick={() => handleEditarFirmaExistente(firmaVistaPrevia)}
                  style={{ flex: 1, minWidth: 130, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 14px", background: "#ecfdf5", border: "1.5px solid #a7f3d0", borderRadius: 12, color: "#047857", fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}
                >
                  <Wand2 size={14} /> Mejorar actual
                </button>
                <button
                  onClick={() => { const f = firmaVistaPrevia; setFirmaVistaPrevia(null); handleReemplazarFirma(f); }}
                  style={{ flex: 1, minWidth: 115, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 14px", background: "#eff6ff", border: "1.5px solid #bfdbfe", borderRadius: 12, color: "#1d4ed8", fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}
                >
                  <Edit2 size={14} /> Reemplazar
                </button>
                <button
                  onClick={() => { const f = firmaVistaPrevia; setFirmaVistaPrevia(null); handleEliminarFirmaCloud(f); }}
                  style={{ flex: 1, minWidth: 100, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 14px", background: "#fef2f2", border: "1.5px solid #fecaca", borderRadius: 12, color: "#dc2626", fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}
                >
                  <Trash2 size={14} /> Eliminar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL SUBIR / REEMPLAZAR FIRMA */}
      <AnimatePresence>
        {modalFirma && (
          <motion.div style={modalOverlay} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setModalFirma(false)}>
            <motion.div style={{ ...modalBox, maxWidth: 480 }} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setModalFirma(false)} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", color: "#94a3b8" }}><X size={20} /></button>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
                <div style={{ width: 40, height: 40, background: reemplazandoPublicId ? "#fef3c7" : "#eff6ff", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <PenTool size={20} style={{ color: reemplazandoPublicId ? "#d97706" : "#3b82f6" }} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>
                    {reemplazandoPublicId ? "Editar / Reemplazar Firma" : "Subir / Reemplazar Firma"}
                  </h2>
                  <p style={{ margin: "2px 0 0", fontSize: 11.5, color: "#64748b" }}>
                    Mejora la firma actual o reemplázala subiendo / pegando con Ctrl+V
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", paddingRight: 4 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Nombre de la persona *</label>
                  <input type="text" value={nuevoFirmaNombre} onChange={(e) => setNuevoFirmaNombre(e.target.value)} placeholder="Ej. Maria Lopez" style={inputStyle} />
                </div>

                {/* Si estamos editando una firma que ya existe y aún no se ha editado/reemplazado, ofrecer editar la actual directo */}
                {reemplazandoUrlActual && !nuevoFirmaPreview && (
                  <div style={{ background: "#f8fafc", border: "1.5px solid #e2e8f0", borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 800, color: "#334155" }}>Firma actual en la nube</span>
                      <span style={{ fontSize: 10.5, color: "#64748b" }}>Puedes mejorarla o subir una nueva abajo</span>
                    </div>
                    <div style={{ width: "100%", height: 86, background: "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 0 0 / 12px 12px", borderRadius: 10, border: "1px solid #cbd5e1", display: "flex", alignItems: "center", justifyContent: "center", padding: 6 }}>
                      <img src={reemplazandoUrlActual} alt={nuevoFirmaNombre} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                    </div>
                    <button
                      type="button"
                      disabled={cargandoFirmaExistente}
                      onClick={() =>
                        handleEditarFirmaExistente({
                          nombre: nuevoFirmaNombre,
                          url: reemplazandoUrlActual,
                          publicId: reemplazandoPublicId,
                        })
                      }
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 7,
                        padding: "9px 14px",
                        background: "linear-gradient(135deg, #059669, #10b981)",
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: cargandoFirmaExistente ? "not-allowed" : "pointer",
                        fontFamily: "inherit",
                        boxShadow: "0 3px 10px rgba(16,185,129,0.25)",
                      }}
                    >
                      {cargandoFirmaExistente ? (
                        <><Loader2 size={14} className="animate-spin" /> Cargando firma en el editor...</>
                      ) : (
                        <><Wand2 size={14} /> Mejorar / Editar esta firma actual (quitar fondo, B/N, nitidez)</>
                      )}
                    </button>
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Imagen de la firma *</label>
                    <button
                      type="button"
                      onClick={() => pegarImagenPortapapeles("modal_nube")}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        background: "#ecfdf5",
                        color: "#047857",
                        border: "1px solid #a7f3d0",
                        borderRadius: 8,
                        padding: "5px 10px",
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <Clipboard size={13} /> Pegar imagen (Ctrl+V)
                    </button>
                  </div>

                  {/* Zona de subida + Drag & Drop + Vista previa lista */}
                  <div
                    onDragOver={(e) => { e.preventDefault(); setArrastrandoFirma(true); }}
                    onDragLeave={() => setArrastrandoFirma(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setArrastrandoFirma(false);
                      const f = e.dataTransfer?.files?.[0];
                      if (f) abrirEditorConArchivo(f, "modal_nube");
                    }}
                    style={{
                      border: arrastrandoFirma ? "2px dashed #10b981" : "2px dashed #cbd5e1",
                      borderRadius: 14,
                      padding: nuevoFirmaPreview ? 14 : 20,
                      textAlign: "center" as const,
                      background: arrastrandoFirma ? "#ecfdf5" : nuevoFirmaArchivo ? "#f0fdf4" : "#f8fafc",
                      cursor: "pointer",
                      position: "relative" as const,
                      transition: "all 0.15s",
                    }}
                  >
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/jpg, image/webp"
                      onChange={onSelectFileParaRecorte}
                      style={{ position: "absolute" as const, inset: 0, opacity: 0, cursor: "pointer", width: "100%" }}
                    />
                    {nuevoFirmaPreview ? (
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                        <div style={{ width: "100%", height: 110, background: "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 0 0 / 12px 12px", borderRadius: 10, border: "1px solid #bbf7d0", display: "flex", alignItems: "center", justifyContent: "center", padding: 8 }}>
                          <img src={nuevoFirmaPreview} alt="Firma procesada" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                        </div>
                        <p style={{ margin: 0, fontSize: 12, color: "#15803d", fontWeight: 700 }}>
                          ✅ Firma limpia y lista (clic o Ctrl+V para cambiar imagen)
                        </p>
                      </div>
                    ) : (
                      <>
                        <UploadCloud size={26} style={{ color: "#94a3b8", margin: "0 auto 6px" }} />
                        <p style={{ margin: 0, fontSize: 13, color: "#475569", fontWeight: 700 }}>
                          Selecciona, arrastra o pega (Ctrl+V) una imagen
                        </p>
                        <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "#64748b" }}>
                          Incluye recorte, blanco y negro, nitidez y quitar fondo
                        </p>
                      </>
                    )}
                  </div>

                  {nuevoFirmaPreview && upImg && (
                    <button
                      type="button"
                      onClick={() => { setEditorDestino("modal_nube"); setModalEditorFirma(true); }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        padding: "8px 12px",
                        background: "#f8fafc",
                        border: "1.5px solid #cbd5e1",
                        borderRadius: 10,
                        color: "#334155",
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <Wand2 size={14} color="#059669" /> Volver a ajustar recorte, nitidez o fondo
                    </button>
                  )}
                </div>

                <button
                  onClick={handleSubirFirma}
                  disabled={subiendoFirma || !nuevoFirmaArchivo || !nuevoFirmaNombre.trim()}
                  style={{
                    marginTop: 4,
                    background: subiendoFirma || !nuevoFirmaArchivo || !nuevoFirmaNombre.trim() ? "#93c5fd" : "linear-gradient(135deg, #2563eb, #3b82f6)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 12,
                    padding: "12px 20px",
                    fontSize: 14,
                    fontWeight: 800,
                    cursor: subiendoFirma || !nuevoFirmaArchivo || !nuevoFirmaNombre.trim() ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    fontFamily: "inherit",
                  }}
                >
                  {subiendoFirma ? (<><Loader2 size={16} className="animate-spin" /> Subiendo...</>) : (<><UploadCloud size={16} /> {reemplazandoPublicId ? "Guardar Firma Reemplazada" : "Subir Firma"}</>)}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* EDITOR PROFESIONAL DE FIRMA (Recorte + Nitidez + Blanco y Negro + Quitar Fondo) */}
      <AnimatePresence>
        {modalEditorFirma && upImg && (
          <EditorFirma
            imageSrc={upImg}
            fileName={originalFileName}
            onCancel={handleCancelarEditor}
            onComplete={handleEditorComplete}
          />
        )}
      </AnimatePresence>

      {/* MODAL AGREGAR PERSONA */}
      <AnimatePresence>
        {modalProveedor && (
          <motion.div style={modalOverlay} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setModalProveedor(false)}>
            <motion.div style={modalBox} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setModalProveedor(false)} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", color: "#94a3b8" }}><X size={20} /></button>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
                <div style={{ width: 40, height: 40, background: "#f0fdf4", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <UserPlus size={20} style={{ color: "#15803d" }} />
                </div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>Agregar Persona</h2>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Nombre completo *</label>
                  <input type="text" value={nuevoProvNombre} onChange={(e) => setNuevoProvNombre(e.target.value)} placeholder="Ej. Maria Lopez Garcia" style={inputStyle} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: "#475569" }}>Cédula *</label>
                  <input type="text" value={nuevoProvCedula} onChange={(e) => setNuevoProvCedula(e.target.value)} placeholder="Ej. 123456789" style={inputStyle} />
                </div>
                <button onClick={handleAgregarProveedor} disabled={guardandoProv} style={{ marginTop: 6, background: guardandoProv ? "#86efac" : "#22c55e", color: "#fff", border: "none", borderRadius: 12, padding: "12px 20px", fontSize: 14, fontWeight: 800, cursor: guardandoProv ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit" }}>
                  {guardandoProv ? (<><Loader2 size={16} className="animate-spin" /> Guardando...</>) : (<><UserPlus size={16} /> Guardar Persona</>)}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL VER REGISTRADOS */}
      <AnimatePresence>
        {modalLista && (
          <motion.div style={modalOverlay} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => { setModalLista(false); setEditandoId(null); setVinculandoId(null); }}>
            <motion.div style={{...modalBox, maxWidth: 540}} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              <button onClick={() => { setModalLista(false); setEditandoId(null); setVinculandoId(null); }} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", color: "#94a3b8" }}><X size={20} /></button>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
                <div style={{ width: 40, height: 40, background: "#f8fafc", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Users size={20} style={{ color: "#475569" }} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>Personas Registradas</h2>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>{proveedores.length} personas en la base de datos</p>
                </div>
              </div>
              <div style={{ maxHeight: 400, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 8, flex: 1 }}>
                {proveedores.map((p, i) => (
                  <div key={i} style={{ padding: "12px 16px", background: "#f8fafc", borderRadius: 12, border: "1px solid #e2e8f0" }}>
                    {editandoId === p.id && p.id ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <input type="text" value={editNombre} onChange={e => setEditNombre(e.target.value)} placeholder="Nombre" style={{...inputStyle, padding: "8px 12px"}} />
                        <div style={{ display: "flex", gap: 8 }}>
                          <input type="text" value={editCedula} onChange={e => setEditCedula(e.target.value)} placeholder="Cédula" style={{...inputStyle, padding: "8px 12px", flex: 1}} />
                          <button onClick={guardarEdicionProveedor} disabled={procesandoAccion} style={{ background: "#22c55e", color: "white", border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", display: "flex", alignItems: "center" }}>
                            {procesandoAccion ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                          </button>
                          <button onClick={() => setEditandoId(null)} disabled={procesandoAccion} style={{ background: "#e2e8f0", color: "#475569", border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", display: "flex", alignItems: "center" }}>
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontSize: 14, fontWeight: 600, color: "#0f172a" }}>{p.nombre}</span>
                            {!p.id && (
                              <span style={{ fontSize: 10, background: "#fef3c7", color: "#d97706", padding: "2px 6px", borderRadius: 12, fontWeight: 700 }}>
                                Solo Firma
                              </span>
                            )}
                            {p.id && firmasCloud.some(f => normalizeString(f.nombre).includes(normalizeString(p.nombre)) || normalizeString(p.nombre).includes(normalizeString(f.nombre))) && (
                              <span style={{ fontSize: 10, background: "#dcfce7", color: "#15803d", padding: "2px 6px", borderRadius: 12, fontWeight: 700 }}>
                                ✍️ Firma
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: 13, color: "#64748b", fontFamily: "monospace" }}>{p.cedula || "Sin cédula"}</span>
                        </div>
                        {p.id && (
                          <div style={{ display: "flex", gap: 6 }}>
                            {!firmasCloud.some(f => normalizeString(f.nombre).includes(normalizeString(p.nombre)) || normalizeString(p.nombre).includes(normalizeString(f.nombre))) && (
                              <button disabled={procesandoAccion} onClick={() => { setVinculandoId(vinculandoId === p.id ? null : (p.id || null)); setBusquedaVincular(""); setSugerenciasVincular([]); }} style={{ background: vinculandoId === p.id ? "#fef3c7" : "#f1f5f9", color: vinculandoId === p.id ? "#d97706" : "#64748b", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }} title="Vincular Firma">
                                <LinkIcon size={14} />
                              </button>
                            )}
                            <button disabled={procesandoAccion} onClick={() => { setEditandoId(p.id!); setEditNombre(p.nombre); setEditCedula(p.cedula); setVinculandoId(null); }} style={{ background: "#eff6ff", color: "#3b82f6", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }}>
                              <Edit2 size={14} />
                            </button>
                            <button disabled={procesandoAccion} onClick={() => handleEliminarProveedor(p.id!, p.nombre)} style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", display: "flex" }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    
                    {/* Buscador para vincular firma */}
                    {vinculandoId === p.id && (
                      <div style={{ marginTop: 12, padding: "12px", background: "#fff", borderRadius: 10, border: "1px dashed #cbd5e1" }} ref={wrapperVincularRef}>
                        <label style={{ fontSize: 12, fontWeight: 600, color: "#64748b", display: "block", marginBottom: 6 }}>Vincular firma manualmente a {p.nombre}:</label>
                        <div style={{ position: "relative" }}>
                          <input type="text" value={busquedaVincular} onChange={(e) => handleBusquedaVincularChange(e.target.value)}
                            onFocus={() => { if (busquedaVincular.length >= 1 && sugerenciasVincular.length > 0) setMostrarSugerenciasVincular(true); }}
                            placeholder="Buscar firma por nombre..." style={{ ...inputStyle, paddingRight: 36, width: "100%", boxSizing: "border-box" as const, fontSize: 13, padding: "8px 12px" }} />
                          <Search size={14} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", color: "#94a3b8", pointerEvents: "none" }} />
                        </div>
                        {mostrarSugerenciasVincular && (
                          <div style={{ position: "absolute", background: "#fff", border: "1.5px solid #e2e8f0", borderRadius: 12, marginTop: 4, maxHeight: 150, overflowY: "auto" as const, zIndex: 50, boxShadow: "0 8px 24px rgba(0,0,0,0.1)", width: "100%", maxWidth: 350 }}>
                            {sugerenciasVincular.map((s, i) => (
                              <div key={i} onClick={() => handleVincularFirma(p.nombre, s)}
                                style={{ padding: "10px 14px", cursor: "pointer", fontSize: 13, color: "#0f172a", borderBottom: i < sugerenciasVincular.length - 1 ? "1px solid #f1f5f9" : "none", display: "flex", alignItems: "center", gap: 8 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#eff6ff")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = "#fff")}>
                                <div style={{ width: 30, height: 20, background: "#f8fafc", borderRadius: 4, border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                                  <img src={s.url} alt="Firma" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                                </div>
                                <span>{s.nombre}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: "12px 16px",
  border: "1.5px solid #e2e8f0",
  borderRadius: 12,
  fontSize: 14,
  fontFamily: "inherit",
  outline: "none",
  color: "#0f172a",
  background: "#f8fafc",
  transition: "border-color 0.2s",
};
