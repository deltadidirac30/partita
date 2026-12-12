ALTER TABLE matches ADD COLUMN reconfirm_by timestamptz;
ALTER TABLE match_players ADD COLUMN verified boolean NOT NULL DEFAULT false;
CREATE TABLE withdrawals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id uuid NOT NULL REFERENCES matches ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES profiles ON DELETE CASCADE, withdrawn_at timestamptz DEFAULT now(), starts_at timestamptz NOT NULL
);
CREATE INDEX ON withdrawals(match_id);
CREATE INDEX ON withdrawals(user_id);
ALTER TABLE withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON withdrawals FROM anon,authenticated;
GRANT SELECT ON withdrawals TO authenticated;
CREATE FUNCTION private.manager(m matches) RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT private.is_group_member(m.group_id) AND (coalesce(m.created_by=auth.uid(),false) OR private.is_group_admin(m.group_id))
$$;
CREATE POLICY "Ritiri per chi organizza" ON withdrawals FOR SELECT TO authenticated
 USING(EXISTS(SELECT FROM matches m WHERE m.id=match_id AND private.manager(m)));
CREATE FUNCTION private.moment(t timestamptz) RETURNS text LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT to_char(t at time zone 'Europe/Rome','DD/MM HH24:MI')
$$;
CREATE FUNCTION private.create_match(p_group uuid,p_field uuid,p_start timestamptz,p_details jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f fields; m matches;
BEGIN
 SELECT * INTO f FROM fields WHERE id=p_field AND group_id=p_group;
 IF NOT FOUND OR NOT private.is_group_member(p_group) OR p_start<=now() THEN RAISE EXCEPTION 'Verifica campo e data futura'; END IF;
 INSERT INTO matches(group_id,created_by,field_id,field_name,field_address,field_lat,field_lng,starts_at,format,duration_min,
  price_per_person,payment_url,shirt_color_a,shirt_color_b,notes)
 VALUES(p_group,auth.uid(),f.id,f.name,f.address,f.lat,f.lng,p_start,(p_details->>'format')::int,(p_details->>'duration')::int,
  nullif(p_details->>'price','')::numeric,nullif(p_details->>'payment',''),p_details->>'a',p_details->>'b',p_details->>'notes') RETURNING * INTO m;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'match_created',m.id,p_group,jsonb_build_object('body','Nuova partita · '||private.moment(p_start)||' · '||f.name)
 FROM group_members WHERE group_id=p_group;
 RETURN m.id;
END $$;
SELECT private.expose('private.create_match(uuid,uuid,timestamptz,jsonb)');

CREATE FUNCTION private.open_match(p_match uuid) RETURNS matches LANGUAGE plpgsql SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(m.group_id) THEN RAISE EXCEPTION 'Partita non trovata'; END IF;
 IF m.status<>'scheduled' OR m.starts_at<=clock_timestamp() THEN RAISE EXCEPTION 'Iscrizioni chiuse'; END IF;
 RETURN m;
END $$;

CREATE FUNCTION private.join_match(p_match uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches:=private.open_match(p_match); n int; answer text;
BEGIN
 SELECT status INTO answer FROM match_players WHERE match_id=p_match AND user_id=auth.uid();
 IF answer IN ('confirmed','needs_reconfirm') THEN RETURN answer; END IF;
 SELECT count(*) INTO n FROM match_players WHERE match_id=p_match AND status IN ('confirmed','needs_reconfirm');
 IF n>=m.capacity AND answer='waitlist' THEN RETURN answer; END IF;
 answer:=CASE WHEN n<m.capacity THEN 'confirmed' ELSE 'waitlist' END;
 INSERT INTO match_players(match_id,user_id,status,confirmed_revision,waitlist_since)
 VALUES(p_match,auth.uid(),answer,case when answer='confirmed' then m.revision end,case when answer='waitlist' then clock_timestamp() end)
 ON CONFLICT(match_id,user_id) DO UPDATE SET status=excluded.status,confirmed_revision=excluded.confirmed_revision,
 waitlist_since=excluded.waitlist_since,updated_at=now();
 IF answer='confirmed' AND n+1=m.capacity THEN
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'match_full',p_match,m.group_id,jsonb_build_object('body',format('Siete %s/%s, si gioca!',m.capacity,m.capacity))
  FROM match_players WHERE match_id=p_match AND status IN ('confirmed','needs_reconfirm');
 END IF;
 RETURN answer;
END $$;
SELECT private.expose('private.join_match(uuid)');

-- Il chiamante ha già bloccato la partita. Anche cron usa questa procedura.
CREATE FUNCTION private.release_spot(m matches,person uuid,voluntary boolean) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE cutoff constant interval := interval '3 hours'; previous text; first_id uuid; n int;
BEGIN
 SELECT status INTO previous FROM match_players WHERE match_id=m.id AND user_id=person;
 INSERT INTO match_players(match_id,user_id,status) VALUES(m.id,person,'declined')
 ON CONFLICT(match_id,user_id) DO UPDATE SET status='declined',confirmed_revision=null,waitlist_since=null,
 team=null,pitch_role=null,pitch_x=null,pitch_y=null,updated_at=now();
 IF previous IS NULL OR previous NOT IN ('confirmed','needs_reconfirm') THEN RETURN; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=m.id;
 IF voluntary THEN INSERT INTO withdrawals(match_id,user_id,starts_at) VALUES(m.id,person,m.starts_at); END IF;
 SELECT user_id INTO first_id FROM match_players WHERE match_id=m.id AND status='waitlist' ORDER BY waitlist_since,user_id LIMIT 1;
 IF first_id IS NOT NULL AND m.starts_at-now()>=cutoff THEN
  UPDATE match_players SET status='confirmed',confirmed_revision=m.revision,waitlist_since=null,updated_at=now()
    WHERE match_id=m.id AND user_id=first_id;
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  VALUES(first_id,'promoted_from_waitlist',m.id,m.group_id,jsonb_build_object('body','Si è liberato un posto, sei dentro!'));
 ELSE
  SELECT count(*) INTO n FROM match_players WHERE match_id=m.id AND status IN ('confirmed','needs_reconfirm');
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT g.user_id,'spot_free',m.id,m.group_id,jsonb_build_object('body',format('Posto libero · %s · %s/%s',private.moment(m.starts_at),n,m.capacity))
  FROM group_members g LEFT JOIN match_players p ON p.match_id=m.id AND p.user_id=g.user_id
  WHERE g.group_id=m.group_id AND (p.status='waitlist' OR (first_id IS NULL AND (p.status IS NULL OR p.status='declined')));
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.release_spot(matches,uuid,boolean) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.leave_match(p_match uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN PERFORM private.release_spot(private.open_match(p_match),auth.uid(),true); END $$;
SELECT private.expose('private.leave_match(uuid)');

CREATE FUNCTION private.departure() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 FOR m IN SELECT * FROM matches WHERE group_id=old.group_id AND status='scheduled' AND starts_at>now() ORDER BY id FOR UPDATE LOOP
  IF EXISTS(SELECT FROM match_players WHERE match_id=m.id AND user_id=old.user_id) THEN
   PERFORM private.release_spot(m,old.user_id,true);
  END IF;
 END LOOP;
 DELETE FROM notifications WHERE user_id=old.user_id AND group_id=old.group_id;
 RETURN old;
END $$;
REVOKE ALL ON FUNCTION private.departure() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER release_places AFTER DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION private.departure();

CREATE FUNCTION private.payment(p_match uuid,p_user uuid,p_paid boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(m.group_id) THEN RAISE EXCEPTION 'Accesso negato'; END IF;
 IF auth.uid()=p_user THEN
  UPDATE match_players SET paid=p_paid, verified=false WHERE match_id=p_match AND user_id=p_user AND status='confirmed';
 ELSIF private.manager(m) THEN
  UPDATE match_players SET verified=p_paid WHERE match_id=p_match AND user_id=p_user AND paid;
 ELSE RAISE EXCEPTION 'Accesso negato'; END IF;
END $$;
SELECT private.expose('private.payment(uuid,uuid,boolean)');
-- Solo Supabase
ALTER PUBLICATION supabase_realtime ADD TABLE matches,match_players,notifications;
