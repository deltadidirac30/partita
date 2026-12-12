ALTER TABLE matches ADD COLUMN result_version int NOT NULL DEFAULT 0;
CREATE FUNCTION private.record_result(p_match uuid,p_a int,p_b int,p_events jsonb,p_version int) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; e record; t text; v text;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(m.group_id) OR m.status='cancelled' OR
    now()<m.starts_at+make_interval(mins=>m.duration_min) OR NOT EXISTS(
    SELECT FROM match_players WHERE match_id=p_match AND user_id=auth.uid() AND status='confirmed')
 THEN RAISE EXCEPTION 'Solo i partecipanti dopo la partita'; END IF;
 IF m.result_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Risultato già modificato. Ricarica la scheda.'; END IF;
 IF p_a IS NULL OR p_b IS NULL OR p_a NOT BETWEEN 0 AND 999 OR p_b NOT BETWEEN 0 AND 999 THEN RAISE EXCEPTION 'Punteggio non valido'; END IF;
 DELETE FROM match_events WHERE match_id=p_match;
 FOR e IN SELECT * FROM jsonb_to_recordset(p_events) r(scorer_id uuid,assist_id uuid,type text,minute int) LOOP
  SELECT team INTO t FROM match_players WHERE match_id=p_match AND user_id=e.scorer_id AND status='confirmed';
  IF t IS NULL OR e.minute IS NULL OR e.minute NOT BETWEEN 1 AND m.duration_min THEN RAISE EXCEPTION 'Controlla marcatore e minuto'; END IF;
  IF e.assist_id IS NOT NULL AND (e.type='own_goal' OR e.assist_id=e.scorer_id OR NOT EXISTS(
   SELECT FROM match_players WHERE match_id=p_match AND user_id=e.assist_id AND team=t AND status='confirmed'))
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
 FROM match_players WHERE match_id=p_match AND status='confirmed';
END $$;
SELECT private.expose('private.record_result(uuid,int,int,jsonb,int)');

CREATE FUNCTION private.statistics(p_group uuid,p_season int) RETURNS jsonb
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
), events AS (
 SELECT e.* FROM match_events e JOIN games g ON g.id=e.match_id
), appearances AS (
 SELECT p.user_id,p.team,g.id,g.seq,g.winner,g.price_per_person>0 AND NOT p.paid unpaid,
  g.seq-row_number() over(partition by p.user_id order by g.seq) island,
  (SELECT count(*) FROM events e WHERE e.match_id=g.id AND e.scorer_id=p.user_id AND e.type='goal') goals,
  (SELECT count(*) FROM events e WHERE e.match_id=g.id AND e.assist_id=p.user_id) assists,
  a.distance_m,a.sprints,
  EXISTS(SELECT FROM goalkeeper_turns k WHERE k.user_id=p.user_id AND k.match_id=g.id) keeper
 FROM games g JOIN match_players p ON g.id=p.match_id AND p.status='confirmed'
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
 SELECT s.*,p.nickname FROM stats s JOIN profiles p ON p.id=s.user_id
), pairs AS (
 SELECT a.nickname||' + '||b.nickname nickname,count(*) value FROM events e
 JOIN profiles a ON a.id=e.assist_id JOIN profiles b ON b.id=e.scorer_id
 GROUP BY e.assist_id,e.scorer_id,a.nickname,b.nickname
), saves AS (
 SELECT k.user_id,count(e.id) conceded FROM goalkeeper_turns k JOIN games g ON g.id=k.match_id
 LEFT JOIN events e ON e.match_id=g.id AND e.team<>k.team AND e.minute>k.start_min AND e.minute<=k.start_min+g.gk_rotation_min
 WHERE g.score_a+g.score_b=(SELECT count(*) FROM events ev WHERE ev.match_id=g.id) GROUP BY k.user_id
), withdrawals_count AS (
 SELECT user_id,count(*) value FROM withdrawals w JOIN season_matches m ON m.id=w.match_id
 WHERE w.starts_at-w.withdrawn_at<interval '3 hours' GROUP BY user_id
), badges AS (
 (SELECT 'Fedelissimo' label,p.nickname,count(*) value FROM appearances a JOIN profiles p ON p.id=a.user_id
 GROUP BY a.user_id,p.nickname,island ORDER BY 3 DESC LIMIT 1)
 UNION ALL (SELECT 'Talismano',nickname,rate FROM rankings WHERE played>=3 AND rate IS NOT NULL ORDER BY rate DESC LIMIT 1)
 UNION ALL (SELECT 'Coppia d’oro',nickname,value FROM pairs ORDER BY value DESC LIMIT 1)
 UNION ALL (SELECT 'Re dei ritiri dell’ultimo minuto',p.nickname,value FROM withdrawals_count w JOIN profiles p ON p.id=w.user_id ORDER BY value DESC LIMIT 1)
 UNION ALL (SELECT 'Bomber della serata',p.nickname,a.goals FROM appearances a JOIN profiles p ON a.user_id=p.id
 WHERE a.seq=(SELECT max(seq) FROM games) AND a.goals>0 ORDER BY a.goals DESC LIMIT 1)
 UNION ALL (SELECT 'Muro',p.nickname,conceded FROM saves k JOIN profiles p ON p.id=k.user_id ORDER BY conceded LIMIT 1)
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
SELECT private.expose('private.statistics(uuid,int)');
