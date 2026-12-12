-- =====================================================================
-- PARTITA — Migration 001: schema iniziale (PROPOSTA)
--
-- Base da cui partire, non ancora applicata al progetto Supabase.
-- Codex può modificarla prima di applicarla (supabase db push oppure
-- SQL Editor). Dopo la prima applicazione: solo migration nuove, mai
-- riscrivere questa.
--
-- Convenzioni (le stesse di traccia-libri-sito):
--  - RLS attiva su ogni tabella, policy esplicite per ruolo `authenticated`
--  - operazioni delicate (iscrizione alla partita, lista d'attesa, inviti)
--    passano da RPC SECURITY DEFINER con search_path fissato
--  - le notifiche le crea solo il database (trigger), il client le legge
-- =====================================================================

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
    payment_url       TEXT CHECK (payment_url IS NULL OR payment_url ~ '^https://'),
    shirt_color_a     TEXT NOT NULL DEFAULT '#ffffff',      -- colore maglia squadra A
    shirt_color_b     TEXT NOT NULL DEFAULT '#1f2937',      -- colore maglia squadra B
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
CREATE OR REPLACE FUNCTION public.is_group_member(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_group_admin(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = auth.uid() AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.match_group(p_match UUID)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT group_id FROM matches WHERE id = p_match;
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
    USING (id = auth.uid() OR EXISTS (
        SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id
        WHERE a.user_id = auth.uid() AND b.user_id = profiles.id));
CREATE POLICY "profiles: inserisco il mio" ON public.profiles FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid());
CREATE POLICY "profiles: modifico il mio" ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- groups: visibili ai membri; creazione libera; modifica/eliminazione agli admin
CREATE POLICY "groups: lettura membri" ON public.groups FOR SELECT TO authenticated
    USING (public.is_group_member(id));
CREATE POLICY "groups: creazione" ON public.groups FOR INSERT TO authenticated
    WITH CHECK (created_by = auth.uid());
CREATE POLICY "groups: modifica admin" ON public.groups FOR UPDATE TO authenticated
    USING (public.is_group_admin(id));
CREATE POLICY "groups: elimina admin" ON public.groups FOR DELETE TO authenticated
    USING (public.is_group_admin(id));

-- group_members: lettura ai membri; si entra solo con join_group(); esco io o mi toglie un admin
CREATE POLICY "group_members: lettura membri" ON public.group_members FOR SELECT TO authenticated
    USING (public.is_group_member(group_id));
CREATE POLICY "group_members: uscita o rimozione" ON public.group_members FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR public.is_group_admin(group_id));

-- fields: membri leggono e creano; modifica a chi l'ha creato o agli admin
CREATE POLICY "fields: lettura membri" ON public.fields FOR SELECT TO authenticated
    USING (public.is_group_member(group_id));
CREATE POLICY "fields: creazione membri" ON public.fields FOR INSERT TO authenticated
    WITH CHECK (public.is_group_member(group_id) AND created_by = auth.uid());
CREATE POLICY "fields: modifica" ON public.fields FOR UPDATE TO authenticated
    USING (created_by = auth.uid() OR public.is_group_admin(group_id));
CREATE POLICY "fields: elimina" ON public.fields FOR DELETE TO authenticated
    USING (created_by = auth.uid() OR public.is_group_admin(group_id));

-- matches: membri leggono e creano; modifica all'organizzatore o agli admin
CREATE POLICY "matches: lettura membri" ON public.matches FOR SELECT TO authenticated
    USING (public.is_group_member(group_id));
CREATE POLICY "matches: creazione membri" ON public.matches FOR INSERT TO authenticated
    WITH CHECK (public.is_group_member(group_id) AND created_by = auth.uid());
CREATE POLICY "matches: modifica organizzatore" ON public.matches FOR UPDATE TO authenticated
    USING (created_by = auth.uid() OR public.is_group_admin(group_id));
CREATE POLICY "matches: elimina organizzatore" ON public.matches FOR DELETE TO authenticated
    USING (created_by = auth.uid() OR public.is_group_admin(group_id));

-- match_players: lettura ai membri. Le iscrizioni passano SOLO da RPC
-- (join_match / leave_match / claim_spot / reconfirm_match), perché il
-- controllo dei posti deve essere atomico. Squadre e posizioni le aggiorna
-- l'organizzatore tramite RPC set_lineup (da scrivere).
CREATE POLICY "match_players: lettura membri" ON public.match_players FOR SELECT TO authenticated
    USING (public.is_group_member(public.match_group(match_id)));
REVOKE INSERT, UPDATE, DELETE ON public.match_players FROM anon, authenticated;

-- lineup, turni portiere, eventi: membri leggono; scrive l'organizzatore o un admin
-- (Codex: valutare se permettere a qualunque partecipante di segnare gol/assist)
CREATE POLICY "match_lineups: lettura" ON public.match_lineups FOR SELECT TO authenticated
    USING (public.is_group_member(public.match_group(match_id)));
CREATE POLICY "goalkeeper_turns: lettura" ON public.goalkeeper_turns FOR SELECT TO authenticated
    USING (public.is_group_member(public.match_group(match_id)));
CREATE POLICY "match_events: lettura" ON public.match_events FOR SELECT TO authenticated
    USING (public.is_group_member(public.match_group(match_id)));
CREATE POLICY "match_events: scrittura partecipanti" ON public.match_events FOR INSERT TO authenticated
    WITH CHECK (created_by = auth.uid() AND EXISTS (
        SELECT 1 FROM match_players mp WHERE mp.match_id = match_events.match_id
          AND mp.user_id = auth.uid() AND mp.status = 'confirmed'));
CREATE POLICY "match_events: elimina autore" ON public.match_events FOR DELETE TO authenticated
    USING (created_by = auth.uid());

-- attività: le vedono i membri del gruppo, le scrive solo il proprietario
CREATE POLICY "match_activities: lettura" ON public.match_activities FOR SELECT TO authenticated
    USING (public.is_group_member(public.match_group(match_id)));
CREATE POLICY "match_activities: scrivo le mie" ON public.match_activities FOR ALL TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- notifiche: leggo e segno lette le mie; le crea solo il database
CREATE POLICY "notifications: lettura proprie" ON public.notifications FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY "notifications: segna lette" ON public.notifications FOR UPDATE TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE INSERT, UPDATE ON public.notifications FROM anon, authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

CREATE POLICY "push_subscriptions: lettura proprie" ON public.push_subscriptions FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY "push_subscriptions: elimina proprie" ON public.push_subscriptions FOR DELETE TO authenticated
    USING (user_id = auth.uid());
REVOKE INSERT, UPDATE ON public.push_subscriptions FROM anon, authenticated;

REVOKE ALL ON public.push_config FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. RPC principali
-- ---------------------------------------------------------------------

-- Entra in un gruppo con il codice invito
CREATE OR REPLACE FUNCTION public.join_group(p_code TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_group UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Accesso richiesto'; END IF;
    SELECT id INTO v_group FROM groups WHERE invite_code = lower(trim(p_code));
    IF v_group IS NULL THEN RAISE EXCEPTION 'Codice invito non valido'; END IF;
    INSERT INTO group_members (group_id, user_id) VALUES (v_group, auth.uid())
    ON CONFLICT DO NOTHING;
    RETURN v_group;
END; $$;

-- Chi crea un gruppo ne diventa admin
CREATE OR REPLACE FUNCTION public.on_group_created()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    INSERT INTO group_members (group_id, user_id, role) VALUES (NEW.id, NEW.created_by, 'admin')
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS groups_add_creator ON public.groups;
CREATE TRIGGER groups_add_creator AFTER INSERT ON public.groups
    FOR EACH ROW EXECUTE FUNCTION public.on_group_created();

-- Confermo il posto. L'ultimo posto va a uno solo: la riga della partita
-- viene bloccata (FOR UPDATE), quindi due conferme simultanee si mettono in fila.
-- Ritorna 'confirmed' oppure 'waitlist'.
CREATE OR REPLACE FUNCTION public.join_match(p_match UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_m        matches%ROWTYPE;
    v_taken    INTEGER;
    v_status   TEXT;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Accesso richiesto'; END IF;
    SELECT * INTO v_m FROM matches WHERE id = p_match FOR UPDATE;
    IF NOT FOUND OR NOT is_group_member(v_m.group_id) THEN RAISE EXCEPTION 'Partita non trovata'; END IF;
    IF v_m.status <> 'scheduled' OR v_m.starts_at < NOW() THEN RAISE EXCEPTION 'Iscrizioni chiuse'; END IF;

    SELECT count(*) INTO v_taken FROM match_players
     WHERE match_id = p_match AND status = 'confirmed' AND user_id <> auth.uid();

    v_status := CASE WHEN v_taken < v_m.capacity THEN 'confirmed' ELSE 'waitlist' END;

    INSERT INTO match_players (match_id, user_id, status, confirmed_revision, waitlist_since, updated_at)
    VALUES (p_match, auth.uid(), v_status,
            CASE WHEN v_status = 'confirmed' THEN v_m.revision END,
            CASE WHEN v_status = 'waitlist' THEN NOW() END, NOW())
    ON CONFLICT (match_id, user_id) DO UPDATE SET
        status = EXCLUDED.status,
        confirmed_revision = EXCLUDED.confirmed_revision,
        waitlist_since = CASE WHEN match_players.status = 'waitlist' THEN match_players.waitlist_since
                              ELSE EXCLUDED.waitlist_since END,
        updated_at = NOW();
    RETURN v_status;
END; $$;

-- Non vengo più (o non vengo proprio). Se liberavo un posto, la lista
-- d'attesa viene avvisata: decide Codex se promuovere in automatico il primo
-- (scelta proposta: promozione automatica del primo + notifica, vedi PROMPT_CODEX.md).
CREATE OR REPLACE FUNCTION public.leave_match(p_match UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_m        matches%ROWTYPE;
    v_was      TEXT;
    v_next     UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Accesso richiesto'; END IF;
    SELECT * INTO v_m FROM matches WHERE id = p_match FOR UPDATE;
    IF NOT FOUND OR NOT is_group_member(v_m.group_id) THEN RAISE EXCEPTION 'Partita non trovata'; END IF;

    SELECT status INTO v_was FROM match_players WHERE match_id = p_match AND user_id = auth.uid();

    INSERT INTO match_players (match_id, user_id, status, updated_at)
    VALUES (p_match, auth.uid(), 'declined', NOW())
    ON CONFLICT (match_id, user_id) DO UPDATE SET
        status = 'declined', confirmed_revision = NULL, waitlist_since = NULL,
        team = NULL, pitch_role = NULL, pitch_x = NULL, pitch_y = NULL, updated_at = NOW();

    IF v_was IN ('confirmed','needs_reconfirm') AND v_m.status = 'scheduled' THEN
        SELECT user_id INTO v_next FROM match_players
         WHERE match_id = p_match AND status = 'waitlist'
         ORDER BY waitlist_since LIMIT 1;
        IF v_next IS NOT NULL THEN
            UPDATE match_players SET status = 'confirmed', confirmed_revision = v_m.revision,
                   waitlist_since = NULL, updated_at = NOW()
             WHERE match_id = p_match AND user_id = v_next;
            INSERT INTO notifications (user_id, type, match_id, group_id)
            VALUES (v_next, 'promoted_from_waitlist', p_match, v_m.group_id);
        END IF;
    END IF;
END; $$;

-- Cambio di orario o campo: aumenta la revisione e chiede a tutti i confermati
-- di riconfermare (trigger). Chi non riconferma entro una scadenza decisa da
-- Codex (es. 24 h o 3 h prima) perde il posto a favore della lista d'attesa.
CREATE OR REPLACE FUNCTION public.on_match_changed()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.starts_at IS DISTINCT FROM OLD.starts_at
       OR NEW.field_name IS DISTINCT FROM OLD.field_name
       OR NEW.field_lat IS DISTINCT FROM OLD.field_lat
       OR NEW.field_lng IS DISTINCT FROM OLD.field_lng THEN
        NEW.revision := OLD.revision + 1;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS matches_bump_revision ON public.matches;
CREATE TRIGGER matches_bump_revision BEFORE UPDATE ON public.matches
    FOR EACH ROW EXECUTE FUNCTION public.on_match_changed();

CREATE OR REPLACE FUNCTION public.after_match_changed()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.revision > OLD.revision THEN
        UPDATE match_players SET status = 'needs_reconfirm', updated_at = NOW()
         WHERE match_id = NEW.id AND status = 'confirmed';
        INSERT INTO notifications (user_id, type, match_id, group_id, payload)
        SELECT user_id, 'match_changed', NEW.id, NEW.group_id,
               jsonb_build_object('old_starts_at', OLD.starts_at, 'new_starts_at', NEW.starts_at,
                                  'old_field', OLD.field_name, 'new_field', NEW.field_name)
          FROM match_players WHERE match_id = NEW.id AND status IN ('needs_reconfirm','waitlist');
    END IF;
    IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
        INSERT INTO notifications (user_id, type, match_id, group_id)
        SELECT user_id, 'match_cancelled', NEW.id, NEW.group_id
          FROM match_players WHERE match_id = NEW.id AND status <> 'declined';
    END IF;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS matches_notify_change ON public.matches;
CREATE TRIGGER matches_notify_change AFTER UPDATE ON public.matches
    FOR EACH ROW EXECUTE FUNCTION public.after_match_changed();

-- Riconferma dopo un cambio: tiene il posto che si aveva
CREATE OR REPLACE FUNCTION public.reconfirm_match(p_match UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_rev INTEGER;
BEGIN
    SELECT revision INTO v_rev FROM matches WHERE id = p_match;
    UPDATE match_players SET status = 'confirmed', confirmed_revision = v_rev, updated_at = NOW()
     WHERE match_id = p_match AND user_id = auth.uid() AND status = 'needs_reconfirm';
    IF NOT FOUND THEN RAISE EXCEPTION 'Niente da riconfermare'; END IF;
END; $$;

-- Permessi sulle RPC
REVOKE ALL ON FUNCTION public.join_group(TEXT)      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_match(UUID)      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_match(UUID)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reconfirm_match(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group(TEXT)      TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_match(UUID)      TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_match(UUID)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.reconfirm_match(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.on_group_created()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.on_match_changed()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_match_changed() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. Da fare (Codex)
--  - profilo creato al signup (trigger su auth.users con nickname dai metadata)
--  - set_lineup(match, team, formation, players jsonb) per organizzatore/admin
--  - generate_goalkeeper_turns(match): ordine casuale, turni di gk_rotation_min
--  - notify_match_created, reminder (pg_cron), push via Edge Function send-push
--  - scadenza della riconferma e promozione dalla lista d'attesa
--  - viste/RPC per le statistiche (V/P/S, gol, assist, premi divertenti)
--  - get_advisors (security + performance) dopo ogni migration
-- ---------------------------------------------------------------------
