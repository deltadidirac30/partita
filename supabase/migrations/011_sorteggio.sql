ALTER TABLE notifications DROP CONSTRAINT notifications_type_check,
 ADD CONSTRAINT notifications_type_check CHECK(type IN ('match_created','spot_free','match_full',
 'promoted_from_waitlist','match_changed','match_cancelled','reminder','lineup_ready','result','keeper_draw','payment_due'));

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
   WHERE match_id=p_match AND team=t AND pr.preferred_role='portiere' AND mp.user_id=ids[1]) THEN
    IF EXISTS(SELECT FROM unnest(ids) x WHERE x<>ids[1]) THEN RAISE EXCEPTION 'Il portiere deve restare fisso'; END IF;
    n:=1;
  END IF;
  FOR i IN 1..cardinality(ids) LOOP
   IF NOT EXISTS(SELECT FROM match_players WHERE match_id=p_match AND team=t AND user_id=ids[i]) THEN RAISE EXCEPTION 'Squadra errata'; END IF;
   block_size:=(i-1)%n;
   IF ids[i]=ANY(ids[i-block_size:i-1]) THEN RAISE EXCEPTION 'Rotazione non equa'; END IF;
   INSERT INTO goalkeeper_turns VALUES(p_match,t,i-1,ids[i],(i-1)*p_minutes);
  END LOOP;
 END LOOP;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'keeper_draw',m.id,m.group_id,jsonb_build_object('body',
  'Turni in porta sorteggiati: tocca a te alle '||
  to_char((m.starts_at+make_interval(mins=>min(start_min)::int)) at time zone 'Europe/Rome','HH24:MI'))
 FROM goalkeeper_turns WHERE match_id=p_match GROUP BY user_id;
END $$;
