CREATE FUNCTION private.set_lineup(p_match uuid,p_formations jsonb,p_players jsonb) RETURNS void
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
 WHERE mp.match_id=p_match AND mp.user_id=p.id AND mp.status='confirmed' AND p.team IN ('A','B')
  AND p.role IN ('POR','DIF','CEN','ATT') AND p.x IS NOT NULL AND p.y IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 OR n<>jsonb_array_length(p_players) OR n<>(SELECT count(*) FROM match_players WHERE match_id=p_match AND status='confirmed')
 THEN RAISE EXCEPTION 'Controlla gli iscritti e assegna tutti i giocatori'; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=p_match;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'lineup_ready',p_match,m.group_id,jsonb_build_object('body','Squadre pronte · Giochi con la maglia '||
  private.color_name(case team when 'A' then m.shirt_color_a else m.shirt_color_b end))
 FROM match_players WHERE match_id=p_match AND status='confirmed';
END $$;
SELECT private.expose('private.set_lineup(uuid,jsonb,jsonb)');
CREATE FUNCTION private.ratings(p_group uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce(jsonb_object_agg(user_id,rating),'{}') FROM (
  SELECT p.user_id,avg(case when m.score_a=m.score_b then 0.5 when (m.score_a>m.score_b)=(p.team='A') then 1 else 0 end) rating
  FROM matches m JOIN match_players p ON m.id=p.match_id
  WHERE m.status='played' AND p.team IS NOT NULL AND m.group_id=p_group AND private.is_group_member(p_group) GROUP BY p.user_id
 ) r
$$;
SELECT private.expose('private.ratings(uuid)');
