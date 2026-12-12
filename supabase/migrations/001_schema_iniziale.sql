-- Partita • dati condivisi e accesso ai gruppi
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------------------------------------------------------------------
-- 1. Profili, gruppi, membri
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nickname        TEXT NOT NULL CHECK (char_length(nickname) BETWEEN 2 AND 30),
    avatar          TEXT,                                   -- id del pupazzetto o URL
    preferred_role  TEXT CHECK (preferred_role IN ('portiere','difensore','centrocampista','attaccante','jolly')),
    shirt_number    SMALLINT CHECK (shirt_number BETWEEN 0 AND 99),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.groups (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
    invite_code  TEXT UNIQUE NOT NULL DEFAULT encode(extensions.gen_random_bytes(6), 'hex'),
    created_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.group_members (
    group_id   UUID NOT NULL REFERENCES public.groups(id)   ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
    joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON public.group_members (user_id);

-- ---------------------------------------------------------------------
-- 2. Campi (salvati per gruppo, riusabili tra partite)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fields (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    address     TEXT,
    lat         DOUBLE PRECISION CHECK (lat BETWEEN -90 AND 90),
    lng         DOUBLE PRECISION CHECK (lng BETWEEN -180 AND 180),
    surface     TEXT,                                       -- erba sintetica, parquet…
    notes       TEXT,
    created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS fields_group_idx ON public.fields (group_id);

-- ---------------------------------------------------------------------
-- 3. Partite
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.matches (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id          UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    created_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    format            SMALLINT NOT NULL CHECK (format IN (5,6,7,8,11)),   -- giocatori per squadra
    capacity          SMALLINT GENERATED ALWAYS AS (format * 2) STORED,
    starts_at         TIMESTAMPTZ NOT NULL,
    duration_min      SMALLINT NOT NULL DEFAULT 60 CHECK (duration_min BETWEEN 20 AND 240),
    field_id          UUID REFERENCES public.fields(id) ON DELETE SET NULL,
    -- copia del campo al momento della partita (il campo salvato può cambiare)
    field_name        TEXT NOT NULL,
    field_address     TEXT,
    field_lat         DOUBLE PRECISION,
    field_lng         DOUBLE PRECISION,
    price_per_person  NUMERIC(6,2) CHECK (price_per_person >= 0),
    payment_url       TEXT CHECK (payment_url IS NULL OR payment_url ~ '^https://[^[:space:]]+$'),
    shirt_color_a     TEXT CHECK (shirt_color_a ~ '^#[0-9A-Fa-f]{6}$') NOT NULL DEFAULT '#ffffff',      -- colore maglia squadra A
    shirt_color_b     TEXT CHECK (shirt_color_b ~ '^#[0-9A-Fa-f]{6}$') NOT NULL DEFAULT '#1f2937',      -- colore maglia squadra B
    gk_rotation_min   SMALLINT NOT NULL DEFAULT 5 CHECK (gk_rotation_min BETWEEN 1 AND 30),
    status            TEXT NOT NULL DEFAULT 'scheduled'
                      CHECK (status IN ('scheduled','cancelled','played')),
    -- aumenta a ogni cambio di orario o campo: chi ha confermato una versione
    -- precedente deve riconfermare
    revision          INTEGER NOT NULL DEFAULT 1,
    score_a           SMALLINT CHECK (score_a >= 0),
    score_b           SMALLINT CHECK (score_b >= 0),
    notes             TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS matches_group_starts_idx ON public.matches (group_id, starts_at DESC);

-- Iscrizioni. Niente "forse": o confermi, o sei in lista d'attesa, o hai detto no.
CREATE TABLE IF NOT EXISTS public.match_players (
    match_id            UUID NOT NULL REFERENCES public.matches(id)  ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status              TEXT NOT NULL CHECK (status IN ('confirmed','waitlist','declined','needs_reconfirm')),
    confirmed_revision  INTEGER,                            -- revisione della partita confermata
    waitlist_since      TIMESTAMPTZ,                        -- ordine della lista d'attesa
    team                CHAR(1) CHECK (team IN ('A','B')),
    pitch_role          TEXT,                               -- POR, DC, TS, CC, ATT…
    pitch_x             REAL CHECK (pitch_x BETWEEN 0 AND 1), -- posizione sul campo disegnato
    pitch_y             REAL CHECK (pitch_y BETWEEN 0 AND 1),
    paid                BOOLEAN NOT NULL DEFAULT FALSE,     -- spunta manuale, il pagamento è esterno
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (match_id, user_id)
);
CREATE INDEX IF NOT EXISTS match_players_user_idx ON public.match_players (user_id);
CREATE INDEX IF NOT EXISTS match_players_waitlist_idx ON public.match_players (match_id, waitlist_since) WHERE status = 'waitlist';

-- Modulo scelto per ciascuna squadra (es. "2-1-1" nel calcio a 5)
CREATE TABLE IF NOT EXISTS public.match_lineups (
    match_id   UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    team       CHAR(1) NOT NULL CHECK (team IN ('A','B')),
    formation  TEXT NOT NULL,
    PRIMARY KEY (match_id, team)
);

-- Turni in porta generati a caso (un turno ogni gk_rotation_min minuti)
CREATE TABLE IF NOT EXISTS public.goalkeeper_turns (
    match_id    UUID NOT NULL REFERENCES public.matches(id)  ON DELETE CASCADE,
    team        CHAR(1) NOT NULL CHECK (team IN ('A','B')),
    turn_index  SMALLINT NOT NULL CHECK (turn_index >= 0),
    user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    start_min   SMALLINT NOT NULL,
    PRIMARY KEY (match_id, team, turn_index)
);

-- Eventi della partita: gol, assist, autogol
CREATE TABLE IF NOT EXISTS public.match_events (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id     UUID NOT NULL REFERENCES public.matches(id)  ON DELETE CASCADE,
    type         TEXT NOT NULL CHECK (type IN ('goal','own_goal')),
    team         CHAR(1) NOT NULL CHECK (team IN ('A','B')),   -- squadra che segna
    scorer_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assist_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    minute       SMALLINT CHECK (minute >= 0),
    created_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (assist_id IS NULL OR assist_id <> scorer_id)
);
CREATE INDEX IF NOT EXISTS match_events_match_idx ON public.match_events (match_id);

-- Attività da orologio (FIT/GPX caricati, o Garmin in futuro)
CREATE TABLE IF NOT EXISTS public.match_activities (
    match_id      UUID NOT NULL REFERENCES public.matches(id)  ON DELETE CASCADE,
    user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    source        TEXT NOT NULL CHECK (source IN ('fit','gpx','garmin','manual')),
    distance_m    INTEGER CHECK (distance_m >= 0),
    duration_s    INTEGER CHECK (duration_s >= 0),
    avg_hr        SMALLINT,
    max_speed_kmh REAL,
    sprints       SMALLINT,
    -- punti normalizzati sul rettangolo del campo (0..1) per la heatmap,
    -- già sottocampionati: mai la traccia GPS grezza con coordinate reali
    heat_points   JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (match_id, user_id)
);

-- ---------------------------------------------------------------------
-- 4. Notifiche e push (stesso schema di traccia-libri-sito, adattato)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN (
                    'match_created','spot_free','match_full','promoted_from_waitlist',
                    'match_changed','match_cancelled','reminder','lineup_ready','result')),
    match_id    UUID REFERENCES public.matches(id) ON DELETE CASCADE,
    group_id    UUID REFERENCES public.groups(id)  ON DELETE CASCADE,
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    endpoint    TEXT NOT NULL UNIQUE,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    user_agent  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

-- Chiavi VAPID e segreto del webhook: RLS senza policy, solo database/Edge Function
CREATE TABLE IF NOT EXISTS public.push_config (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);

-- ---------------------------------------------------------------------
-- 5. Funzioni di supporto per le policy
-- ---------------------------------------------------------------------
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
-- Solo le facciate senza privilegi elevati sono visibili a PostgREST.
CREATE FUNCTION private.expose(f regprocedure) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE r record;
BEGIN
  SELECT proname,pg_get_function_arguments(oid) args,pg_get_function_result(oid) result,
    (SELECT string_agg('$'||i,',') FROM generate_series(1,pronargs) i) params,
    pg_get_function_identity_arguments(oid) identity_args
    INTO STRICT r FROM pg_proc WHERE oid=f AND pronamespace='private'::regnamespace;
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon',f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f);
  EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE sql SECURITY INVOKER SET search_path=public AS %L',
    r.proname,r.args,r.result,format('SELECT private.%I(%s)',r.proname,r.params));
  EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon',r.proname,r.identity_args);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated',r.proname,r.identity_args);
END $$;
REVOKE ALL ON FUNCTION private.expose(regprocedure) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_group_member(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = (select auth.uid()));
$$;

CREATE OR REPLACE FUNCTION private.is_group_admin(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = (select auth.uid()) AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION private.match_group(p_match UUID)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT group_id FROM matches WHERE id = p_match AND private.is_group_member(group_id);
$$;

-- ---------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------
ALTER TABLE public.profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fields             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_players      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_lineups      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goalkeeper_turns   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_events       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_activities   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_config        ENABLE ROW LEVEL SECURITY;

-- profiles: chi condivide un gruppo con me può vedermi; modifico solo il mio
CREATE POLICY "profiles: lettura compagni" ON public.profiles FOR SELECT TO authenticated
    USING (id = (select auth.uid()) OR EXISTS (
        SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id
        WHERE a.user_id = (select auth.uid()) AND b.user_id = profiles.id));
CREATE POLICY "profiles: modifico il mio" ON public.profiles FOR UPDATE TO authenticated
    USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));

