"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import { PanelAccesos } from "@/components/accesos/PanelAccesos";

const DEVICE_ID_STORAGE_KEY = "fundamiga_device_id_v1";
const DEVICE_COOKIE_NAME = "fundamiga_did";
const GREETING_SESSION_KEY = "fundamiga_saludo_mostrado_v1";

export interface VisitanteState {
  deviceId: string;
  nombre: string | null;
  saludoPersonalizado: string | null;
  ip: string | null;
  ciudad: string | null;
  dispositivo: string | null;
  navegador: string | null;
  reconocidoPor: "dispositivo" | "ip" | null;
  tablasPendientes: boolean;
  abrirPanelAccesos: () => void;
  refrescarIdentidad: () => Promise<void>;
}

const defaultVisitante: VisitanteState = {
  deviceId: "",
  nombre: null,
  saludoPersonalizado: null,
  ip: null,
  ciudad: null,
  dispositivo: null,
  navegador: null,
  reconocidoPor: null,
  tablasPendientes: false,
  abrirPanelAccesos: () => {},
  refrescarIdentidad: async () => {},
};

const VisitanteCtx = createContext<VisitanteState>(defaultVisitante);

export function useVisitante() {
  return useContext(VisitanteCtx);
}

function obtenerOCrearDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = localStorage.getItem(DEVICE_ID_STORAGE_KEY) || "";
    if (!id) {
      const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE_NAME}=([^;]+)`));
      if (m) id = decodeURIComponent(m[1]);
    }
    if (!id) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    document.cookie = `${DEVICE_COOKIE_NAME}=${encodeURIComponent(id)}; path=/; max-age=31536000; SameSite=Lax`;
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

function normalizarComparacion(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function saludoYaIncluyeNombre(saludo: string, nombre: string): boolean {
  const s = normalizarComparacion(saludo);
  const n = normalizarComparacion(nombre);
  if (!s || !n) return false;
  if (s.includes(n)) return true;
  const primerNombre = n.split(/\s+/)[0];
  return primerNombre.length >= 3 && s.includes(primerNombre);
}

function obtenerSaludoSegunHora(): string {
  try {
    const horaStr = new Date().toLocaleString("en-US", {
      timeZone: "America/Bogota",
      hour: "numeric",
      hour12: false,
    });
    const h = parseInt(horaStr, 10);
    if (h >= 5 && h < 12) return "¡Buenos días";
    if (h >= 12 && h < 19) return "¡Buenas tardes";
    return "¡Buenas noches";
  } catch {
    return "¡Hola";
  }
}

export function VisitanteProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [deviceId, setDeviceId] = useState("");
  const [nombre, setNombre] = useState<string | null>(null);
  const [saludoPersonalizado, setSaludoPersonalizado] = useState<string | null>(null);
  const [ip, setIp] = useState<string | null>(null);
  const [ciudad, setCiudad] = useState<string | null>(null);
  const [dispositivo, setDispositivo] = useState<string | null>(null);
  const [navegador, setNavegador] = useState<string | null>(null);
  const [reconocidoPor, setReconocidoPor] = useState<"dispositivo" | "ip" | null>(null);
  const [tablasPendientes, setTablasPendientes] = useState(false);

  const [mostrarSaludo, setMostrarSaludo] = useState(false);
  const [panelAbierto, setPanelAbierto] = useState(false);

  const consultarIdentidad = useCallback(
    async (registrarVisita: boolean, forzarMostrarSaludo = false) => {
      const did = obtenerOCrearDeviceId();
      if (!did) return;
      setDeviceId(did);

      try {
        const res = await fetch("/api/accesos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deviceId: did,
            ruta: pathname || "/",
            registrarVisita,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();

        setTablasPendientes(Boolean(data.tablasPendientes));
        setIp(data.ip || null);
        setCiudad(data.ciudad || null);
        setDispositivo(data.dispositivo || null);
        setNavegador(data.navegador || null);
        setNombre(data.nombre || null);
        setSaludoPersonalizado(data.saludoPersonalizado || null);
        setReconocidoPor(data.reconocidoPor || null);

        if (data.nombre) {
          const yaMostrado =
            !forzarMostrarSaludo &&
            typeof sessionStorage !== "undefined" &&
            sessionStorage.getItem(GREETING_SESSION_KEY) === data.nombre;

          if (!yaMostrado) {
            setMostrarSaludo(true);
            try {
              sessionStorage.setItem(GREETING_SESSION_KEY, data.nombre);
            } catch (_) {}
          }
        }
      } catch (_) {}
    },
    [pathname]
  );

  // Registrar acceso e identificar visitante en cada ruta
  useEffect(() => {
    consultarIdentidad(true, false);
  }, [consultarIdentidad]);

  // Autocerrar banner de saludo tras 6.5 segundos
  useEffect(() => {
    if (!mostrarSaludo) return;
    const t = setTimeout(() => setMostrarSaludo(false), 6500);
    return () => clearTimeout(t);
  }, [mostrarSaludo]);

  // Escuchar evento global para abrir panel de accesos desde cualquier parte
  useEffect(() => {
    const onOpen = () => setPanelAbierto(true);
    window.addEventListener("abrir-panel-accesos", onOpen);
    return () => window.removeEventListener("abrir-panel-accesos", onOpen);
  }, []);

  const incluyeNombre =
    Boolean(saludoPersonalizado && nombre) &&
    saludoYaIncluyeNombre(saludoPersonalizado!, nombre!);

  const tituloSaludo = !nombre
    ? ""
    : saludoPersonalizado && incluyeNombre
    ? saludoPersonalizado
    : `${obtenerSaludoSegunHora()}, ${nombre}!`;

  const subtituloSaludo =
    saludoPersonalizado && !incluyeNombre
      ? saludoPersonalizado
      : "Qué gusto verte en Fundamiga · Todo listo para trabajar";

  return (
    <VisitanteCtx.Provider
      value={{
        deviceId,
        nombre,
        saludoPersonalizado,
        ip,
        ciudad,
        dispositivo,
        navegador,
        reconocidoPor,
        tablasPendientes,
        abrirPanelAccesos: () => setPanelAbierto(true),
        refrescarIdentidad: () => consultarIdentidad(false, true),
      }}
    >
      {children}

      {/* Banner flotante elegante de saludo personalizado al ingresar */}
      <AnimatePresence>
        {mostrarSaludo && nombre && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            style={{
              position: "fixed",
              top: 18,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 1200,
              background: "linear-gradient(135deg, #065f46 0%, #059669 60%, #10b981 100%)",
              color: "#ffffff",
              borderRadius: 18,
              padding: "12px 18px",
              boxShadow: "0 18px 46px rgba(5, 150, 105, 0.35), 0 4px 12px rgba(0,0,0,0.12)",
              border: "1px solid rgba(255,255,255,0.28)",
              display: "flex",
              alignItems: "center",
              gap: 12,
              maxWidth: "min(460px, calc(100vw - 32px))",
            }}
          >
            <motion.div
              initial={{ scale: 0.72, rotate: -10 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 20, delay: 0.08 }}
              style={{
                width: 50,
                height: 50,
                borderRadius: "50%",
                overflow: "hidden",
                border: "2.5px solid rgba(255,255,255,0.92)",
                background: "#fff",
                boxShadow: "0 4px 14px rgba(0,0,0,0.22)",
                flexShrink: 0,
              }}
            >
              <img
                src="/amiga-avatar.webp"
                alt="Amiga IA Fundamiga"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  display: "block",
                }}
              />
            </motion.div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 900, lineHeight: 1.2 }}>
                {tituloSaludo}
              </div>
              <div
                style={{
                  fontSize: saludoPersonalizado && !incluyeNombre ? 12.5 : 11.5,
                  fontWeight: saludoPersonalizado && !incluyeNombre ? 600 : 500,
                  color: saludoPersonalizado && !incluyeNombre ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.88)",
                  marginTop: 2,
                }}
              >
                {subtituloSaludo}
              </div>
            </div>
            <button
              onClick={() => setMostrarSaludo(false)}
              title="Cerrar saludo"
              style={{
                background: "rgba(255,255,255,0.16)",
                border: "none",
                borderRadius: "50%",
                width: 26,
                height: 26,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                color: "#fff",
                flexShrink: 0,
              }}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal Panel de Visitantes, Equipos e IPs */}
      <PanelAccesos
        abierto={panelAbierto}
        onCerrar={() => setPanelAbierto(false)}
        deviceIdActual={deviceId}
        onCambioIdentidad={() => consultarIdentidad(false, true)}
      />
    </VisitanteCtx.Provider>
  );
}
