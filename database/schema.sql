-- =====================================================
-- Hermes Drop - Esquema de base de datos (PostgreSQL 13+)
-- Es idempotente: se puede ejecutar varias veces sin romper nada.
-- El servidor lo aplica solo al arrancar (backend/config/migrate.js),
-- pero también se puede pegar completo en pgAdmin > Query Tool.
-- =====================================================

CREATE TABLE IF NOT EXISTS drops (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code      VARCHAR(20)      NOT NULL UNIQUE,
  title            VARCHAR(80),
  message          TEXT             NOT NULL,
  image_data_url   TEXT,
  latitude         DOUBLE PRECISION NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
  longitude        DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_meters    INTEGER          NOT NULL DEFAULT 50 CHECK (radius_meters > 0),
  keyword_hash     TEXT,
  has_keyword      BOOLEAN          NOT NULL DEFAULT FALSE,
  expires_at       TIMESTAMPTZ      NOT NULL,
  is_active        BOOLEAN          NOT NULL DEFAULT TRUE,
  is_reported      BOOLEAN          NOT NULL DEFAULT FALSE,
  report_count     INTEGER          NOT NULL DEFAULT 0,
  creator_ip_hash  TEXT,
  created_at       TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

-- Columnas nuevas (v0.2): tipo de Drop, lecturas múltiples y token de autor
ALTER TABLE drops ADD COLUMN IF NOT EXISTS kind             VARCHAR(20) NOT NULL DEFAULT 'nota';
ALTER TABLE drops ADD COLUMN IF NOT EXISTS max_reads        INTEGER     NOT NULL DEFAULT 1;
ALTER TABLE drops ADD COLUMN IF NOT EXISTS read_count       INTEGER     NOT NULL DEFAULT 0;
ALTER TABLE drops ADD COLUMN IF NOT EXISTS owner_token_hash TEXT;

-- Índices
CREATE INDEX IF NOT EXISTS idx_drops_expires_at ON drops (expires_at);
CREATE INDEX IF NOT EXISTS idx_drops_active     ON drops (is_active, is_reported, expires_at);
CREATE INDEX IF NOT EXISTS idx_drops_created_at ON drops (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_drops_geo        ON drops (latitude, longitude);

-- Columnas nuevas (v0.3): pista pública, cápsula del tiempo, rastro y Drops secretos
ALTER TABLE drops ADD COLUMN IF NOT EXISTS hint      VARCHAR(140);
ALTER TABLE drops ADD COLUMN IF NOT EXISTS opens_at  TIMESTAMPTZ;
ALTER TABLE drops ADD COLUMN IF NOT EXISTS next_code VARCHAR(20);
ALTER TABLE drops ADD COLUMN IF NOT EXISTS unlisted  BOOLEAN NOT NULL DEFAULT FALSE;

-- Acuses de lectura y ecos: sobreviven al Drop (que se autodestruye) durante 30 días.
CREATE TABLE IF NOT EXISTS drop_reads (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code       VARCHAR(20) NOT NULL,
  owner_token_hash  TEXT,
  reply_token_hash  TEXT        NOT NULL,
  distance_meters   INTEGER     NOT NULL DEFAULT 0,
  reaction          VARCHAR(16),
  reply             VARCHAR(200),
  read_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  replied_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_drop_reads_code  ON drop_reads (public_code, read_at DESC);
CREATE INDEX IF NOT EXISTS idx_drop_reads_token ON drop_reads (reply_token_hash);
