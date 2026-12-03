export interface CuentaCobroAccion {
  nombre: string;
  cedula: string;
  valor: number;
  concepto: string;
  fecha: string;
  firmaUrl: string | null;
  destinoPeriodoId?: string;
  destinoLoteId?: string;
  destinoTipoId?: string;
  destinoGrupoId?: string;
  destinoGrupoNombre?: string;
}

export interface ContratoAccion {
  tipoContrato: "auxiliar" | "supervisor";
  nombreContratista: string;
  cedulaContratista: string;
  expedidaEn: string;
  domicilioContratista: string;
  direccionContratista: string;
  telefonoContratista: string;
  emailContratista: string;
  formaPago: string;
  duracionTexto: string;
  fechaInicioTexto: string;
  fechaFinTexto: string;
  valorMensualNumero: string;
  valorMensualLetras: string;
  valorQuincenalNumero: string;
  valorQuincenalLetras: string;
}

export interface NavegacionAccion {
  destino: "carpeta" | "inicio" | "biblioteca_legal" | "generar_cuenta_cobro" | "crear_contrato";
  periodoId?: string | null;
  loteId?: string | null;
  tipoId?: string | null;
  label: string;
  alerta?: {
    mensaje: string;
    tipo: "pareja_incompleta" | "consecutivo" | "tipo_faltante" | "general";
    grupoNombre?: string;
  };
}

export interface CrearRegistroAccion {
  tipoRegistro: "periodo" | "lote";
  mes?: number;
  anio?: number;
  periodoId?: string;
  proveedor?: string;
  referencia?: string;
  tipoPago?: string;
}

export interface DocumentoEncontradoAccion {
  nombre: string;
  url: string;
  tipo: string;
  periodoId: string;
  periodoNombre: string;
  loteId: string;
  loteProveedor: string;
  tipoId: string;
  tipoLabel: string;
  grupoId?: string;
  grupoNombre?: string;
  parejaCompleta?: boolean;
}

export interface TrabajadorEncontradoAccion {
  nombre: string;
  cedula: string;
  cargo?: string;
  tieneFirma: boolean;
  firmaUrl: string | null;
}

export interface FirmaMejoradaAccion {
  nombre: string;
  publicId: string;
  urlAnterior: string;
  urlNueva: string;
  width: number;
  height: number;
  resumenAjustes: string;
}

export interface InformeAuditoriaPayload {
  titulo: string;
  subtitulo: string;
  fechaGeneracion: string;
  resumenGeneral: {
    totalPeriodos: number;
    totalLotes: number;
    totalArchivos: number;
    lotesCompletos: number;
    lotesIncompletos: number;
    parejasIncompletasTotal: number;
    saltosConsecutivosTotal: number;
  };
  seccionesConsecutivos: {
    periodo: string;
    tipoId: string;
    tipoLabel: string;
    rango: string;
    totalPresentes: number;
    faltantesTexto: string;
    faltantesCount: number;
    repetidosTexto: string;
  }[];
  saltosIntermensuales: {
    tipoLabel: string;
    desdePeriodo: string;
    hastaPeriodo: string;
    cierreAnterior: number;
    aperturaActual: number;
    rangoFaltante: string;
    faltantesCount: number;
  }[];
  parejasIncompletas: {
    periodo: string;
    lote: string;
    tipoId: string;
    pareja: string;
    archivoPresente: string;
  }[];
  firmasPendientes?: string[];
}

export interface AccionesRecolectadas {
  navegacion?: NavegacionAccion;
  cuentasCobro: CuentaCobroAccion[];
  contratos: ContratoAccion[];
  crearRegistros: CrearRegistroAccion[];
  documentosEncontrados: DocumentoEncontradoAccion[];
  trabajadoresEncontrados: TrabajadorEncontradoAccion[];
  firmasMejoradas: FirmaMejoradaAccion[];
  informeAuditoria?: InformeAuditoriaPayload;
  herramientasUsadas: { nombre: string; etiqueta: string; detalle?: string }[];
}
