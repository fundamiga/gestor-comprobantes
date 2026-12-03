"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Wifi,
  Monitor,
  Smartphone,
  MapPin,
  Clock,
  Edit2,
  Check,
  Trash2,
  RefreshCw,
  ShieldCheck,
  Copy,
  Database,
  History,
  Users,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export interface DispositivoRegistrado {
  device_id: string;
  nombre: string | null;
  saludo_personalizado: string | null;
  ip_exclusiva: boolean;
  ultima_ip: string | null;
  dispositivo: string | null;
  navegador: string | null;
  ciudad: string | null;
  pais: string | null;
  ultima_ruta: string | null;
  total_visitas: number;
  primera_visita: string;
  ultima_visita: string;
  ip_compartida?: boolean;
}

export interface RegistroAcceso {
  id: number;
  device_id: string;
  nombre: string | null;
  ip: string;
  dispositivo: string | null;
  navegador: string | null;
  ciudad: string | null;
  pais: string | null;
  ruta: string | null;
  fecha: string;
}

const SQL_SETUP = `CREATE TABLE IF NOT EXISTS dispositivos_conocidos (
  device_id TEXT PRIMARY KEY,
  nombre TEXT,
  saludo_personalizado TEXT,
  ip_exclusiva BOOLEAN NOT NULL DEFAULT FALSE,
  ultima_ip TEXT,
  dispositivo TEXT,
  navegador TEXT,
  ciudad TEXT,
  pais TEXT,
  ultima_ruta TEXT,
  total_visitas INTEGER NOT NULL DEFAULT 1,
  primera_visita TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ultima_visita TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS historial_accesos (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL,
  nombre TEXT,
  ip TEXT NOT NULL,
  dispositivo TEXT,
  navegador TEXT,
  ciudad TEXT,
  pais TEXT,
  ruta TEXT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_historial_accesos_fecha ON historial_accesos (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_dispositivos_ultima_ip ON dispositivos_conocidos (ultima_ip);

ALTER TABLE dispositivos_conocidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE historial_accesos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public Access Dispositivos" ON dispositivos_conocidos;
CREATE POLICY "Public Access Dispositivos" ON dispositivos_conocidos FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public Access Historial" ON historial_accesos;
CREATE POLICY "Public Access Historial" ON historial_accesos FOR ALL USING (true) WITH CHECK (true);`;