CREATE POLICY "groups: lettura membri" ON public.groups FOR SELECT TO authenticated
    USING (private.is_group_member(id));
CREATE POLICY "group_members: lettura membri" ON public.group_members FOR SELECT TO authenticated
    USING (private.is_group_member(group_id));
CREATE POLICY "fields: lettura membri" ON public.fields FOR SELECT TO authenticated
    USING (private.is_group_member(group_id));
CREATE POLICY "fields: creazione membri" ON public.fields FOR INSERT TO authenticated
    WITH CHECK (private.is_group_member(group_id) AND created_by = (select auth.uid()));
CREATE POLICY "matches: lettura membri" ON public.matches FOR SELECT TO authenticated
    USING (private.is_group_member(group_id));
-- controllo dei posti deve essere atomico. Squadre e posizioni le aggiorna
CREATE POLICY "match_players: lettura membri" ON public.match_players FOR SELECT TO authenticated
    USING (private.is_group_member(private.match_group(match_id)));
REVOKE INSERT, UPDATE, DELETE ON public.match_players FROM anon, authenticated;

CREATE POLICY "match_lineups: lettura" ON public.match_lineups FOR SELECT TO authenticated
    USING (private.is_group_member(private.match_group(match_id)));
CREATE POLICY "goalkeeper_turns: lettura" ON public.goalkeeper_turns FOR SELECT TO authenticated
    USING (private.is_group_member(private.match_group(match_id)));
