-- =====================================================================
-- Palmariom Holding — DEMO data (fake employees + fingerprint punches
-- for the current month, from the 1st up to now).
--   psql -h localhost -U postgres -d palmariom -f db/seed_demo.sql
-- Refuses to run if employees already exist. To wipe: db/reset_demo.sql
-- After seeding, open the app (or run db/sync_demo.sh) so the API
-- computes presence / retards / absences / payroll from the punches.
-- =====================================================================
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.users) THEN
    RAISE EXCEPTION 'users table is not empty — run db/reset_demo.sql first if you really want demo data';
  END IF;
END $$;

SELECT setseed(0.42);

-- ------------------------------------------------------------ employees
INSERT INTO public.users (username, role, status, zktime_id, "département", cin, cnss, phone, email, base_salary, nbmonth, is_fixed)
VALUES
 ('Ahmed Ben Salah',    'user',    'Active',  1, 'Direction',            '09812345', '12345678-01', '20111222', 'ahmed.bensalah@palmariom.demo',   3200, 26, TRUE),
 ('Sarra Trabelsi',     'manager', 'Active',  2, 'Ressources Humaines',  '09823456', '12345678-02', '22333444', 'sarra.trabelsi@palmariom.demo',   2400, 26, TRUE),
 ('Mohamed Gharbi',     'user',    'Active',  3, 'Finance',              '09834567', '12345678-03', '23444555', 'mohamed.gharbi@palmariom.demo',   2100, 26, TRUE),
 ('Ines Jaziri',        'user',    'Active',  4, 'Finance',              '09845678', '12345678-04', '24555666', 'ines.jaziri@palmariom.demo',      1900, 26, TRUE),
 ('Youssef Hammami',    'user',    'Active',  5, 'Commercial',           '09856789', '12345678-05', '25666777', 'youssef.hammami@palmariom.demo',  1700, 26, FALSE),
 ('Amira Chebbi',       'user',    'Active',  6, 'Commercial',           '09867890', NULL,          '26777888', 'amira.chebbi@palmariom.demo',     1650, 26, FALSE),
 ('Karim Bouazizi',     'user',    'Active',  7, 'Commercial',           '09878901', '12345678-07', '27888999', 'karim.bouazizi@palmariom.demo',   1600, 26, FALSE),
 ('Nour Mansouri',      'user',    'Active',  8, 'Logistique',           '09889012', '12345678-08', '28999000', 'nour.mansouri@palmariom.demo',    1400, 26, FALSE),
 ('Hatem Khelifi',      'user',    'Active',  9, 'Logistique',           '09890123', NULL,          '29000111', 'hatem.khelifi@palmariom.demo',    1350, 26, FALSE),
 ('Rim Sassi',          'user',    'Active', 10, 'Logistique',           '09801234', '12345678-10', '50111222', 'rim.sassi@palmariom.demo',        1300, 26, FALSE),
 ('Walid Dridi',        'user',    'Active', 11, 'Sécurité',             '09811111', '12345678-11', '52222333', 'walid.dridi@palmariom.demo',      1200, 30, FALSE),
 ('Fares Mejri',        'user',    'Active', 12, 'Sécurité',             '09822222', NULL,          '53333444', 'fares.mejri@palmariom.demo',      1200, 30, FALSE),
 ('Salma Ayari',        'user',    'Active', 13, 'Accueil',              '09833333', '12345678-13', '54444555', 'salma.ayari@palmariom.demo',      1250, 26, FALSE),
 ('Bilel Zouari',       'user',    'Active', 14, 'Maintenance',          '09844444', '12345678-14', '55555666', 'bilel.zouari@palmariom.demo',     1450, 26, FALSE);

-- ------------------------------------------------------------ schedules
-- Fixed office hours (08:00-17:00, Sunday off) for Direction / RH / Finance.
INSERT INTO public.user_schedules (user_id, username, dim, lun, mar, mer, jeu, ven, sam, is_fixed, fixed_in, fixed_out)
SELECT id, username, 'Repos', 'Matin', 'Matin', 'Matin', 'Matin', 'Matin', 'Matin', TRUE, '08:00', '17:00'
FROM public.users WHERE is_fixed;

-- Shift workers (7/7 service): Matin (07:00) or Soir (16:00), one rotating rest day each.
INSERT INTO public.user_schedules (user_id, username, dim, lun, mar, mer, jeu, ven, sam)
SELECT id, username,
       CASE WHEN zktime_id % 3 = 0 THEN 'Soir' ELSE 'Matin' END,                                             -- dim
       CASE WHEN zktime_id % 3 = 0 THEN 'Repos' ELSE 'Matin' END,                                            -- lun
       CASE WHEN zktime_id % 3 = 1 THEN 'Repos' WHEN zktime_id % 2 = 0 THEN 'Matin' ELSE 'Soir' END,          -- mar
       CASE WHEN zktime_id % 3 = 2 THEN 'Repos' WHEN zktime_id % 2 = 0 THEN 'Matin' ELSE 'Soir' END,          -- mer
       CASE WHEN zktime_id % 2 = 0 THEN 'Soir'  ELSE 'Matin' END,                                            -- jeu
       CASE WHEN zktime_id % 2 = 0 THEN 'Soir'  ELSE 'Matin' END,                                            -- ven
       'Matin'                                                                                                -- sam
