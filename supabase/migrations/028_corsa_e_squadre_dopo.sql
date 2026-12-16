-- 1. Corsa scritta a mano: chilometri e, se si vuole, frequenza cardiaca media e massima.
ALTER TABLE match_activities ADD COLUMN max_hr smallint;
DROP FUNCTION public.save_activity(uuid,jsonb);
DROP FUNCTION private.save_activity(uuid,jsonb);
CREATE FUNCTION private.save_run(p_match uuid,p_km numeric,p_avg int,p_max int) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(m.group_id) OR m.status='cancelled' OR m.starts_at>now() OR
 NOT EXISTS(SELECT FROM match_players WHERE match_id=p_match AND user_id=auth.uid() AND status='confirmed')
 THEN RAISE EXCEPTION 'La corsa la inserisce chi ha giocato, a partita iniziata'; END IF;
 IF p_km IS NULL THEN DELETE FROM match_activities WHERE match_id=p_match AND user_id=auth.uid(); RETURN; END IF;
 IF p_km NOT BETWEEN 0.1 AND 30 THEN RAISE EXCEPTION 'Chilometri da 0,1 a 30'; END IF;
 IF p_avg NOT BETWEEN 40 AND 230 OR p_max NOT BETWEEN 40 AND 230 THEN RAISE EXCEPTION 'Frequenza cardiaca da 40 a 230'; END IF;
 IF p_max<p_avg THEN RAISE EXCEPTION 'La frequenza massima non può essere più bassa della media'; END IF;
 INSERT INTO match_activities(match_id,user_id,source,distance_m,avg_hr,max_hr)
 VALUES(p_match,auth.uid(),'manual',round(p_km*1000),p_avg,p_max)
 ON CONFLICT(match_id,user_id) DO UPDATE SET source='manual',distance_m=excluded.distance_m,avg_hr=excluded.avg_hr,
  max_hr=excluded.max_hr,duration_s=null,max_speed_kmh=null,sprints=null,heat_points=null,created_at=now();
END $$;
SELECT private.expose('private.save_run(uuid,numeric,integer,integer)');

