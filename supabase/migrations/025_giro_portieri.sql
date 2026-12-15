-- Un solo sorteggio: fissa il giro, che poi si ripete sempre nello stesso ordine.
-- Gli orari non contano più per i giocatori (i cambi si fanno a occhio o col timer del telefono).
CREATE OR REPLACE FUNCTION private.generate_goalkeeper_turns(p_match uuid,p_minutes int,p_order jsonb,p_fixed boolean) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; t text; n int; ids uuid[]; i int;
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
  IF n=0 OR cardinality(ids)<(m.duration_min+p_minutes-1)/p_minutes OR cardinality(ids)>200 THEN RAISE EXCEPTION 'Turni incompleti'; END IF;
  IF p_fixed AND EXISTS(SELECT FROM match_players mp JOIN profiles pr ON mp.user_id=pr.id
   WHERE match_id=p_match AND team=t AND pr.preferred_role='portiere' AND mp.id=ids[1]) THEN
    IF EXISTS(SELECT FROM unnest(ids) x WHERE x<>ids[1]) THEN RAISE EXCEPTION 'Il portiere deve restare fisso'; END IF;
    n:=1;
  END IF;
  IF cardinality(ids)<n THEN RAISE EXCEPTION 'Turni incompleti'; END IF;
  FOR i IN 1..cardinality(ids) LOOP
   IF i<=n THEN
    IF NOT EXISTS(SELECT FROM match_players WHERE match_id=p_match AND team=t AND id=ids[i] AND status='confirmed') THEN RAISE EXCEPTION 'Squadra errata'; END IF;
    IF ids[i]=ANY(ids[1:i-1]) THEN RAISE EXCEPTION 'Rotazione non equa'; END IF;
   END IF;
   -- Dopo il primo giro conta solo l'ordine sorteggiato, che si ripete.
   INSERT INTO goalkeeper_turns(match_id,team,turn_index,player_id,start_min)
   VALUES(p_match,t,i-1,ids[(i-1)%n+1],(i-1)*p_minutes);
  END LOOP;
 END LOOP;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT p.user_id,'keeper_draw',m.id,m.group_id,jsonb_build_object('body','Giro dei portieri sorteggiato: '||
  CASE WHEN (SELECT count(DISTINCT player_id) FROM goalkeeper_turns q WHERE q.match_id=m.id AND q.team=p.team)=1
   THEN 'in porta ci sei sempre tu.' ELSE 'sei il '||min(k.turn_index)+1||'° in porta.' END)
 FROM goalkeeper_turns k JOIN match_players p ON p.id=k.player_id
 WHERE k.match_id=p_match AND p.user_id IS NOT NULL GROUP BY p.user_id,p.team;
END $$;

-- Sorteggi già fatti per partite da giocare: resta il primo giro, i successivi lo ripetono.
UPDATE goalkeeper_turns k SET player_id=f.player_id
FROM matches m, goalkeeper_turns f
WHERE m.id=k.match_id AND m.status='scheduled' AND f.match_id=k.match_id AND f.team=k.team
 AND f.turn_index=k.turn_index%(SELECT count(DISTINCT player_id) FROM goalkeeper_turns q WHERE q.match_id=k.match_id AND q.team=k.team)
 AND k.player_id<>f.player_id;