FROM public.users WHERE NOT is_fixed;

-- -------------------------------------------------- fingerprint punches
-- One table per day ("YYYY_MM_DD"), exactly like the ZKTeco sync writes.
DO $$
DECLARE
  d        DATE;
  u        RECORD;
  cols     TEXT[] := ARRAY['dim','lun','mar','mer','jeu','ven','sam'];
  shift    TEXT;
  t        TEXT;
  t_in     TIMESTAMP;
  t_out    TIMESTAMP;
  r        DOUBLE PRECISION;
  now_ts   TIMESTAMP := (now() AT TIME ZONE 'Africa/Tunis');
BEGIN
  FOR d IN SELECT generate_series(date_trunc('month', now_ts)::date, now_ts::date, '1 day')::date LOOP
    t := public.ensure_punch_table(d);
    FOR u IN SELECT us.*, s.is_fixed AS s_fixed, s.fixed_in, s.fixed_out, to_jsonb(s) AS sj
             FROM public.users us JOIN public.user_schedules s ON s.user_id = us.id LOOP
      shift := u.sj ->> cols[EXTRACT(DOW FROM d)::int + 1];
      CONTINUE WHEN shift IS NULL OR shift = 'Repos';

      r := random();
      CONTINUE WHEN r < 0.06;                       -- ~6% : absent, no punch at all

      IF u.s_fixed THEN
        t_in := d + TIME '08:00';  t_out := d + TIME '17:00';
      ELSIF shift = 'Soir' THEN
        t_in := d + TIME '16:00';  t_out := d + TIME '23:00';
      ELSE
        t_in := d + TIME '07:00';  t_out := d + TIME '16:00';
      END IF;

      IF r < 0.24 THEN                              -- ~18% : late 4 to 50 min
        t_in := t_in + make_interval(mins => 4 + floor(random() * 47)::int, secs => floor(random() * 60)::int);
      ELSE                                          -- on time: 1 to 14 min early
        t_in := t_in - make_interval(mins => 1 + floor(random() * 14)::int, secs => floor(random() * 60)::int);
      END IF;
      t_out := t_out + make_interval(mins => floor(random() * 25)::int, secs => floor(random() * 60)::int);

      IF t_in <= now_ts THEN
        EXECUTE format('INSERT INTO public.%I (zktime_id, username, device_time, user_id) VALUES ($1,$2,$3,$4)', t)
          USING u.zktime_id, u.username, t_in, u.id;
      END IF;
      -- exit punch (skipped ~4% of the time => "Pointage de sortie manquant")
      IF t_out <= now_ts AND random() > 0.04 THEN
        EXECUTE format('INSERT INTO public.%I (zktime_id, username, device_time, user_id) VALUES ($1,$2,$3,$4)', t)
          USING u.zktime_id, u.username, t_out, u.id;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- ------------------------------------------- avances / primes / doublage
INSERT INTO public.avances (montant, username, user_id, date, month, motif, statut)
SELECT v.montant, u.username, u.id, date_trunc('month', CURRENT_DATE)::date + v.day_offset,
       to_char(CURRENT_DATE, 'YYYY_MM'), v.motif, v.statut
FROM (VALUES (5, 200, 1, 'Avance sur salaire', 'Validé'),
             (8, 150, 2, 'Avance sur salaire', 'Validé'),
             (11, 100, 3, 'Urgence familiale',  'En attente'),
             (13, 120, 4, 'Avance sur salaire', 'Payé')) AS v(zk, montant, day_offset, motif, statut)
JOIN public.users u ON u.zktime_id = v.zk
WHERE date_trunc('month', CURRENT_DATE)::date + v.day_offset <= CURRENT_DATE;

INSERT INTO public.extras (user_id, username, montant, date_extra, motif)
SELECT u.id, u.username, v.montant, date_trunc('month', CURRENT_DATE)::date + v.day_offset, v.motif
FROM (VALUES (3, 80, 1, 'Prime de rendement'),
             (7, 60, 2, 'Prime commerciale'),
             (14, 40, 3, 'Extra intervention week-end')) AS v(zk, montant, day_offset, motif)
JOIN public.users u ON u.zktime_id = v.zk
WHERE date_trunc('month', CURRENT_DATE)::date + v.day_offset <= CURRENT_DATE;

INSERT INTO public.doublages (user_id, username, montant, date)
SELECT u.id, u.username, 45, date_trunc('month', CURRENT_DATE) + INTERVAL '2 days 12 hours'
FROM public.users u WHERE u.zktime_id = 11 AND date_trunc('month', CURRENT_DATE)::date + 2 <= CURRENT_DATE;

COMMIT;
ANALYZE;