-- 2. Squadre modificabili anche a partita finita, per i cambi decisi al campo.
-- Risultato, gol e giro dei portieri si conservano; nessuna notifica se la partita è già giocata.
CREATE OR REPLACE FUNCTION private.set_lineup(p_match uuid,p_formations jsonb,p_players jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; t text; v text; n int; before jsonb; gone_a uuid[]; gone_b uuid[]; i int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status NOT IN ('scheduled','played') THEN RAISE EXCEPTION 'Modifica non consentita'; END IF;
 IF m.status='scheduled' AND EXISTS(SELECT FROM match_players WHERE match_id=p_match AND status='needs_reconfirm') THEN RAISE EXCEPTION 'Attendi le riconferme'; END IF;
 FOREACH t IN ARRAY ARRAY['A','B'] LOOP
  v:=p_formations->>t;
  IF v IS NULL OR v !~ '^[1-9](-[1-9]){1,4}$' OR
   (SELECT sum(x::int) FROM unnest(string_to_array(v,'-')) x)<>m.format-1 THEN RAISE EXCEPTION 'Modulo non valido'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_players) p WHERE p->>'team'=t) > m.format THEN RAISE EXCEPTION 'Troppi giocatori'; END IF;
  INSERT INTO match_lineups VALUES(p_match,t,v) ON CONFLICT(match_id,team) DO UPDATE SET formation=v;
 END LOOP;
 SELECT jsonb_object_agg(id,team) INTO before FROM match_players WHERE match_id=p_match AND status='confirmed';
 UPDATE match_players mp SET team=p.team,pitch_x=p.x,pitch_y=p.y,pitch_role=p.role
 FROM jsonb_to_recordset(p_players) p(id uuid,team text,x real,y real,role text)
 WHERE mp.match_id=p_match AND mp.id=p.id AND mp.status='confirmed' AND p.team IN ('A','B')
  AND p.role IN ('POR','DIF','CEN','ATT') AND p.x IS NOT NULL AND p.y IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 OR n<>jsonb_array_length(p_players) OR n<>(SELECT count(*) FROM match_players WHERE match_id=p_match AND status='confirmed')
 THEN RAISE EXCEPTION 'Controlla gli iscritti e assegna tutti i giocatori'; END IF;
 -- Chi arriva da una squadra prende il turno in porta di chi ci è andato al suo posto.
 gone_a:=ARRAY(SELECT id FROM match_players WHERE match_id=p_match AND status='confirmed' AND team='B' AND before->>(id::text)='A' ORDER BY id);
 gone_b:=ARRAY(SELECT id FROM match_players WHERE match_id=p_match AND status='confirmed' AND team='A' AND before->>(id::text)='B' ORDER BY id);
 IF cardinality(gone_a)=cardinality(gone_b) AND NOT EXISTS(SELECT FROM jsonb_each_text(before) WHERE value IS NULL) THEN
  UPDATE goalkeeper_turns k SET player_id=CASE k.team WHEN 'A' THEN gone_b[array_position(gone_a,k.player_id)]
   ELSE gone_a[array_position(gone_b,k.player_id)] END
  WHERE k.match_id=p_match AND k.player_id=ANY(CASE k.team WHEN 'A' THEN gone_a ELSE gone_b END);
 ELSE
  DELETE FROM goalkeeper_turns WHERE match_id=p_match;
 END IF;
 IF m.status='played' THEN
  -- I gol già segnati seguono la squadra di chi li ha fatti; un assist tra avversari non vale più.
  UPDATE match_events e SET team=CASE WHEN e.type='own_goal' THEN CASE p.team WHEN 'A' THEN 'B' ELSE 'A' END ELSE p.team END,
   assist_id=CASE WHEN (SELECT q.team FROM match_players q WHERE q.id=e.assist_id)=p.team THEN e.assist_id END
  FROM match_players p WHERE e.match_id=p_match AND p.id=e.scorer_id;
  IF EXISTS(SELECT FROM match_events WHERE match_id=p_match GROUP BY team HAVING count(*)>CASE team WHEN 'A' THEN m.score_a ELSE m.score_b END)
  THEN RAISE EXCEPTION 'Con queste squadre i gol segnati superano il punteggio: togli prima quei gol dal Risultato'; END IF;
  UPDATE matches SET result_version=result_version+1 WHERE id=p_match;
  RETURN;
 END IF;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'lineup_ready',p_match,m.group_id,jsonb_build_object('body','Squadre pronte · Giochi con i '||
  case team when 'A' then 'Chiari' else 'Scuri' end)
 FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND status='confirmed';
END $$;

-- 3. Il minuto del gol è facoltativo e il risultato si notifica solo quando cambia il punteggio.
DO $do$
DECLARE src text; out text;
BEGIN
 src:=pg_get_functiondef('private.record_result(uuid,integer,integer,jsonb,integer)'::regprocedure);
 out:=replace(src,'t IS NULL OR e.minute IS NULL OR e.minute NOT BETWEEN','t IS NULL OR e.minute NOT BETWEEN');
 out:=replace(out,'AND user_id IS NOT NULL AND status=''confirmed'';','AND user_id IS NOT NULL AND status=''confirmed'''||
  ' AND (m.score_a,m.score_b) IS DISTINCT FROM (p_a,p_b);');
 IF out NOT LIKE '%IS DISTINCT FROM (p_a,p_b)%' OR out LIKE '%e.minute IS NULL%' THEN RAISE EXCEPTION 'record_result inattesa'; END IF;
 EXECUTE out;
 -- «Muro» ha senso solo se ogni gol della partita ha il minuto.
 src:=pg_get_functiondef('private.statistics(uuid,integer)'::regprocedure);
 out:=replace(src,'FROM events ev WHERE ev.match_id=g.id)','FROM events ev WHERE ev.match_id=g.id AND ev.minute IS NOT NULL)');
 IF out=src THEN RAISE EXCEPTION 'statistics inattesa'; END IF;
 EXECUTE out;
END $do$;
