"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Periodo, Lote, ArchivoSubido } from "@/types";

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface AlertaConsecutivoIA {
  tipoId: string;
  tipoLabel: string;
  tipoNombre: string;
  faltantes: number[];
  repetidos: number[];
  presentes: number[];
}

/** Info para resaltar visualmente un elemento con un tooltip de la IA */
export interface HighlightInfo {
  tipoId?: string;         // qué tipo de doc resaltar (ej: "DS")
  loteId?: string;         // qué lote resaltar
  grupoNombre?: string;    // nombre del proveedor/grupo para destacar la pareja exacta
  mensaje: string;         // texto del tooltip
  tipo: "pareja_incompleta" | "consecutivo" | "tipo_faltante" | "general";
}

export type VistaActual = "inicio" | "periodo" | "legal";

export interface ContextoAsistente {
  periodos: Periodo[];
  periodoActivoId: string | null;
  vistaActual: VistaActual;
  alertasConsecutivos: AlertaConsecutivoIA[];
  highlightInfo: HighlightInfo | null;
  /** Navega al período, lote y/o tipo de documento indicados */
  navegarA: (loteId?: string | null, tipoId?: string | null, periodoId?: string | null) => void;
  /** Resalta un elemento con un tooltip de la IA */
  setHighlight: (info: HighlightInfo | null) => void;
  /** Navegación a vistas especiales */
  abrirBibliotecaLegal?: () => void;
  irInicio?: () => void;
  /** Mutaciones reales del gestor disponibles para la IA */
  crearPeriodo?: (mes: number, anio: number) => Promise<Periodo>;
  crearLote?: (
    periodoId: string,
    datos: Pick<Lote, "proveedor" | "referencia" | "tipoPago">
  ) => Promise<Lote>;
  agregarArchivo?: (
    periodoId: string,
    loteId: string,
    tipoId: string,
    archivo: ArchivoSubido
  ) => Promise<void>;
}

const defaultCtx: ContextoAsistente = {
  periodos: [],
  periodoActivoId: null,
  vistaActual: "inicio",
  alertasConsecutivos: [],
  highlightInfo: null,
  navegarA: () => {},
  setHighlight: () => {},
};

const AsistenteCtx = createContext<ContextoAsistente>(defaultCtx);

export function useAsistenteContext() {
  return useContext(AsistenteCtx);
}

// ─── Provider ─────────────────────────────────────────────────────────────────

interface Props {
  children: ReactNode;
  periodos: Periodo[];
  periodoActivoId: string | null;
  vistaActual?: VistaActual;
  alertasConsecutivos: AlertaConsecutivoIA[];
  highlightInfo: HighlightInfo | null;
  onNavegar: (loteId?: string | null, tipoId?: string | null, periodoId?: string | null) => void;
  onSetHighlight: (info: HighlightInfo | null) => void;
  onAbrirBibliotecaLegal?: () => void;
  onIrInicio?: () => void;
  onCrearPeriodo?: (mes: number, anio: number) => Promise<Periodo>;
  onCrearLote?: (
    periodoId: string,
    datos: Pick<Lote, "proveedor" | "referencia" | "tipoPago">
  ) => Promise<Lote>;
  onAgregarArchivo?: (
    periodoId: string,
    loteId: string,
    tipoId: string,
    archivo: ArchivoSubido
  ) => Promise<void>;
}

export function AsistenteProvider({
  children,
  periodos,
  periodoActivoId,
  vistaActual = "inicio",
  alertasConsecutivos,
  highlightInfo,
  onNavegar,
  onSetHighlight,
  onAbrirBibliotecaLegal,
  onIrInicio,
  onCrearPeriodo,
  onCrearLote,
  onAgregarArchivo,
}: Props) {
  return (
    <AsistenteCtx.Provider
      value={{
        periodos,
        periodoActivoId,
        vistaActual,
        alertasConsecutivos,
        highlightInfo,
        navegarA: onNavegar,
        setHighlight: onSetHighlight,
        abrirBibliotecaLegal: onAbrirBibliotecaLegal,
        irInicio: onIrInicio,
        crearPeriodo: onCrearPeriodo,
        crearLote: onCrearLote,
        agregarArchivo: onAgregarArchivo,
      }}
    >
      {children}
    </AsistenteCtx.Provider>
  );
}