function formatearFechaColombia(iso: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function nombreRutaLegible(ruta: string | null): string {
  if (!ruta || ruta === "/") return "Inicio / Comprobantes";
  if (ruta.includes("generar-cuenta-cobro")) return "Cuentas de Cobro y Firmas";
  if (ruta.includes("crear-contrato")) return "Generador de Contratos";
  return ruta;
}

interface PanelAccesosProps {
  abierto: boolean;
  onCerrar: () => void;
  deviceIdActual: string;
  onCambioIdentidad: () => void;
}

export function PanelAccesos({
  abierto,
  onCerrar,
  deviceIdActual,
  onCambioIdentidad,
}: PanelAccesosProps) {
  const [tab, setTab] = useState<"dispositivos" | "historial">("dispositivos");
  const [cargando, setCargando] = useState(false);
  const [tablasPendientes, setTablasPendientes] = useState(false);
  const [dispositivos, setDispositivos] = useState<DispositivoRegistrado[]>([]);
  const [historial, setHistorial] = useState<RegistroAcceso[]>([]);
  const [infoActual, setInfoActual] = useState<{
    ip: string;
    ciudad: string;
    pais: string;
    dispositivo: string;
    navegador: string;
  } | null>(null);

  const [editId, setEditId] = useState<string | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editSaludo, setEditSaludo] = useState("");
  const [editIpExclusiva, setEditIpExclusiva] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargarAccesos = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch("/api/accesos", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error cargando accesos");
      setTablasPendientes(Boolean(data.tablasPendientes));
      setDispositivos(data.dispositivos || []);
      setHistorial(data.historial || []);
      setInfoActual(data.infoActual || null);
    } catch (err: any) {
      toast.error(err.message || "Error consultando accesos");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (abierto) {
      cargarAccesos();
    }
  }, [abierto, cargarAccesos]);

  const iniciarEdicion = (d: DispositivoRegistrado) => {
    setEditId(d.device_id);
    setEditNombre(d.nombre || "");
    setEditSaludo(d.saludo_personalizado || "");
    setEditIpExclusiva(Boolean(d.ip_exclusiva));
  };

  const guardarEdicion = async () => {
    if (!editId) return;
    setGuardando(true);
    try {
      const res = await fetch("/api/accesos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: editId,
          nombre: editNombre.trim(),
          saludoPersonalizado: editSaludo.trim(),
          ipExclusiva: editIpExclusiva,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error guardando");
      toast.success(
        editNombre.trim()
          ? `Equipo asignado a "${editNombre.trim()}"`
          : "Nombre eliminado de este equipo"
      );
      setEditId(null);
      await cargarAccesos();
      onCambioIdentidad();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const eliminarDispositivo = async (d: DispositivoRegistrado) => {
    const label = d.nombre || d.ultima_ip || "este dispositivo";
    if (!window.confirm(`¿Eliminar el registro de "${label}"?`)) return;
    try {
      const res = await fetch(`/api/accesos?deviceId=${encodeURIComponent(d.device_id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("No se pudo eliminar");
      toast.success("Registro eliminado");
      await cargarAccesos();
      if (d.device_id === deviceIdActual) onCambioIdentidad();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const copiarSql = async () => {
    try {
      await navigator.clipboard.writeText(SQL_SETUP);
      toast.success("SQL copiado al portapapeles. Pégalo en Supabase SQL Editor.");
    } catch {
      toast.error("No se pudo copiar automáticamente; selecciona el cuadro de texto.");
    }
  };

  return (
    <AnimatePresence>
      {abierto && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onCerrar}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1100,
            background: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: 24,
              width: "100%",
              maxWidth: 720,
              maxHeight: "88vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 28px 80px rgba(15, 23, 42, 0.32)",
              border: "1px solid #e2e8f0",
            }}
          >
            {/* Header */}
            <div
              style={{
                background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
                padding: "18px 22px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    background: "rgba(16, 185, 129, 0.2)",
                    border: "1px solid rgba(52, 211, 153, 0.35)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ShieldCheck size={22} color="#34d399" />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: "#fff" }}>
                    Visitantes, Equipos e IPs
                  </h2>
                  <p style={{ margin: "2px 0 0", fontSize: 11.5, color: "#94a3b8" }}>
                    Asigna un nombre a cada equipo o IP para saludar automáticamente al entrar
                  </p>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  onClick={cargarAccesos}
                  disabled={cargando}
                  title="Actualizar lista"
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    border: "none",
                    color: "#fff",
                    borderRadius: 10,
                    padding: 8,
                    cursor: "pointer",
                    display: "flex",
                  }}
                >
                  <RefreshCw size={15} className={cargando ? "animate-spin" : ""} />
                </button>
                <button
                  onClick={onCerrar}
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    border: "none",
                    color: "#fff",
                    borderRadius: 10,
                    padding: 8,
                    cursor: "pointer",
                    display: "flex",
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Banner info de tu conexión actual */}
            {infoActual && (
              <div
                style={{
                  background: "#f0fdf4",
                  borderBottom: "1px solid #bbf7d0",
                  padding: "10px 22px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  fontSize: 12,
                  color: "#166534",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                  <Wifi size={14} color="#059669" />
                  Tu conexión actual:{" "}
                  <code style={{ background: "#dcfce7", padding: "1px 6px", borderRadius: 6, fontWeight: 800 }}>
                    {infoActual.ip}
                  </code>
                  {" · "}
                  {infoActual.dispositivo} ({infoActual.navegador})
                  {infoActual.ciudad ? ` · ${infoActual.ciudad}` : ""}
                </span>
                <span style={{ fontSize: 11, color: "#047857", fontWeight: 600 }}>
                  Mismo Wi-Fi = cada PC/celular se distingue por su equipo
                </span>
              </div>
            )}

            {/* Contenido */}
            <div style={{ padding: "16px 22px 22px", overflowY: "auto", flex: 1 }}>
              {tablasPendientes ? (
                <div
                  style={{
                    background: "#fffbeb",
                    border: "1.5px solid #fde68a",
                    borderRadius: 16,
                    padding: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Database size={22} color="#d97706" />
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 900, color: "#92400e" }}>
                        Falta crear las 2 tablas en Supabase (solo 1 vez · 10 segundos)
                      </h3>
                      <p style={{ margin: "2px 0 0", fontSize: 12, color: "#78350f" }}>
                        Copia este SQL, pégalo en el <strong>SQL Editor</strong> de tu proyecto Supabase y haz clic en <strong>Run</strong>.
                      </p>
                    </div>
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      background: "#0f172a",
                      color: "#e2e8f0",
                      borderRadius: 12,
                      padding: 12,
                      fontSize: 11,
                      overflowX: "auto",
                      maxHeight: 210,
                      lineHeight: 1.45,
                    }}
                  >
                    {SQL_SETUP}
                  </pre>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      onClick={copiarSql}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        background: "#0f172a",
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        padding: "9px 14px",
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <Copy size={14} /> Copiar SQL
                    </button>
                    <button
                      onClick={async () => {
                        await cargarAccesos();
                        onCambioIdentidad();
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        background: "#10b981",
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        padding: "9px 14px",
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <RefreshCw size={14} /> Ya lo ejecuté, verificar ahora
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Tabs */}
                  <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                    <button
                      onClick={() => setTab("dispositivos")}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "8px 14px",
                        borderRadius: 10,
                        border: tab === "dispositivos" ? "1.5px solid #059669" : "1px solid #e2e8f0",
                        background: tab === "dispositivos" ? "#ecfdf5" : "#fff",
                        color: tab === "dispositivos" ? "#065f46" : "#475569",
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <Users size={14} /> Equipos e IPs ({dispositivos.length})
                    </button>
                    <button
                      onClick={() => setTab("historial")}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "8px 14px",
                        borderRadius: 10,
                        border: tab === "historial" ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
                        background: tab === "historial" ? "#eff6ff" : "#fff",
                        color: tab === "historial" ? "#1e40af" : "#475569",
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <History size={14} /> Historial reciente ({historial.length})
                    </button>
                  </div>

                  {tab === "dispositivos" ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {dispositivos.length === 0 && (
                        <p style={{ textAlign: "center", color: "#64748b", fontSize: 13.5, padding: 24 }}>
                          Aún no hay dispositivos registrados. Recarga la página para registrar este equipo.
                        </p>
                      )}
                      {dispositivos.map((d) => {
                        const esEsteEquipo = d.device_id === deviceIdActual;
                        const esMovil = /Android|iPhone|iPad/i.test(d.dispositivo || "");
                        const editando = editId === d.device_id;

                        return (
                          <div
                            key={d.device_id}
                            style={{
                              padding: "13px 15px",
                              borderRadius: 14,
                              background: esEsteEquipo ? "#f0fdf4" : "#f8fafc",
                              border: esEsteEquipo ? "1.5px solid #86efac" : "1px solid #e2e8f0",
                              display: "flex",
                              flexDirection: "column",
                              gap: 10,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                              <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
                                <div
                                  style={{
                                    width: 36,
                                    height: 36,
                                    borderRadius: 10,
                                    background: d.nombre ? "#d1fae5" : "#e2e8f0",
                                    color: d.nombre ? "#047857" : "#475569",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    flexShrink: 0,
                                  }}
                                >
                                  {esMovil ? <Smartphone size={18} /> : <Monitor size={18} />}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                    <span style={{ fontSize: 14, fontWeight: 900, color: "#0f172a" }}>
                                      {d.nombre || "Visitante sin nombre"}
                                    </span>
                                    {esEsteEquipo && (
                                      <span style={{ fontSize: 10, fontWeight: 800, background: "#059669", color: "#fff", padding: "2px 7px", borderRadius: 99 }}>
                                        ESTE EQUIPO
                                      </span>
                                    )}
                                    {d.ip_compartida && (
                                      <span style={{ fontSize: 10, fontWeight: 800, background: "#ede9fe", color: "#6d28d9", padding: "2px 7px", borderRadius: 99 }}>
                                        Wi-Fi compartido
                                      </span>
                                    )}
                                    {d.ip_exclusiva && (
                                      <span style={{ fontSize: 10, fontWeight: 800, background: "#dbeafe", color: "#1d4ed8", padding: "2px 7px", borderRadius: 99 }}>
                                        IP exclusiva
                                      </span>
                                    )}
                                  </div>

                                  <div style={{ fontSize: 11.5, color: "#475569", marginTop: 3, display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
                                    <span>IP: <strong>{d.ultima_ip || "—"}</strong></span>
                                    <span>{d.dispositivo} · {d.navegador}</span>
                                    {d.ciudad && (
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                        <MapPin size={11} /> {d.ciudad}{d.pais ? `, ${d.pais}` : ""}
                                      </span>
                                    )}
                                  </div>

                                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 3, display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
                                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                      <Clock size={11} /> Último acceso: {formatearFechaColombia(d.ultima_visita)}
                                    </span>
                                    <span>{d.total_visitas} visita(s)</span>
                                    <span>Vio: {nombreRutaLegible(d.ultima_ruta)}</span>
                                  </div>

                                  {d.saludo_personalizado && !editando && (
                                    <div style={{ marginTop: 5, fontSize: 11.5, color: "#047857", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}>
                                      <Sparkles size={11} /> Saludo: &ldquo;{d.saludo_personalizado}&rdquo;
                                    </div>
                                  )}
                                </div>
                              </div>

                              {!editando && (
                                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                                  <button
                                    onClick={() => iniciarEdicion(d)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      background: d.nombre ? "#eff6ff" : "#10b981",
                                      color: d.nombre ? "#1d4ed8" : "#fff",
                                      border: "none",
                                      borderRadius: 9,
                                      padding: "7px 11px",
                                      fontSize: 11.5,
                                      fontWeight: 800,
                                      cursor: "pointer",
                                      fontFamily: "inherit",
                                    }}
                                  >
                                    <Edit2 size={12} /> {d.nombre ? "Editar" : "Poner nombre"}
                                  </button>
                                  <button
                                    onClick={() => eliminarDispositivo(d)}
                                    title="Eliminar registro"
                                    style={{
                                      background: "#fef2f2",
                                      color: "#dc2626",
                                      border: "none",
                                      borderRadius: 9,
                                      padding: 7,
                                      cursor: "pointer",
                                      display: "flex",
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              )}
                            </div>

                            {editando && (
                              <div
                                style={{
                                  background: "#fff",
                                  border: "1.5px solid #cbd5e1",
                                  borderRadius: 12,
                                  padding: 12,
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 8,
                                }}
                              >
                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                                  <div>
                                    <label style={{ fontSize: 11, fontWeight: 700, color: "#475569", display: "block", marginBottom: 4 }}>
                                      Nombre de la persona
                                    </label>
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editNombre}
                                      onChange={(e) => setEditNombre(e.target.value)}
                                      placeholder="Ej. Melissa, Kevin, Contadora..."
                                      style={{
                                        width: "100%",
                                        boxSizing: "border-box",
                                        padding: "8px 10px",
                                        borderRadius: 9,
                                        border: "1.5px solid #cbd5e1",
                                        fontSize: 13,
                                        fontFamily: "inherit",
                                        outline: "none",
                                      }}
                                    />
                                  </div>
                                  <div>
                                    <label style={{ fontSize: 11, fontWeight: 700, color: "#475569", display: "block", marginBottom: 4 }}>
                                      Saludo personalizado (opcional)
                                    </label>
                                    <input
                                      type="text"
                                      value={editSaludo}
                                      onChange={(e) => setEditSaludo(e.target.value)}
                                      placeholder="Ej. ¿Cómo has estado? (se muestra junto al nombre)"
                                      style={{
                                        width: "100%",
                                        boxSizing: "border-box",
                                        padding: "8px 10px",
                                        borderRadius: 9,
                                        border: "1.5px solid #cbd5e1",
                                        fontSize: 13,
                                        fontFamily: "inherit",
                                        outline: "none",
                                      }}
                                    />
                                  </div>
                                </div>

                                <label
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 7,
                                    fontSize: 11.5,
                                    color: d.ip_compartida ? "#92400e" : "#475569",
                                    cursor: "pointer",
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={editIpExclusiva}
                                    onChange={(e) => setEditIpExclusiva(e.target.checked)}
                                  />
                                  <span>
                                    Reconocer también otros navegadores/equipos desde esta IP
                                    {d.ip_compartida
                                      ? " (⚠️ Esta IP es Wi-Fi compartido; déjalo desmarcado para no confundir personas)"
                                      : " (útil solo si esta persona tiene su propio internet)"}
                                  </span>
                                </label>

                                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                                  <button
                                    type="button"
                                    onClick={() => setEditId(null)}
                                    style={{
                                      padding: "7px 12px",
                                      borderRadius: 9,
                                      border: "1px solid #cbd5e1",
                                      background: "#f8fafc",
                                      color: "#475569",
                                      fontSize: 12,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                      fontFamily: "inherit",
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={guardando}
                                    onClick={guardarEdicion}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      padding: "7px 14px",
                                      borderRadius: 9,
                                      border: "none",
                                      background: "#059669",
                                      color: "#fff",
                                      fontSize: 12,
                                      fontWeight: 800,
                                      cursor: guardando ? "not-allowed" : "pointer",
                                      fontFamily: "inherit",
                                    }}
                                  >
                                    <Check size={14} /> {guardando ? "Guardando..." : "Guardar"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 12 }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: "#f8fafc", color: "#475569", textAlign: "left" }}>
                            <th style={{ padding: "9px 10px", fontWeight: 800 }}>Persona</th>
                            <th style={{ padding: "9px 10px", fontWeight: 800 }}>IP</th>
                            <th style={{ padding: "9px 10px", fontWeight: 800 }}>Equipo</th>
                            <th style={{ padding: "9px 10px", fontWeight: 800 }}>Módulo</th>
                            <th style={{ padding: "9px 10px", fontWeight: 800 }}>Fecha (Col)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historial.map((h) => (
                            <tr key={h.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                              <td style={{ padding: "8px 10px", fontWeight: 700, color: h.nombre ? "#065f46" : "#94a3b8" }}>
                                {h.nombre || "Sin nombre"}
                              </td>
                              <td style={{ padding: "8px 10px", fontFamily: "monospace", fontSize: 11.5, color: "#334155" }}>
                                {h.ip}
                              </td>
                              <td style={{ padding: "8px 10px", color: "#475569" }}>
                                {h.dispositivo} · {h.navegador}
                              </td>
                              <td style={{ padding: "8px 10px", color: "#475569" }}>
                                {nombreRutaLegible(h.ruta)}
                              </td>
                              <td style={{ padding: "8px 10px", color: "#64748b", whiteSpace: "nowrap" }}>
                                {formatearFechaColombia(h.fecha)}
                              </td>
                            </tr>
                          ))}
                          {historial.length === 0 && (
                            <tr>
                              <td colSpan={5} style={{ textAlign: "center", padding: 20, color: "#64748b" }}>
                                Sin ingresos registrados aún.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
