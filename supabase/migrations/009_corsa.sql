CREATE FUNCTION private.save_activity(p_match uuid,p_summary jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; a match_activities; pt jsonb;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(m.group_id) OR m.status='cancelled' OR m.starts_at>now() OR
 NOT EXISTS(SELECT FROM match_players WHERE match_id=p_match AND user_id=auth.uid() AND status='confirmed')
 THEN RAISE EXCEPTION 'Attività non consentita'; END IF;
 IF p_summary IS NULL THEN DELETE FROM match_activities WHERE match_id=p_match AND user_id=auth.uid(); RETURN; END IF;
 SELECT * INTO a FROM jsonb_populate_record(null::match_activities,p_summary);
 IF a.source NOT IN ('fit','gpx') OR a.duration_s>m.duration_min*60 OR a.duration_s IS NULL OR a.distance_m IS NULL
 OR a.heat_points IS NULL OR jsonb_array_length(a.heat_points)>800 OR a.max_speed_kmh<0 OR a.sprints<0
 THEN RAISE EXCEPTION 'Attività non valida'; END IF;
 FOR pt IN SELECT * FROM jsonb_array_elements(a.heat_points) LOOP
  IF jsonb_array_length(pt)<>2 OR jsonb_typeof(pt->0)<>'number' OR jsonb_typeof(pt->1)<>'number'
   OR (pt->>0)::numeric NOT BETWEEN 0 AND 1 OR (pt->>1)::numeric NOT BETWEEN 0 AND 1
   THEN RAISE EXCEPTION 'Usa soltanto punti normalizzati'; END IF;
 END LOOP;
 INSERT INTO match_activities(match_id,user_id,source,distance_m,duration_s,avg_hr,max_speed_kmh,sprints,heat_points)
 VALUES(p_match,auth.uid(),a.source,a.distance_m,a.duration_s,a.avg_hr,a.max_speed_kmh,a.sprints,a.heat_points)
 ON CONFLICT(match_id,user_id) DO UPDATE SET source=a.source,distance_m=a.distance_m,duration_s=a.duration_s,
 avg_hr=a.avg_hr,max_speed_kmh=a.max_speed_kmh,sprints=a.sprints,heat_points=a.heat_points,created_at=now();
END $$;
SELECT private.expose('private.save_activity(uuid,jsonb)');
