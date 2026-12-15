-- =====================================================================
-- Palmarium Holding — DEMO top-up: brings the fake fingerprint punches
-- up to "now" without touching what is already there.
--   psql -h localhost -U postgres -d palmariom -f db/seed_today.sql
--   db/sync_demo.sh          # so the API recomputes presence / payroll
-- Safe to run several times a day (e.g. before each demo): it only adds
-- what is missing — days never seeded, exits of people who had only
-- punched in, and shifts that had not started at the previous run.
-- Needs the demo employees from db/seed_demo.sql.
-- =====================================================================
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users) THEN
    RAISE EXCEPTION 'no employees — run db/seed_demo.sql first';
  END IF;
END $$;

DO $$
DECLARE
  d         DATE;
  first_day DATE;
  u         RECORD;
  cols      TEXT[] := ARRAY['dim','lun','mar','mer','jeu','ven','sam'];
  shift     TEXT;
  t         TEXT;
  base_in   TIMESTAMP;
  base_out  TIMESTAMP;
  t_in      TIMESTAMP;
  t_out     TIMESTAMP;
  seeded_at TIMESTAMP;   -- when this day was last filled (NULL = never)
  n         INT;
  r         DOUBLE PRECISION;
  added     INT := 0;
  now_ts    TIMESTAMP := (now() AT TIME ZONE 'Africa/Tunis');
BEGIN
  -- Resume from the last day that has a punch table (it may be half filled).
  SELECT max(to_date(tablename, 'YYYY_MM_DD')) INTO first_day
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename ~ '^\d{4}_\d{2}_\d{2}$'
    AND to_date(tablename, 'YYYY_MM_DD') <= now_ts::date;
  first_day := GREATEST(COALESCE(first_day, date_trunc('month', now_ts)::date),
                        date_trunc('month', now_ts)::date);

  FOR d IN SELECT generate_series(first_day, now_ts::date, '1 day')::date LOOP
    t := public.ensure_punch_table(d);
    EXECUTE format('SELECT max(created_at) FROM public.%I', t) INTO seeded_at;

    FOR u IN SELECT us.*, s.is_fixed AS s_fixed, to_jsonb(s) AS sj
             FROM public.users us JOIN public.user_schedules s ON s.user_id = us.id
             ORDER BY us.id LOOP
      shift := u.sj ->> cols[EXTRACT(DOW FROM d)::int + 1];
      CONTINUE WHEN shift IS NULL OR shift = 'Repos';

      IF u.s_fixed THEN
        base_in := d + TIME '08:00';  base_out := d + TIME '17:00';
      ELSIF shift = 'Soir' THEN
        base_in := d + TIME '16:00';  base_out := d + TIME '23:00';
      ELSE
        base_in := d + TIME '07:00';  base_out := d + TIME '16:00';
      END IF;

      EXECUTE format('SELECT count(*) FROM public.%I WHERE user_id = $1', t) INTO n USING u.id;
      CONTINUE WHEN n >= 2;                                   -- day already complete

      t_out := base_out + make_interval(mins => floor(random() * 25)::int, secs => floor(random() * 60)::int);

      IF n = 1 THEN
        -- Punched in earlier; add the exit only if it could not exist at the last run
        -- (otherwise the missing exit was on purpose: "Pointage de sortie manquant").
        IF base_out + INTERVAL '25 minutes' > seeded_at AND t_out <= now_ts AND random() > 0.04 THEN
          EXECUTE format('INSERT INTO public.%I (zktime_id, username, device_time, user_id) VALUES ($1,$2,$3,$4)', t)
            USING u.zktime_id, u.username, t_out, u.id;
          added := added + 1;
        END IF;
        CONTINUE;
      END IF;

      -- No punch at all. If the shift had fully started at the last run, that is an absence: keep it.
      CONTINUE WHEN seeded_at IS NOT NULL AND base_in + INTERVAL '51 minutes' <= seeded_at;

      r := random();
      CONTINUE WHEN r < 0.06;                       -- ~6% : absent, no punch at all
      IF r < 0.24 THEN                              -- ~18% : late 4 to 50 min
        t_in := base_in + make_interval(mins => 4 + floor(random() * 47)::int, secs => floor(random() * 60)::int);
      ELSE                                          -- on time: 1 to 14 min early
        t_in := base_in - make_interval(mins => 1 + floor(random() * 14)::int, secs => floor(random() * 60)::int);
      END IF;

      IF t_in <= now_ts THEN
        EXECUTE format('INSERT INTO public.%I (zktime_id, username, device_time, user_id) VALUES ($1,$2,$3,$4)', t)
          USING u.zktime_id, u.username, t_in, u.id;
        added := added + 1;
      END IF;
      IF t_out <= now_ts AND random() > 0.04 THEN
        EXECUTE format('INSERT INTO public.%I (zktime_id, username, device_time, user_id) VALUES ($1,$2,$3,$4)', t)
          USING u.zktime_id, u.username, t_out, u.id;
        added := added + 1;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'demo top-up: % punches added from % to %', added, first_day, now_ts::date;
END $$;

-- ------------------------------------------- today's avance / prime
-- One pending advance request and one bonus dated today (added once per day).
INSERT INTO public.avances (montant, username, user_id, date, month, motif, statut)
SELECT 180, u.username, u.id, CURRENT_DATE, to_char(CURRENT_DATE, 'YYYY_MM'), 'Avance sur salaire', 'En attente'
FROM public.users u
WHERE u.zktime_id = 1 + (EXTRACT(DOY FROM CURRENT_DATE)::int % 14)
  AND NOT EXISTS (SELECT 1 FROM public.avances a WHERE a.date::date = CURRENT_DATE);

INSERT INTO public.extras (user_id, username, montant, date_extra, motif)
SELECT u.id, u.username, 50, CURRENT_DATE, 'Prime de rendement'
FROM public.users u
WHERE u.zktime_id = 1 + ((EXTRACT(DOY FROM CURRENT_DATE)::int + 5) % 14)
  AND NOT EXISTS (SELECT 1 FROM public.extras e WHERE e.date_extra::date = CURRENT_DATE);

COMMIT;
ANALYZE;
