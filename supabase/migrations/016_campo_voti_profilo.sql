-- Campo e spogliatoio decisi sul posto, link di pagamento ricordato per campo,
-- voti dei giocatori (autovalutazione per categoria, voto unico per gli esterni)
-- e qualche dettaglio in più nel profilo.

-- 1. Campo e spogliatoio ------------------------------------------------------
ALTER TABLE matches
 ADD COLUMN pitch_label text CHECK(length(pitch_label) BETWEEN 1 AND 40),
 ADD COLUMN locker_room text CHECK(length(locker_room) BETWEEN 1 AND 40);

ALTER TABLE notifications DROP CONSTRAINT notifications_type_check,
 ADD CONSTRAINT notifications_type_check CHECK(type IN ('match_created','spot_free','match_full',
 'promoted_from_waitlist','match_changed','match_cancelled','reminder','lineup_ready','result','keeper_draw',
 'payment_due','arrival'));

-- "2" diventa "Campo 2", "B" diventa "spogliatoio B"; un testo più lungo resta com'è.
CREATE FUNCTION private.place_label(v text,prefix text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE WHEN v IS NULL THEN NULL WHEN v ~ '^[0-9A-Za-z]{1,3}$' THEN prefix||' '||v ELSE v END
$$;

-- L'organizzatore (o un admin) lo scrive quando arriva al centro sportivo: avvisa tutti gli iscritti.
CREATE FUNCTION private.set_arrival(p_match uuid,p_pitch text,p_locker text) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; n int; msg text;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 p_pitch:=nullif(left(trim(p_pitch),40),'');
 p_locker:=nullif(left(trim(p_locker),40),'');
 IF (p_pitch,p_locker) IS NOT DISTINCT FROM (m.pitch_label,m.locker_room) THEN RETURN 0; END IF;
 UPDATE matches SET pitch_label=p_pitch,locker_room=p_locker WHERE id=p_match;
 IF p_pitch IS NULL AND p_locker IS NULL THEN RETURN 0; END IF;
 msg:=concat_ws(', ',private.place_label(p_pitch,'Campo'),private.place_label(p_locker,'spogliatoio'));
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'arrival',m.id,m.group_id,jsonb_build_object('body',
  upper(left(msg,1))||substr(msg,2)||' · '||m.field_name||' · '||private.moment(m.starts_at))
 FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND user_id<>auth.uid()
  AND status IN ('confirmed','needs_reconfirm');
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
SELECT private.expose('private.set_arrival(uuid,text,text)');

-- Se cambia il centro sportivo, campo e spogliatoio non valgono più.
CREATE FUNCTION private.clear_arrival() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF new.field_id IS DISTINCT FROM old.field_id THEN new.pitch_label:=null; new.locker_room:=null; END IF;
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION private.clear_arrival() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER clear_arrival BEFORE UPDATE OF field_id ON matches FOR EACH ROW EXECUTE FUNCTION private.clear_arrival();

-- 2. Link di pagamento ricordato per campo -------------------------------------
ALTER TABLE fields ADD COLUMN payment_url text CHECK(payment_url ~ '^https://');
GRANT INSERT(payment_url) ON fields TO authenticated;

CREATE OR REPLACE FUNCTION private.create_match(p_group uuid,p_field uuid,p_start timestamptz,p_details jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f fields; m matches; link text:=nullif(trim(p_details->>'payment'),'');
BEGIN
 SELECT * INTO f FROM fields WHERE id=p_field AND group_id=p_group;
 IF NOT FOUND OR NOT private.is_group_member(p_group) OR p_start<=now() THEN RAISE EXCEPTION 'Verifica campo e data futura'; END IF;
 IF link IS NOT NULL AND link !~ '^https://' THEN RAISE EXCEPTION 'Il link di pagamento deve iniziare con https://'; END IF;
 -- Il link usato l'ultima volta diventa quello del campo.
 IF link IS NOT NULL AND link IS DISTINCT FROM f.payment_url THEN UPDATE fields SET payment_url=link WHERE id=f.id; END IF;
 INSERT INTO matches(group_id,created_by,field_id,field_name,field_address,field_lat,field_lng,starts_at,format,duration_min,
  price_per_person,payment_url,notes)
 VALUES(p_group,auth.uid(),f.id,f.name,f.address,f.lat,f.lng,p_start,(p_details->>'format')::int,(p_details->>'duration')::int,
  nullif(p_details->>'price','')::numeric,coalesce(link,f.payment_url),p_details->>'notes') RETURNING * INTO m;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'match_created',m.id,p_group,jsonb_build_object('body','Nuova partita · '||private.moment(p_start)||' · '||f.name)
 FROM group_members WHERE group_id=p_group;
 RETURN m.id;
END $$;

-- 3. Voti ---------------------------------------------------------------------
-- Ognuno si dà un voto da 1 a 5 per categoria; il voto del giocatore è la media.
CREATE TABLE skills(
 user_id uuid PRIMARY KEY REFERENCES profiles ON DELETE CASCADE,
 shooting smallint NOT NULL CHECK(shooting BETWEEN 1 AND 5),
 passing smallint NOT NULL CHECK(passing BETWEEN 1 AND 5),
 running smallint NOT NULL CHECK(running BETWEEN 1 AND 5),
 strength smallint NOT NULL CHECK(strength BETWEEN 1 AND 5),
 mindset smallint NOT NULL CHECK(mindset BETWEEN 1 AND 5),
 heart smallint NOT NULL CHECK(heart BETWEEN 1 AND 5),
 overall numeric(3,2) GENERATED ALWAYS AS ((shooting+passing+running+strength+mindset+heart)/6.0) STORED,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE skills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON skills FROM PUBLIC,anon,authenticated;
GRANT SELECT,DELETE ON skills TO authenticated;
GRANT INSERT(user_id,shooting,passing,running,strength,mindset,heart,updated_at),
 UPDATE(shooting,passing,running,strength,mindset,heart,updated_at) ON skills TO authenticated;

CREATE FUNCTION private.teammate(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT FROM group_members a JOIN group_members b ON a.group_id=b.group_id
  WHERE a.user_id=(select auth.uid()) AND b.user_id=p_user)
$$;
REVOKE ALL ON FUNCTION private.teammate(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.teammate(uuid) TO authenticated;

CREATE POLICY "Voti dei compagni" ON skills FOR SELECT TO authenticated
 USING(user_id=(select auth.uid()) OR private.teammate(user_id));
CREATE POLICY "Il mio voto: inserisco" ON skills FOR INSERT TO authenticated WITH CHECK(user_id=(select auth.uid()));
CREATE POLICY "Il mio voto: modifico" ON skills FOR UPDATE TO authenticated
 USING(user_id=(select auth.uid())) WITH CHECK(user_id=(select auth.uid()));
CREATE POLICY "Il mio voto: cancello" ON skills FOR DELETE TO authenticated USING(user_id=(select auth.uid()));

-- Per gli esterni un voto unico, facoltativo, messo da chi organizza.
ALTER TABLE guests ADD COLUMN rating smallint CHECK(rating BETWEEN 1 AND 5);

CREATE FUNCTION private.rate_guest(p_guest uuid,p_rating int) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE g guests;
BEGIN
 SELECT * INTO g FROM guests WHERE id=p_guest FOR UPDATE;
 IF NOT FOUND OR NOT (private.is_group_admin(g.group_id) OR g.created_by=auth.uid()
  OR EXISTS(SELECT FROM match_players p JOIN matches m ON m.id=p.match_id WHERE p.guest_id=g.id AND m.created_by=auth.uid()))
 THEN RAISE EXCEPTION 'Solo organizzatori e admin'; END IF;
 IF p_rating IS NOT NULL AND p_rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Voto da 1 a 5'; END IF;
 UPDATE guests SET rating=p_rating WHERE id=p_guest;
END $$;
SELECT private.expose('private.rate_guest(uuid,integer)');

-- 4. Profilo --------------------------------------------------------------------
ALTER TABLE profiles
 ADD COLUMN avatar_color text CHECK(avatar_color IN ('stone','green','blue','violet','red','orange','yellow','black')),
 ADD COLUMN foot text CHECK(foot IN ('destro','sinistro','entrambi')),
 ADD COLUMN motto text CHECK(length(motto)<=80);
GRANT UPDATE(avatar_color,foot,motto) ON profiles TO authenticated;
