-- Avvisi pronti: chi organizza sceglie un messaggio e lo manda agli iscritti con un tocco.
-- Il tempo che manca lo calcola il database al momento dell'invio, così è sempre giusto.
ALTER TABLE matches ADD COLUMN nudge_sent_at timestamptz;
ALTER TABLE notifications DROP CONSTRAINT notifications_type_check,
 ADD CONSTRAINT notifications_type_check CHECK(type IN ('match_created','spot_free','match_full',
 'promoted_from_waitlist','match_changed','match_cancelled','reminder','lineup_ready','result','keeper_draw',
 'payment_due','arrival','nudge'));

-- «La partita inizia tra 2 ore, alle 20:00.»
CREATE FUNCTION private.countdown(t timestamptz) RETURNS text LANGUAGE plpgsql STABLE SET search_path=public AS $$
DECLARE
 mins numeric:=extract(epoch FROM t-now())/60;
 here timestamp:=t at time zone 'Europe/Rome';
 days int:=here::date-(now() at time zone 'Europe/Rome')::date;
 clock text:='alle '||to_char(here,'HH24:MI');
 halves int; hours int;
BEGIN
 IF mins<=0 THEN RETURN 'La partita è iniziata '||clock||'.'; END IF;
 IF mins<=5 THEN RETURN 'La partita sta per iniziare, '||clock||'.'; END IF;
 IF mins>=750 THEN
  RETURN 'La partita è '||CASE days WHEN 0 THEN 'oggi' WHEN 1 THEN 'domani'
   ELSE (ARRAY['lunedì','martedì','mercoledì','giovedì','venerdì','sabato','domenica'])[extract(isodow FROM here)::int]
   ||' '||extract(day FROM here) END||' '||clock||'.';
 END IF;
 IF mins<57.5 THEN RETURN 'La partita inizia tra '||(round(mins/5)*5)::int||' minuti, '||clock||'.'; END IF;
 halves:=round(mins/30); hours:=halves/2;
 RETURN 'La partita inizia tra '||CASE hours WHEN 1 THEN 'un''ora' ELSE hours||' ore' END||
  CASE WHEN halves%2=1 THEN ' e mezza' ELSE '' END||', '||clock||'.';
END $$;

CREATE FUNCTION private.nudge_body(m matches,p_key text,p_team text) RETURNS text LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT private.countdown(m.starts_at)||' '||CASE p_key
  WHEN 'office' THEN 'Inizia a terminare il lavoro in ufficio.'
  WHEN 'laptop' THEN 'Chiudi il PC e vieni a giocare.'
  WHEN 'bag' THEN 'Prepara la borsa: scarpe, acqua e '||CASE p_team WHEN 'A' THEN 'maglia chiara.' WHEN 'B' THEN 'maglia scura.'
   ELSE 'una maglia chiara e una scura.' END
  WHEN 'leave' THEN 'È ora di partire. Ci vediamo al campo: '||m.field_name||'.'
  WHEN 'late' THEN 'Se sei in ritardo, avvisa nel gruppo.'
  WHEN 'waiting' THEN 'Siamo già al campo, ti aspettiamo'||coalesce(': '||private.arrival_text(m),'')||'.'
 END
$$;
REVOKE ALL ON FUNCTION private.countdown(timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.nudge_body(matches,text,text) FROM PUBLIC,anon,authenticated;

-- Testi da scegliere, già completi: quello che si legge è quello che parte.
CREATE FUNCTION private.nudge_options(p_match uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match;
 IF NOT FOUND OR NOT private.manager(m) THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 RETURN (SELECT jsonb_agg(jsonb_build_object('key',k,'body',private.nudge_body(m,k,null)) ORDER BY o)
  FROM unnest(ARRAY['office','laptop','bag','leave','late','waiting']) WITH ORDINALITY x(k,o));
END $$;
SELECT private.expose('private.nudge_options(uuid)');

-- Solo agli iscritti con account, chi scrive compreso; al massimo un avviso al minuto.
CREATE FUNCTION private.send_nudge(p_match uuid,p_key text) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; n int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 IF m.starts_at<now()-interval '30 minutes' THEN RAISE EXCEPTION 'La partita è già iniziata'; END IF;
 IF private.nudge_body(m,p_key,null) IS NULL THEN RAISE EXCEPTION 'Avviso non valido'; END IF;
 IF m.nudge_sent_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Avviso appena inviato: riprova tra un minuto'; END IF;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'nudge',m.id,m.group_id,jsonb_build_object('key',p_key,'body',private.nudge_body(m,p_key,team))
 FROM match_players WHERE match_id=m.id AND user_id IS NOT NULL AND status IN ('confirmed','needs_reconfirm');
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'Nessun iscritto da avvisare'; END IF;
 UPDATE matches SET nudge_sent_at=now() WHERE id=m.id;
 RETURN n;
END $$;
SELECT private.expose('private.send_nudge(uuid,text)');
