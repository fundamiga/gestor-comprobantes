-- ============================================================================
-- Tablas para Reconocimiento de Visitantes (Dispositivo + IP) y Bitácora
-- Ejecutar en el SQL Editor del proyecto Supabase del Gestor de Comprobantes
-- (cffsosbcmmeabiftjzyg.supabase.co)
-- ============================================================================

CREATE TABLE IF NOT EXISTS dispositivos_conocidos (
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
CREATE POLICY "Public Access Dispositivos"
  ON dispositivos_conocidos
  FOR ALL
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Public Access Historial" ON historial_accesos;
CREATE POLICY "Public Access Historial"
  ON historial_accesos
  FOR ALL
  USING (true)
  WITH CHECK (true);
