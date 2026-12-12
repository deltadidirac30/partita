-- L'identità d'iscrizione non cambia se l'esterno diventa un utente.
CREATE TABLE guests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 60),
 note text CHECK(length(note)<=200),
 created_by uuid REFERENCES profiles ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guests FROM PUBLIC,anon,authenticated;
GRANT SELECT ON guests TO authenticated;
CREATE POLICY "Esterni del mio gruppo" ON guests FOR SELECT TO authenticated USING(private.is_group_member(group_id));
CREATE INDEX ON guests(group_id);
CREATE INDEX ON guests(created_by);

ALTER TABLE match_players DROP CONSTRAINT match_players_pkey,
 ADD COLUMN id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
 ADD COLUMN guest_id uuid REFERENCES guests ON DELETE CASCADE,
 ADD COLUMN invited_by uuid REFERENCES auth.users ON DELETE SET NULL,
 ALTER COLUMN user_id DROP NOT NULL,
 ADD UNIQUE(match_id,user_id), ADD UNIQUE(match_id,guest_id), ADD UNIQUE(match_id,id),
 ADD CHECK(num_nonnulls(user_id,guest_id)=1);
CREATE INDEX ON match_players(guest_id);
CREATE INDEX ON match_players(invited_by);

ALTER TABLE goalkeeper_turns DROP CONSTRAINT goalkeeper_turns_user_id_fkey;
ALTER TABLE goalkeeper_turns RENAME COLUMN user_id TO player_id;
UPDATE goalkeeper_turns t SET player_id=p.id FROM match_players p WHERE p.match_id=t.match_id AND p.user_id=t.player_id;
ALTER TABLE goalkeeper_turns ADD FOREIGN KEY(match_id,player_id) REFERENCES match_players(match_id,id) ON DELETE CASCADE;
CREATE INDEX ON goalkeeper_turns(match_id,player_id);

ALTER TABLE match_events DROP CONSTRAINT match_events_scorer_id_fkey, DROP CONSTRAINT match_events_assist_id_fkey;
UPDATE match_events e SET
 scorer_id=(SELECT id FROM match_players WHERE match_id=e.match_id AND user_id=e.scorer_id),
 assist_id=(SELECT id FROM match_players WHERE match_id=e.match_id AND user_id=e.assist_id);
ALTER TABLE match_events
 ADD FOREIGN KEY(match_id,scorer_id) REFERENCES match_players(match_id,id) ON DELETE SET NULL (scorer_id),
 ADD FOREIGN KEY(match_id,assist_id) REFERENCES match_players(match_id,id) ON DELETE SET NULL (assist_id);
CREATE INDEX ON match_events(match_id,scorer_id);
CREATE INDEX ON match_events(match_id,assist_id);

-- L'iscrizione di chi ha un account e quella di un esterno usano lo stesso blocco.
CREATE FUNCTION private.take_spot(m matches,person uuid,guest uuid) RETURNS text
 LANGUAGE plpgsql SET search_path=public AS $$
DECLARE n int; answer text; row_id uuid;
BEGIN
 SELECT id,status INTO row_id,answer FROM match_players WHERE match_id=m.id AND (user_id=person OR guest_id=guest);
 IF answer='needs_reconfirm' AND guest IS NOT NULL THEN
  IF m.reconfirm_by<=clock_timestamp() THEN RAISE EXCEPTION 'Riconferma scaduta'; END IF;
  UPDATE match_players SET status='confirmed',confirmed_revision=m.revision,updated_at=now() WHERE id=row_id;
  RETURN 'confirmed';
 END IF;
 IF answer IN ('confirmed','needs_reconfirm') THEN RETURN answer; END IF;
 SELECT count(*) INTO n FROM match_players WHERE match_id=m.id AND status IN ('confirmed','needs_reconfirm');
 IF n>=m.capacity AND answer='waitlist' THEN RETURN answer; END IF;
 answer:=CASE WHEN n<m.capacity THEN 'confirmed' ELSE 'waitlist' END;
 IF row_id IS NULL THEN
  INSERT INTO match_players(match_id,user_id,guest_id,invited_by,status)
  VALUES(m.id,person,guest,case when guest is not null then auth.uid() end,answer) RETURNING id INTO row_id;
 END IF;
 UPDATE match_players SET status=answer,updated_at=now(),
  confirmed_revision=case when answer='confirmed' then m.revision end,
  waitlist_since=case when answer='waitlist' then clock_timestamp() end,
  invited_by=case when status='declined' and guest is not null then auth.uid() else invited_by end
 WHERE id=row_id;
 IF answer='confirmed' THEN
  DELETE FROM goalkeeper_turns WHERE match_id=m.id;
  IF n+1=m.capacity THEN
   INSERT INTO notifications(user_id,type,match_id,group_id,payload)
   SELECT user_id,'match_full',m.id,m.group_id,jsonb_build_object('body',format('Siete %s/%s, si gioca!',m.capacity,m.capacity))
   FROM match_players WHERE match_id=m.id AND user_id IS NOT NULL AND status IN ('confirmed','needs_reconfirm');
  END IF;
 END IF;
 RETURN answer;
