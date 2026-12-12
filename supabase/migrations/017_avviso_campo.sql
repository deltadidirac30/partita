-- L'avviso di campo e spogliatoio arriva anche a chi lo scrive e si può reinviare;
-- i promemoria automatici lo ripetono.

ALTER TABLE matches ADD COLUMN arrival_sent_at timestamptz;

CREATE FUNCTION private.arrival_text(m matches) RETURNS text LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT nullif(concat_ws(', ',private.place_label(m.pitch_label,'Campo'),private.place_label(m.locker_room,'spogliatoio')),'')
$$;

-- Invia l'avviso a tutti gli iscritti con account, chi organizza compreso.
CREATE FUNCTION private.send_arrival(m matches,again boolean) RETURNS int LANGUAGE plpgsql SET search_path=public AS $$
DECLARE n int; msg text:=private.arrival_text(m);
BEGIN
 IF msg IS NULL THEN RETURN 0; END IF;
 INSERT INTO notifications(user_id,type,match_id,group_id,payload)
 SELECT user_id,'arrival',m.id,m.group_id,jsonb_build_object('body',
  case when again then 'Promemoria · ' else '' end||upper(left(msg,1))||substr(msg,2)||' · '||m.field_name||' · '||
  to_char(m.starts_at at time zone 'Europe/Rome','HH24:MI'))
 FROM match_players WHERE match_id=m.id AND user_id IS NOT NULL AND status IN ('confirmed','needs_reconfirm');
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE matches SET arrival_sent_at=now() WHERE id=m.id;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION private.send_arrival(matches,boolean) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.set_arrival(p_match uuid,p_pitch text,p_locker text) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 p_pitch:=nullif(left(trim(p_pitch),40),'');
 p_locker:=nullif(left(trim(p_locker),40),'');
 IF (p_pitch,p_locker) IS NOT DISTINCT FROM (m.pitch_label,m.locker_room) THEN
  -- Stessi dati: vale come reinvio.
  IF m.arrival_sent_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Avviso appena inviato: riprova tra un minuto'; END IF;
  RETURN private.send_arrival(m,true);
 END IF;
 UPDATE matches SET pitch_label=p_pitch,locker_room=p_locker WHERE id=p_match RETURNING * INTO m;
 RETURN private.send_arrival(m,false);
END $$;

-- Reinvio a richiesta (al massimo una volta al minuto).
CREATE FUNCTION private.resend_arrival(p_match uuid) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status<>'scheduled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 IF private.arrival_text(m) IS NULL THEN RAISE EXCEPTION 'Scrivi prima campo o spogliatoio'; END IF;
 IF m.arrival_sent_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Avviso appena inviato: riprova tra un minuto'; END IF;
 RETURN private.send_arrival(m,true);
END $$;
SELECT private.expose('private.resend_arrival(uuid)');

-- Il promemoria di due ore prima e quello della sera prima riportano campo e spogliatoio, se già noti.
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
   'body',format('%s alle %s, %s%s — %s',case when soon then 'Si gioca' else 'Domani' end,
    to_char(m.starts_at at time zone 'Europe/Rome','HH24:MI'),m.field_name,
    coalesce(' ('||private.arrival_text(m)||')',''),
    case p.team when 'A' then 'maglia chiara' when 'B' then 'maglia scura'
    else 'porta una maglia chiara e una scura' end),
   'payment',case when not p.paid then m.payment_url end)
  FROM match_players p WHERE p.match_id=m.id AND p.user_id IS NOT NULL AND p.status IN ('confirmed','needs_reconfirm');
  UPDATE matches SET soon_sent=soon_sent OR soon,evening_sent=true WHERE id=m.id;
 END LOOP;
END $$;
