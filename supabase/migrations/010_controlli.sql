-- La verifica del codice e la rigenerazione non possono scavalcarsi.
CREATE OR REPLACE FUNCTION private.join_group(p_code text) RETURNS uuid LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=public AS $$
DECLARE g uuid;
BEGIN
 SELECT id INTO g FROM groups WHERE invite_code=lower(trim(p_code)) FOR SHARE;
 IF g IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Codice invito non valido'; END IF;
 INSERT INTO group_members(group_id,user_id) VALUES(g,auth.uid()) ON CONFLICT DO NOTHING;
 RETURN g;
END $$;
REVOKE ALL ON FUNCTION private.join_group(text) FROM PUBLIC,anon;

-- Un solo permesso di ricerca al secondo fra tutti i dispositivi.
-- Il testo cercato rimane tra il browser e Nominatim.
CREATE TABLE private.search_limit(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 last_search timestamptz NOT NULL DEFAULT '-infinity'
);
ALTER TABLE private.search_limit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Nessun accesso diretto" ON private.search_limit TO authenticated USING(false);
REVOKE ALL ON private.search_limit FROM PUBLIC,anon,authenticated;
INSERT INTO private.search_limit DEFAULT VALUES;
CREATE FUNCTION private.reserve_search() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE private.search_limit SET last_search=clock_timestamp()
 WHERE singleton AND last_search<clock_timestamp()-interval '1100 milliseconds';
 RETURN FOUND;
END $$;
SELECT private.expose('private.reserve_search()');

ALTER TABLE fields ADD CONSTRAINT field_coordinates CHECK (lat IS NOT NULL AND lng IS NOT NULL),
 ADD CONSTRAINT field_label CHECK(char_length(trim(name)) BETWEEN 1 AND 80);
ALTER TABLE profiles ADD CONSTRAINT avatar_choice CHECK(avatar IN ('','⚽','🐺','🦁','🦊','🐯'));
CREATE INDEX matches_pending ON matches(reconfirm_by) WHERE status='scheduled' AND reconfirm_by IS NOT NULL;
CREATE INDEX matches_reminders ON matches(starts_at) WHERE status='scheduled' AND NOT soon_sent;

-- Non mostrare la lista dei ritiri a chi non organizza.
CREATE OR REPLACE FUNCTION private.withdrawal_log(p_match uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('nickname',p.nickname,'withdrawn_at',w.withdrawn_at)
 ORDER BY w.withdrawn_at DESC),'[]'::jsonb) FROM withdrawals w
 JOIN matches m ON m.id=w.match_id JOIN profiles p ON p.id=w.user_id
 WHERE m.id=p_match AND private.manager(m)
$$;
SELECT private.expose('private.withdrawal_log(uuid)');