CREATE POLICY "match_events: lettura" ON public.match_events FOR SELECT TO authenticated
    USING (private.is_group_member(private.match_group(match_id)));
-- attività: le vedono i membri del gruppo, le scrive solo il proprietario
CREATE POLICY "match_activities: lettura" ON public.match_activities FOR SELECT TO authenticated
    USING (private.is_group_member(private.match_group(match_id)));
-- notifiche: leggo e segno lette le mie; le crea solo il database
CREATE POLICY "notifications: lettura proprie" ON public.notifications FOR SELECT TO authenticated
    USING (user_id = (select auth.uid()));
CREATE POLICY "notifications: segna lette" ON public.notifications FOR UPDATE TO authenticated
    USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
REVOKE INSERT, UPDATE ON public.notifications FROM anon, authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

CREATE POLICY "push_subscriptions: lettura proprie" ON public.push_subscriptions FOR SELECT TO authenticated
    USING (user_id = (select auth.uid()));
CREATE POLICY "push_subscriptions: elimina proprie" ON public.push_subscriptions FOR DELETE TO authenticated
    USING (user_id = (select auth.uid()));
REVOKE INSERT, UPDATE ON public.push_subscriptions FROM anon, authenticated;

REVOKE ALL ON public.push_config FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. RPC principali
-- ---------------------------------------------------------------------

-- Entra in un gruppo con il codice invito
CREATE OR REPLACE FUNCTION private.join_group(p_code TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_group UUID;
BEGIN
    IF (select auth.uid()) IS NULL THEN RAISE EXCEPTION 'Accesso richiesto'; END IF;
    SELECT id INTO v_group FROM groups WHERE invite_code = lower(trim(p_code));
    IF v_group IS NULL THEN RAISE EXCEPTION 'Codice invito non valido'; END IF;
    INSERT INTO group_members (group_id, user_id) VALUES (v_group, (select auth.uid()))
    ON CONFLICT DO NOTHING;
    RETURN v_group;
END; $$;

-- Chi crea un gruppo ne diventa admin
CREATE OR REPLACE FUNCTION private.on_group_created()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    INSERT INTO group_members (group_id, user_id, role) VALUES (NEW.id, NEW.created_by, 'admin')
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS groups_add_creator ON public.groups;
CREATE TRIGGER groups_add_creator AFTER INSERT ON public.groups
    FOR EACH ROW EXECUTE FUNCTION private.on_group_created();

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC,anon,authenticated;
GRANT SELECT ON profiles,groups,group_members,fields,matches,match_players,match_lineups,
 goalkeeper_turns,match_events,match_activities,notifications,push_subscriptions TO authenticated;
GRANT UPDATE(nickname,avatar,preferred_role,shirt_number) ON profiles TO authenticated;
GRANT UPDATE(read_at) ON notifications TO authenticated;
GRANT DELETE ON push_subscriptions TO authenticated;
GRANT INSERT(group_id,name,address,lat,lng,created_by) ON fields TO authenticated;
REVOKE ALL ON FUNCTION private.on_group_created() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.is_group_member(uuid),private.is_group_admin(uuid),private.match_group(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.is_group_member(uuid),private.is_group_admin(uuid),private.match_group(uuid) TO authenticated;
SELECT private.expose('private.join_group(text)');
CREATE INDEX ON groups(created_by);
CREATE INDEX ON fields(created_by);
CREATE INDEX ON matches(created_by);
CREATE INDEX ON matches(field_id);
CREATE INDEX ON goalkeeper_turns(user_id);
CREATE INDEX ON match_events(scorer_id);
CREATE INDEX ON match_events(assist_id);
CREATE INDEX ON match_events(created_by);
CREATE INDEX ON match_activities(user_id);
CREATE INDEX ON notifications(match_id);
CREATE INDEX ON notifications(group_id);
