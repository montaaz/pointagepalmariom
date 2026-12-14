-- =====================================================================
-- Palmariom Holding — schema (idempotent: safe to re-run)
--   psql -h localhost -U postgres -d palmariom -f db/schema.sql
--
-- Conventions: id SERIAL PRIMARY KEY, child rows reference users(id)
-- with ON DELETE CASCADE, every WHERE / JOIN / ORDER BY column used by
-- the API has a matching index.
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS public.users (
    id              SERIAL PRIMARY KEY,
    username        VARCHAR(255) NOT NULL,
    role            VARCHAR(100) NOT NULL,
    status          VARCHAR(50)  NOT NULL,
    zktime_id       INTEGER,
    "département"   VARCHAR(255),
    cin             VARCHAR(20),
    cnss            VARCHAR(20),
    phone           VARCHAR(20),
    email           VARCHAR(255),
    base_salary     NUMERIC,
    photo           TEXT,
    is_blocked      BOOLEAN DEFAULT FALSE,
    permissions     JSONB,
    nbmonth         INTEGER DEFAULT 30,
    cin_photo_front TEXT,
    cin_photo_back  TEXT,
    is_coupure      BOOLEAN DEFAULT FALSE,
    is_fixed        BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_username    ON public.users (username);
CREATE INDEX IF NOT EXISTS idx_users_departement ON public.users ("département", username);
CREATE INDEX IF NOT EXISTS idx_users_zktime_id   ON public.users (zktime_id) WHERE zktime_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_role        ON public.users (role);
CREATE INDEX IF NOT EXISTS idx_users_active      ON public.users (id) WHERE is_blocked = FALSE;

-- --------------------------------------------------------------- logins
CREATE TABLE IF NOT EXISTS public.logins (
    id          SERIAL PRIMARY KEY,
    username    VARCHAR(255) NOT NULL UNIQUE,
    password    VARCHAR(255) NOT NULL,
    role        VARCHAR(50)  NOT NULL,
    full_name   VARCHAR(100),
    permissions JSONB
);
CREATE INDEX IF NOT EXISTS idx_logins_username_lower ON public.logins (LOWER(username));

-- ------------------------------------------------------- user_schedules
CREATE TABLE IF NOT EXISTS public.user_schedules (
    user_id    INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    username   VARCHAR(255),
    dim VARCHAR(50), lun VARCHAR(50), mar VARCHAR(50), mer VARCHAR(50),
    jeu VARCHAR(50), ven VARCHAR(50), sam VARCHAR(50),
    is_coupure BOOLEAN DEFAULT FALSE,
    p1_in VARCHAR(10), p1_out VARCHAR(10), p2_in VARCHAR(10), p2_out VARCHAR(10),
    is_fixed   BOOLEAN DEFAULT FALSE,
    fixed_in VARCHAR(10), fixed_out VARCHAR(10),
    dim_in VARCHAR(10), dim_out VARCHAR(10),
    lun_in VARCHAR(10), lun_out VARCHAR(10),
    mar_in VARCHAR(10), mar_out VARCHAR(10),
    mer_in VARCHAR(10), mer_out VARCHAR(10),
    jeu_in VARCHAR(10), jeu_out VARCHAR(10),
    ven_in VARCHAR(10), ven_out VARCHAR(10),
    sam_in VARCHAR(10), sam_out VARCHAR(10)
);

-- -------------------------------------------------------------- absents
CREATE TABLE IF NOT EXISTS public.absents (
    id       SERIAL PRIMARY KEY,
    user_id  INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    username VARCHAR(255),
    date     TIMESTAMP NOT NULL,
    type     VARCHAR(50) NOT NULL,
    reason   TEXT,
    CONSTRAINT unique_user_date_absent UNIQUE (user_id, date)
);
CREATE INDEX IF NOT EXISTS idx_absents_date     ON public.absents (date);
CREATE INDEX IF NOT EXISTS idx_absents_user_day ON public.absents (user_id, (date::date));
CREATE INDEX IF NOT EXISTS idx_absents_day      ON public.absents ((date::date));

-- -------------------------------------------------------------- retards
CREATE TABLE IF NOT EXISTS public.retards (
    id       SERIAL PRIMARY KEY,
    user_id  INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    username VARCHAR(255),
    date     TIMESTAMP NOT NULL,
    reason   TEXT
);
-- required by the API: ON CONFLICT (user_id, (date::date))
CREATE UNIQUE INDEX IF NOT EXISTS unique_user_date_retard ON public.retards (user_id, (date::date));
CREATE INDEX IF NOT EXISTS idx_retards_user_id_date ON public.retards (user_id, date);
CREATE INDEX IF NOT EXISTS idx_retards_date         ON public.retards (date);
CREATE INDEX IF NOT EXISTS idx_retards_day          ON public.retards ((date::date));

-- -------------------------------------------------------------- avances
CREATE TABLE IF NOT EXISTS public.avances (
    id       SERIAL PRIMARY KEY,
    montant  NUMERIC(10,2) NOT NULL,
    username VARCHAR(255),
    user_id  INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    date     DATE NOT NULL,
    month    VARCHAR(20),
    motif    TEXT,
    statut   VARCHAR(50) DEFAULT 'En attente'
);
CREATE INDEX IF NOT EXISTS idx_avances_user_id_date ON public.avances (user_id, date);
CREATE INDEX IF NOT EXISTS idx_avances_date         ON public.avances (date DESC);
CREATE INDEX IF NOT EXISTS idx_avances_statut       ON public.avances (statut);

-- --------------------------------------------------------------- extras
CREATE TABLE IF NOT EXISTS public.extras (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    username   TEXT,
    montant    NUMERIC,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_extra DATE,
    motif      TEXT
);
CREATE INDEX IF NOT EXISTS idx_extras_user_id_date ON public.extras (user_id, date_extra);
CREATE INDEX IF NOT EXISTS idx_extras_date_extra   ON public.extras (date_extra DESC);

-- ------------------------------------------------------------ doublages
CREATE TABLE IF NOT EXISTS public.doublages (
    id       SERIAL PRIMARY KEY,
    user_id  INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
    username VARCHAR(100),
    montant  DOUBLE PRECISION,
    date     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_doublages_user_id_date ON public.doublages (user_id, date);
CREATE INDEX IF NOT EXISTS idx_doublages_date         ON public.doublages (date DESC);
CREATE INDEX IF NOT EXISTS idx_doublages_user_day     ON public.doublages (user_id, (date::date));

-- -------------------------------------------------------------- cardcin
CREATE TABLE IF NOT EXISTS public.cardcin (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
    cin_photo_front TEXT,
    cin_photo_back  TEXT,
    uploaded_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- -------------------------------------------------------- notifications
-- user_id can point to either logins or users (API convention) => no FK.
CREATE TABLE IF NOT EXISTS public.notifications (
    id          SERIAL PRIMARY KEY,
    type        VARCHAR(50)  NOT NULL,
    title       VARCHAR(255) NOT NULL,
    message     TEXT NOT NULL,
    "timestamp" TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    read        BOOLEAN DEFAULT FALSE,
    user_id     INTEGER,
    user_done   VARCHAR(255),
    url         TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_timestamp ON public.notifications ("timestamp" DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id   ON public.notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_id_desc   ON public.notifications (id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread    ON public.notifications (user_done, user_id) WHERE read = FALSE;

-- -------------------------------------------- device_stamps (ZKTeco sync)
CREATE TABLE IF NOT EXISTS public.device_stamps (
    type        VARCHAR(50) PRIMARY KEY,
    stamp_value INTEGER DEFAULT 0,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO public.device_stamps (type, stamp_value) VALUES ('ATTLOG', 0), ('OPERLOG', 0), ('BIODATA', 0)
ON CONFLICT (type) DO NOTHING;

-- ----------------------------------------------------------------------
-- Dynamic tables
--   "YYYY_MM_DD"          raw punches, one table per day (written by the
--                         ZKTeco sync service, read by the API)
--   paiecurrent_YYYY_MM   payroll, one table per month (created by the API)
-- The helpers below create them with the right SERIAL id + indexes.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_punch_table(p_day DATE) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE t TEXT := to_char(p_day, 'YYYY_MM_DD');
BEGIN
    EXECUTE format('CREATE TABLE IF NOT EXISTS public.%I (
        id          SERIAL PRIMARY KEY,
        zktime_id   INTEGER NOT NULL,
        username    VARCHAR(255) NOT NULL,
        device_time TIMESTAMP NOT NULL,
        user_id     INTEGER NOT NULL,
        created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (device_time)', 'idx_' || t || '_device_time', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (user_id, device_time)', 'idx_' || t || '_user_id', t);
    RETURN t;
END $$;

CREATE OR REPLACE FUNCTION public.ensure_payroll_table(p_month TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE t TEXT := 'paiecurrent_' || p_month;
BEGIN
    IF p_month !~ '^\d{4}_\d{2}$' THEN RAISE EXCEPTION 'month must be YYYY_MM, got %', p_month; END IF;
    EXECUTE format('CREATE TABLE IF NOT EXISTS public.%I (
        id          SERIAL PRIMARY KEY,
        user_id     INTEGER,
        username    VARCHAR(100),
        date        DATE,
        present     DOUBLE PRECISION DEFAULT 0,
        acompte     DOUBLE PRECISION DEFAULT 0,
        extra       DOUBLE PRECISION DEFAULT 0,
        prime       DOUBLE PRECISION DEFAULT 0,
        infraction  DOUBLE PRECISION DEFAULT 0,
        doublage    DOUBLE PRECISION DEFAULT 0,
        mise_a_pied DOUBLE PRECISION DEFAULT 0,
        retard      INTEGER DEFAULT 0,
        remarque    TEXT,
        clock_in    VARCHAR(50),
        clock_out   VARCHAR(50),
        updated     BOOLEAN DEFAULT FALSE,
        paid        BOOLEAN NOT NULL DEFAULT FALSE,
        p1_in VARCHAR(50), p1_out VARCHAR(50), p2_in VARCHAR(50), p2_out VARCHAR(50),
        salaire_net DOUBLE PRECISION DEFAULT 0,
        log         TEXT,
        block       BOOLEAN DEFAULT FALSE,
        UNIQUE (user_id, date)
    )', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (date)', 'idx_' || t || '_date', t);
    RETURN t;
END $$;

-- Current month payroll table + today's punch table, ready to use.
SELECT public.ensure_payroll_table(to_char(CURRENT_DATE, 'YYYY_MM'));
SELECT public.ensure_punch_table(CURRENT_DATE);

-- First administrator (change the password after first login: Gestion > Comptes).
INSERT INTO public.logins (username, password, role, full_name)
VALUES ('admin', 'Palmariom@2026', 'admin', 'Administrateur')
ON CONFLICT (username) DO NOTHING;

COMMIT;
ANALYZE;

-- ----------------------------------------------------------------------
-- Modules (AxiomTech): installation identity + installed module files.
-- The app also creates these on first use (lib/module-store.ts).
-- ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
    key        VARCHAR(100) PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.module_licenses (
    id            SERIAL PRIMARY KEY,
    license_id    VARCHAR(64) NOT NULL UNIQUE,
    client        VARCHAR(255) NOT NULL,
    modules       TEXT[] NOT NULL,
    issued_at     TIMESTAMP NOT NULL,
    expires_at    TIMESTAMP,
    max_employees INTEGER,
    payload       TEXT NOT NULL,
    signature     TEXT NOT NULL,
    installed_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    installed_by  VARCHAR(255)
);
CREATE INDEX IF NOT EXISTS idx_module_licenses_expires ON public.module_licenses (expires_at);

-- ----------------------------------------------------------------------
-- Espace employé (/espace) : accès des employés, Face ID, sessions, congés.
-- The app also creates these on first use (lib/espace.ts).
-- ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_accounts (
  user_id       INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  login         VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  must_change   BOOLEAN NOT NULL DEFAULT TRUE,
  face_vec      REAL[],
  face_at       TIMESTAMP,
  failed        INTEGER NOT NULL DEFAULT 0,
  locked_until  TIMESTAMP,
  last_login    TIMESTAMP,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_accounts_login ON public.employee_accounts (LOWER(login));
CREATE TABLE IF NOT EXISTS public.employee_sessions (
  id         SERIAL PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_id    INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind       VARCHAR(10) NOT NULL DEFAULT 'session',
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_employee_sessions_user ON public.employee_sessions (user_id);
CREATE TABLE IF NOT EXISTS public.admin_sessions (
  id         SERIAL PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  username   VARCHAR(255) NOT NULL,
  role       VARCHAR(50) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type          VARCHAR(40) NOT NULL,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  days          NUMERIC(5,1) NOT NULL,
  reason        TEXT,
  status        VARCHAR(20) NOT NULL DEFAULT 'En attente',
  paid          BOOLEAN,
  decided_by    VARCHAR(255),
  decided_at    TIMESTAMP,
  decision_note TEXT,
  absent_ids    INTEGER[] NOT NULL DEFAULT '{}',
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_leave_requests_user ON public.leave_requests (user_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON public.leave_requests (status, created_at DESC);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS conge_jours INTEGER;
ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS certificate TEXT;
ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS certificate_name VARCHAR(160);
ALTER TABLE public.logins ADD COLUMN IF NOT EXISTS departments TEXT[];
CREATE TABLE IF NOT EXISTS public.planning_changes (
  id          SERIAL PRIMARY KEY,
  source      VARCHAR(20) NOT NULL DEFAULT 'excel',
  label       VARCHAR(200),
  rows        JSONB NOT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'En attente',
  created_by  VARCHAR(255) NOT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  decided_by  VARCHAR(255),
  decided_at  TIMESTAMP,
  note        TEXT
);
CREATE INDEX IF NOT EXISTS idx_planning_changes_status ON public.planning_changes (status, created_at DESC);
