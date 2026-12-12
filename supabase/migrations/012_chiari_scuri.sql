CREATE OR REPLACE FUNCTION private.create_match(p_group uuid,p_field uuid,p_start timestamptz,p_details jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f fields; m matches;
BEGIN
 SELECT * INTO f FROM fields WHERE id=p_field AND group_id=p_group;
 IF NOT FOUND OR NOT private.is_group_member(p_group) OR p_start<=now() THEN RAISE EXCEPTION 'Verifica campo e data futura'; END IF;
 INSERT INTO matches(group_id,created_by,field_id,field_name,field_address,field_lat,field_lng,starts_at,format,duration_min,
  price_per_person,payment_url,notes)
 VALUES(p_group,auth.uid(),f.id,f.name,f.address,f.lat,f.lng,p_start,(p_details->>'format')::int,(p_details->>'duration')::int,
  nullif(p_details->>'price','')::numeric,nullif(p_details->>'payment',''),p_details->>'notes') RETURNING * INTO m;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'match_created',m.id,p_group,jsonb_build_object('body','Nuova partita · '||private.moment(p_start)||' · '||f.name)
 FROM group_members WHERE group_id=p_group;
 RETURN m.id;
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
 WHERE mp.match_id=p_match AND mp.user_id=p.id AND mp.status='confirmed' AND p.team IN ('A','B')
  AND p.role IN ('POR','DIF','CEN','ATT') AND p.x IS NOT NULL AND p.y IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 OR n<>jsonb_array_length(p_players) OR n<>(SELECT count(*) FROM match_players WHERE match_id=p_match AND status='confirmed')
 THEN RAISE EXCEPTION 'Controlla gli iscritti e assegna tutti i giocatori'; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=p_match;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'lineup_ready',p_match,m.group_id,jsonb_build_object('body','Squadre pronte · Giochi con i '||
  case team when 'A' then 'Chiari' else 'Scuri' end)
 FROM match_players WHERE match_id=p_match AND status='confirmed';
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
  FROM match_players p WHERE p.match_id=m.id AND p.status IN ('confirmed','needs_reconfirm');
  UPDATE matches SET soon_sent=soon_sent OR soon,evening_sent=true WHERE id=m.id;
 END LOOP;
END $$;
DROP FUNCTION private.color_name(text);