END $$;
REVOKE ALL ON FUNCTION private.take_spot(matches,uuid,uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION private.join_match(p_match uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN RETURN private.take_spot(private.open_match(p_match),auth.uid(),null); END $$;

CREATE FUNCTION private.add_guest_to_match(p_match uuid,p_guest uuid,p_name text,p_note text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches:=private.open_match(p_match);
BEGIN
 IF NOT private.manager(m) THEN RAISE EXCEPTION 'Solo organizzatori e admin'; END IF;
 IF p_guest IS NULL THEN
  INSERT INTO guests(group_id,name,note,created_by) VALUES(m.group_id,trim(p_name),nullif(trim(p_note),''),auth.uid())
  RETURNING id INTO p_guest;
 ELSE
  PERFORM 1 FROM guests WHERE id=p_guest AND group_id=m.group_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esterno non trovato nel gruppo'; END IF;
 END IF;
 RETURN private.take_spot(m,null,p_guest);
END $$;
SELECT private.expose('private.add_guest_to_match(uuid,uuid,text,text)');

CREATE FUNCTION private.drop_place(m matches,entry uuid,voluntary boolean) RETURNS void
 LANGUAGE plpgsql SET search_path=public AS $$
DECLARE cutoff constant interval:=interval '3 hours'; previous match_players; next_row match_players; n int;
BEGIN
 SELECT * INTO previous FROM match_players WHERE id=entry AND match_id=m.id;
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE match_players SET status='declined',confirmed_revision=null,waitlist_since=null,team=null,
  pitch_x=null,pitch_y=null,pitch_role=null,updated_at=now() WHERE id=entry;
 IF previous.status NOT IN ('confirmed','needs_reconfirm') THEN RETURN; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=m.id;
 IF voluntary AND previous.user_id IS NOT NULL THEN
  INSERT INTO withdrawals(match_id,user_id,starts_at) VALUES(m.id,previous.user_id,m.starts_at);
 END IF;
 SELECT * INTO next_row FROM match_players WHERE match_id=m.id AND status='waitlist' ORDER BY waitlist_since,id LIMIT 1;
 IF FOUND AND m.starts_at-now()>=cutoff THEN
  UPDATE match_players SET status='confirmed',confirmed_revision=m.revision,waitlist_since=null,updated_at=now() WHERE id=next_row.id;
  IF next_row.user_id IS NOT NULL THEN
   INSERT INTO notifications(user_id,type,match_id,group_id,payload)
   VALUES(next_row.user_id,'promoted_from_waitlist',m.id,m.group_id,jsonb_build_object('body','Si è liberato un posto, sei dentro!'));
  END IF;
 ELSE
  SELECT count(*) INTO n FROM match_players WHERE match_id=m.id AND status IN ('confirmed','needs_reconfirm');
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT g.user_id,'spot_free',m.id,m.group_id,jsonb_build_object('body',format('Posto libero · %s · %s/%s',private.moment(m.starts_at),n,m.capacity))
  FROM group_members g LEFT JOIN match_players p ON p.match_id=m.id AND p.user_id=g.user_id
  WHERE g.group_id=m.group_id AND (p.status='waitlist' OR (next_row.id IS NULL AND (p.status IS NULL OR p.status='declined'))
  OR EXISTS(SELECT FROM match_players q WHERE q.match_id=m.id AND q.status='waitlist' AND q.invited_by=g.user_id));
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.drop_place(matches,uuid,boolean) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION private.release_spot(m matches,person uuid,voluntary boolean) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 INSERT INTO match_players(match_id,user_id,status) VALUES(m.id,person,'declined') ON CONFLICT(match_id,user_id) DO NOTHING;
 PERFORM private.drop_place(m,(SELECT id FROM match_players WHERE match_id=m.id AND user_id=person),voluntary);
END $$;
CREATE FUNCTION private.remove_guest(p_match uuid,p_guest uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches:=private.open_match(p_match);
BEGIN
 IF NOT private.manager(m) THEN RAISE EXCEPTION 'Solo organizzatori e admin'; END IF;
 PERFORM private.drop_place(m,(SELECT id FROM match_players WHERE match_id=m.id AND guest_id=p_guest),false);
END $$;
SELECT private.expose('private.remove_guest(uuid,uuid)');

CREATE FUNCTION private.link_guest(p_group uuid,p_guest uuid,p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT private.is_group_admin(p_group) THEN RAISE EXCEPTION 'Solo gli admin possono collegare un account'; END IF;
 PERFORM 1 FROM group_members WHERE group_id=p_group AND user_id=p_user FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Membro non trovato'; END IF;
 PERFORM 1 FROM matches WHERE group_id=p_group ORDER BY id FOR UPDATE;
 PERFORM 1 FROM guests WHERE id=p_guest AND group_id=p_group FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Esterno non trovato'; END IF;
 DELETE FROM match_players a USING match_players b WHERE a.match_id=b.match_id AND a.user_id=p_user
  AND b.guest_id=p_guest AND a.status='declined';
 DELETE FROM match_players a USING match_players b WHERE a.match_id=b.match_id AND a.guest_id=p_guest
  AND b.user_id=p_user AND a.status='declined';
 IF EXISTS(SELECT FROM match_players a JOIN match_players b USING(match_id) WHERE a.user_id=p_user AND b.guest_id=p_guest)
 THEN RAISE EXCEPTION 'Entrambi iscritti alla stessa partita. Risolvi la doppia iscrizione prima di collegarli.'; END IF;
 UPDATE match_players SET guest_id=null,user_id=p_user,invited_by=null WHERE guest_id=p_guest;
 DELETE FROM guests WHERE id=p_guest;
END $$;
SELECT private.expose('private.link_guest(uuid,uuid,uuid)');
CREATE OR REPLACE FUNCTION private.expire_places() RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE m matches; person uuid;
BEGIN
 FOR m IN SELECT * FROM matches WHERE status='scheduled' AND reconfirm_by<=now() ORDER BY id FOR UPDATE LOOP
  FOR person IN SELECT id FROM match_players WHERE match_id=m.id AND status='needs_reconfirm' LOOP
   PERFORM private.drop_place(m,person,false);
  END LOOP;
  UPDATE matches SET reconfirm_by=null WHERE id=m.id;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION private.changes() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF (new.starts_at,new.field_id) IS DISTINCT FROM (old.starts_at,old.field_id) THEN
  new.revision:=old.revision+1;
  new.reconfirm_by:=least(now()+interval '12 hours',new.starts_at-interval '2 hours');
  UPDATE match_players SET status='needs_reconfirm',updated_at=now() WHERE match_id=new.id AND status='confirmed';
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'match_changed',new.id,new.group_id,jsonb_build_object(
   'body',format('Partita cambiata · %s · %s. %s',private.moment(new.starts_at),new.field_name,
    case when status='needs_reconfirm' then 'Riconfermi?' else 'Sei in lista.' end),
   'old_starts_at',old.starts_at,'new_starts_at',new.starts_at,'old_field',old.field_name,'new_field',new.field_name)
   FROM match_players WHERE match_id=new.id AND user_id IS NOT NULL AND status IN ('needs_reconfirm','waitlist');
 ELSIF new.status='cancelled' AND old.status<>'cancelled' THEN
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'match_cancelled',new.id,new.group_id,jsonb_build_object('body','Partita annullata · '||private.moment(new.starts_at)||' · '||new.field_name)
  FROM match_players WHERE match_id=new.id AND user_id IS NOT NULL AND status<>'declined';
 END IF;
 new.updated_at:=now();
 RETURN new;
END $$;
CREATE OR REPLACE FUNCTION private.reminders() RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE m matches; soon boolean;
BEGIN
 FOR m IN SELECT * FROM matches WHERE status='scheduled' AND starts_at>now() AND (
  (NOT soon_sent AND starts_at<=now()+interval '2 hours') OR
  (NOT evening_sent AND (starts_at at time zone 'Europe/Rome')::date=(now() at time zone 'Europe/Rome')::date+1
   AND (now() at time zone 'Europe/Rome')::time>='18:00')) FOR UPDATE LOOP
  soon:=m.starts_at<=now()+interval '2 hours';
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'reminder',m.id,m.group_id,jsonb_build_object('kind',case when soon then 'soon' else 'evening' end,
   'body',format('%s alle %s, %s — %s',case when soon then 'Si gioca' else 'Domani' end,
    to_char(m.starts_at at time zone 'Europe/Rome','HH24:MI'),m.field_name,
    case p.team when 'A' then 'maglia chiara' when 'B' then 'maglia scura'
    else 'porta una maglia chiara e una scura' end),
   'payment',case when not p.paid then m.payment_url end)
  FROM match_players p WHERE p.match_id=m.id AND p.user_id IS NOT NULL AND p.status IN ('confirmed','needs_reconfirm');
  UPDATE matches SET soon_sent=soon_sent OR soon,evening_sent=true WHERE id=m.id;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION private.set_lineup(p_match uuid,p_formations jsonb,p_players jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; t text; v text; n int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' THEN RAISE EXCEPTION 'Modifica non consentita'; END IF;
 IF EXISTS(SELECT FROM match_players WHERE match_id=p_match AND status='needs_reconfirm') THEN RAISE EXCEPTION 'Attendi le riconferme'; END IF;
 FOREACH t IN ARRAY ARRAY['A','B'] LOOP
  v:=p_formations->>t;
  IF v IS NULL OR v !~ '^[1-9](-[1-9]){1,4}$' OR
   (SELECT sum(x::int) FROM unnest(string_to_array(v,'-')) x)<>m.format-1 THEN RAISE EXCEPTION 'Modulo non valido'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_players) p WHERE p->>'team'=t) > m.format THEN RAISE EXCEPTION 'Troppi giocatori'; END IF;
  INSERT INTO match_lineups VALUES(p_match,t,v) ON CONFLICT(match_id,team) DO UPDATE SET formation=v;
 END LOOP;
 UPDATE match_players mp SET team=p.team,pitch_x=p.x,pitch_y=p.y,pitch_role=p.role
 FROM jsonb_to_recordset(p_players) p(id uuid,team text,x real,y real,role text)
 WHERE mp.match_id=p_match AND mp.id=p.id AND mp.status='confirmed' AND p.team IN ('A','B')
  AND p.role IN ('POR','DIF','CEN','ATT') AND p.x IS NOT NULL AND p.y IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 OR n<>jsonb_array_length(p_players) OR n<>(SELECT count(*) FROM match_players WHERE match_id=p_match AND status='confirmed')
 THEN RAISE EXCEPTION 'Controlla gli iscritti e assegna tutti i giocatori'; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=p_match;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'lineup_ready',p_match,m.group_id,jsonb_build_object('body','Squadre pronte · Giochi con i '||
  case team when 'A' then 'Chiari' else 'Scuri' end)
 FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND status='confirmed';
END $$;
CREATE OR REPLACE FUNCTION private.ratings(p_group uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce(jsonb_object_agg(user_id,rating),'{}') FROM (
  SELECT coalesce(p.user_id,p.guest_id) user_id,avg(case when m.score_a=m.score_b then 0.5 when (m.score_a>m.score_b)=(p.team='A') then 1 else 0 end) rating
  FROM matches m JOIN match_players p ON m.id=p.match_id
  WHERE m.status='played' AND p.team IS NOT NULL AND m.group_id=p_group AND private.is_group_member(p_group) GROUP BY coalesce(p.user_id,p.guest_id)
 ) r
$$;
CREATE OR REPLACE FUNCTION private.generate_goalkeeper_turns(p_match uuid,p_minutes int,p_order jsonb,p_fixed boolean) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; t text; n int; ids uuid[]; i int; block_size int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' OR p_minutes IS NULL OR p_minutes NOT IN (3,4,5,6,10)
 THEN RAISE EXCEPTION 'Verifica partita e durata'; END IF;
 IF EXISTS(SELECT FROM match_players WHERE match_id=p_match AND (status='needs_reconfirm' OR (status='confirmed' AND team IS NULL)))
 THEN RAISE EXCEPTION 'Completa prima le squadre'; END IF;
 UPDATE matches SET gk_rotation_min=p_minutes WHERE id=p_match;
 DELETE FROM goalkeeper_turns WHERE match_id=p_match;
 FOREACH t IN ARRAY ARRAY['A','B'] LOOP
  SELECT count(*) INTO n FROM match_players WHERE match_id=p_match AND team=t AND status='confirmed';
  ids:=ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_order->t));
  IF n=0 OR cardinality(ids)<>(m.duration_min+p_minutes-1)/p_minutes THEN RAISE EXCEPTION 'Turni incompleti'; END IF;
  IF p_fixed AND EXISTS(SELECT FROM match_players mp JOIN profiles pr ON mp.user_id=pr.id
   WHERE match_id=p_match AND team=t AND pr.preferred_role='portiere' AND mp.id=ids[1]) THEN
    IF EXISTS(SELECT FROM unnest(ids) x WHERE x<>ids[1]) THEN RAISE EXCEPTION 'Il portiere deve restare fisso'; END IF;
    n:=1;
  END IF;
  FOR i IN 1..cardinality(ids) LOOP
   IF NOT EXISTS(SELECT FROM match_players WHERE match_id=p_match AND team=t AND id=ids[i] AND status='confirmed') THEN RAISE EXCEPTION 'Squadra errata'; END IF;
   block_size:=(i-1)%n;
   IF ids[i]=ANY(ids[i-block_size:i-1]) THEN RAISE EXCEPTION 'Rotazione non equa'; END IF;
   INSERT INTO goalkeeper_turns(match_id,team,turn_index,player_id,start_min) VALUES(p_match,t,i-1,ids[i],(i-1)*p_minutes);
  END LOOP;
 END LOOP;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'keeper_draw',m.id,m.group_id,jsonb_build_object('body',
  'Turni in porta sorteggiati: tocca a te alle '||
  to_char((m.starts_at+make_interval(mins=>min(start_min)::int)) at time zone 'Europe/Rome','HH24:MI'))
 FROM goalkeeper_turns k JOIN match_players p ON p.id=k.player_id WHERE k.match_id=p_match AND p.user_id IS NOT NULL GROUP BY p.user_id;
END $$;
CREATE OR REPLACE FUNCTION private.organize(p_match uuid,p_action text,p_player uuid,p_value boolean)
 RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; n int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status='cancelled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 CASE p_action
 WHEN 'book' THEN UPDATE matches SET field_booked=p_value WHERE id=p_match;
 WHEN 'paid' THEN UPDATE match_players SET paid=p_value, verified=p_value
  WHERE match_id=p_match AND id=p_player AND status IN ('confirmed','needs_reconfirm');
 WHEN 'verify' THEN UPDATE match_players SET verified=p_value
  WHERE match_id=p_match AND id=p_player AND paid AND status IN ('confirmed','needs_reconfirm');
 WHEN 'remind' THEN
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'payment_due',m.id,m.group_id,jsonb_build_object('body','Quota da pagare · '||m.field_name||' · '||
    private.moment(m.starts_at),'payment',m.payment_url)
  FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND status IN ('confirmed','needs_reconfirm')
   AND NOT paid AND (m.price_per_person>0 OR m.payment_url IS NOT NULL);
 ELSE RAISE EXCEPTION 'Azione non valida';
 END CASE;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
CREATE OR REPLACE FUNCTION private.record_result(p_match uuid,p_a int,p_b int,p_events jsonb,p_version int) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; e record; t text; v text;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status='cancelled' OR
    now()<m.starts_at+make_interval(mins=>m.duration_min)
 THEN RAISE EXCEPTION 'Solo organizzatori e admin dopo la partita'; END IF;
 IF m.result_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Risultato già modificato. Ricarica la scheda.'; END IF;
 IF p_a IS NULL OR p_b IS NULL OR p_a NOT BETWEEN 0 AND 999 OR p_b NOT BETWEEN 0 AND 999 THEN RAISE EXCEPTION 'Punteggio non valido'; END IF;
 DELETE FROM match_events WHERE match_id=p_match;
 FOR e IN SELECT * FROM jsonb_to_recordset(p_events) r(scorer_id uuid,assist_id uuid,type text,minute int) LOOP
  SELECT team INTO t FROM match_players WHERE match_id=p_match AND id=e.scorer_id AND status='confirmed';
  IF t IS NULL OR e.minute IS NULL OR e.minute NOT BETWEEN 1 AND m.duration_min THEN RAISE EXCEPTION 'Controlla marcatore e minuto'; END IF;
  IF e.assist_id IS NOT NULL AND (e.type='own_goal' OR e.assist_id=e.scorer_id OR NOT EXISTS(
   SELECT FROM match_players WHERE match_id=p_match AND id=e.assist_id AND team=t AND status='confirmed'))
  THEN RAISE EXCEPTION 'Assist non valido'; END IF;
  IF e.type='own_goal' THEN t:=CASE t WHEN 'A' THEN 'B' ELSE 'A' END; END IF;
  INSERT INTO match_events(match_id,type,team,scorer_id,assist_id,minute,created_by)
  VALUES(p_match,e.type,t,e.scorer_id,e.assist_id,e.minute,auth.uid());
 END LOOP;
 IF EXISTS(SELECT FROM match_events WHERE match_id=p_match GROUP BY team HAVING count(*)>case team when 'A' then p_a else p_b end)
 THEN RAISE EXCEPTION 'Più gol registrati che nel punteggio'; END IF;
 UPDATE matches SET status='played',score_a=p_a,score_b=p_b,result_version=result_version+1 WHERE id=p_match;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'result',p_match,m.group_id,jsonb_build_object('body',format('%s · Risultato %s – %s',m.field_name,p_a,p_b))
 FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND status='confirmed';
END $$;
CREATE OR REPLACE FUNCTION private.statistics(p_group uuid,p_season int) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
WITH all_matches AS (
 SELECT m.*,extract(year from (starts_at at time zone 'Europe/Rome')-interval '8 months')::int season
 FROM matches m WHERE group_id=p_group AND private.is_group_member(p_group) AND status<>'cancelled'
), season_matches AS (
 SELECT * FROM all_matches WHERE p_season IS NULL OR season=p_season
), games AS (
 SELECT *,row_number() over(order by starts_at,id) seq,
  case when score_a>score_b then 'A' when score_b>score_a then 'B' else 'X' end winner
 FROM season_matches WHERE status='played'
), people AS (
 SELECT id,nickname,false AS external FROM profiles
 UNION ALL SELECT id,name,true FROM guests WHERE group_id=p_group
), entries AS (
 SELECT p.id,p.match_id,coalesce(p.user_id,p.guest_id) user_id,p.team,p.paid
 FROM match_players p JOIN games g ON g.id=p.match_id WHERE p.status='confirmed'
), keepers AS (
 SELECT k.*,p.user_id FROM goalkeeper_turns k JOIN entries p ON p.id=k.player_id
), events AS (
 SELECT e.id,e.match_id,e.team,e.type,e.minute,s.user_id scorer_id,a.user_id assist_id
 FROM match_events e JOIN games g ON g.id=e.match_id LEFT JOIN entries s ON s.id=e.scorer_id
 LEFT JOIN entries a ON a.id=e.assist_id
), appearances AS (
 SELECT p.user_id,p.team,g.id,g.seq,g.winner,g.price_per_person>0 AND NOT p.paid unpaid,
  g.seq-row_number() over(partition by p.user_id order by g.seq) island,
  (SELECT count(*) FROM events e WHERE e.match_id=g.id AND e.scorer_id=p.user_id AND e.type='goal') goals,
  (SELECT count(*) FROM events e WHERE e.match_id=g.id AND e.assist_id=p.user_id) assists,
  a.distance_m,a.sprints,
  EXISTS(SELECT FROM keepers k WHERE k.user_id=p.user_id AND k.match_id=g.id) keeper
 FROM games g JOIN entries p ON g.id=p.match_id
 LEFT JOIN match_activities a ON a.match_id=g.id AND a.user_id=p.user_id
), stats AS (
 SELECT user_id,count(*) played,count(*) FILTER(WHERE winner=team) wins,
  count(*) FILTER(WHERE winner='X' AND team IS NOT NULL) draws,
  count(*) FILTER(WHERE winner<>'X' AND winner<>team) losses,
  round(100.0*count(*) FILTER(WHERE winner=team)/nullif(count(team),0),1) rate,
  sum(goals) goals,round(avg(goals),2) average,sum(assists) assists,count(*) FILTER(WHERE keeper) keeper,
  count(*) FILTER(WHERE unpaid) unpaid,round(sum(distance_m)/1000.0,2) km,round(avg(distance_m)/1000.0,2) avg_km,sum(sprints) sprints
 FROM appearances GROUP BY user_id
), rankings AS (
 SELECT s.*,p.nickname,p.external FROM stats s JOIN people p ON p.id=s.user_id
), pairs AS (
 SELECT a.nickname||' + '||b.nickname nickname,count(*) value FROM events e
 JOIN people a ON a.id=e.assist_id JOIN people b ON b.id=e.scorer_id
 GROUP BY e.assist_id,e.scorer_id,a.nickname,b.nickname
), saves AS (
 SELECT k.user_id,count(e.id) conceded FROM keepers k JOIN games g ON g.id=k.match_id
 LEFT JOIN events e ON e.match_id=g.id AND e.team<>k.team AND e.minute>k.start_min AND e.minute<=k.start_min+g.gk_rotation_min
 WHERE g.score_a+g.score_b=(SELECT count(*) FROM events ev WHERE ev.match_id=g.id) GROUP BY k.user_id
), withdrawals_count AS (
 SELECT user_id,count(*) value FROM withdrawals w JOIN season_matches m ON m.id=w.match_id
 WHERE w.starts_at-w.withdrawn_at<interval '3 hours' GROUP BY user_id
), badges AS (
 (SELECT 'Fedelissimo' label,p.nickname,count(*) value FROM appearances a JOIN people p ON p.id=a.user_id
 GROUP BY a.user_id,p.nickname,island ORDER BY 3 DESC LIMIT 1)
 UNION ALL (SELECT 'Talismano',nickname,rate FROM rankings WHERE played>=3 AND rate IS NOT NULL ORDER BY rate DESC LIMIT 1)
 UNION ALL (SELECT 'Coppia d’oro',nickname,value FROM pairs ORDER BY value DESC LIMIT 1)
 UNION ALL (SELECT 'Re dei ritiri dell’ultimo minuto',p.nickname,value FROM withdrawals_count w JOIN people p ON p.id=w.user_id ORDER BY value DESC LIMIT 1)
 UNION ALL (SELECT 'Bomber della serata',p.nickname,a.goals FROM appearances a JOIN people p ON a.user_id=p.id
 WHERE a.seq=(SELECT max(seq) FROM games) AND a.goals>0 ORDER BY a.goals DESC LIMIT 1)
 UNION ALL (SELECT 'Muro',p.nickname,conceded FROM saves k JOIN people p ON p.id=k.user_id ORDER BY conceded LIMIT 1)
 UNION ALL (SELECT 'Ritardatario della quota',nickname,unpaid FROM rankings WHERE unpaid>0 ORDER BY unpaid DESC LIMIT 1)
 UNION ALL (SELECT 'Uomo ovunque',nickname,km FROM rankings WHERE km>0 ORDER BY km DESC LIMIT 1)
 UNION ALL (SELECT 'Freccia',nickname,sprints FROM rankings WHERE sprints>0 ORDER BY sprints DESC LIMIT 1)
 UNION ALL (SELECT 'Regista',nickname,assists FROM rankings WHERE assists>0 ORDER BY assists DESC LIMIT 1)
), streaks AS (
 SELECT winner,count(*) n FROM (SELECT winner,seq-row_number() over(partition by winner order by seq) island FROM games) r
 WHERE winner<>'X' GROUP BY winner,island
)
SELECT jsonb_build_object(
 'seasons',(SELECT jsonb_agg(DISTINCT season ORDER BY season DESC) FROM all_matches),
 'history',(SELECT jsonb_agg(jsonb_build_object('id',id,'name',field_name,'date',starts_at,'a',score_a,'b',score_b) ORDER BY seq DESC) FROM games),
 'streaks',(SELECT jsonb_object_agg(winner,n) FROM (SELECT winner,max(n) n FROM streaks GROUP BY winner) q),
 'players',(SELECT jsonb_agg(r ORDER BY goals DESC,assists DESC,nickname) FROM rankings r),
 'assists',(SELECT jsonb_agg(user_id ORDER BY assists DESC,nickname) FROM rankings),
 'wins',(SELECT jsonb_agg(user_id ORDER BY rate DESC,nickname) FROM rankings WHERE played>=3 AND rate IS NOT NULL),
 'badges',(SELECT jsonb_agg(b) FROM badges b))
$$;
