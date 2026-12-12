CREATE TABLE preferences(
 user_id uuid PRIMARY KEY REFERENCES profiles ON DELETE CASCADE,
 muted text[] NOT NULL DEFAULT '{}'
);
ALTER TABLE preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON preferences FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON preferences TO authenticated;
CREATE POLICY "Preferenze personali" ON preferences TO authenticated USING(user_id=(select auth.uid())) WITH CHECK(user_id=(select auth.uid()));
CREATE FUNCTION private.filter_notification() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT FROM preferences WHERE user_id=new.user_id AND new.type=ANY(muted)) THEN RETURN null; END IF;
 RETURN new;
END $$;
CREATE TRIGGER filter_notification BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION private.filter_notification();
CREATE FUNCTION private.save_push_subscription(p_endpoint text,p_p256dh text,p_auth text,p_user_agent text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF p_endpoint !~ '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/' THEN
  RAISE EXCEPTION 'Servizio push non supportato';
 END IF;
 INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,user_agent)
 VALUES(auth.uid(),p_endpoint,p_p256dh,p_auth,left(p_user_agent,300))
 ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,user_agent=excluded.user_agent;
END $$;
SELECT private.expose('private.save_push_subscription(text,text,text,text)');
CREATE FUNCTION private.color_name(c text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE lower(c) WHEN '#ffffff' THEN 'BIANCA' WHEN '#121212' THEN 'NERA' WHEN '#d62035' THEN 'ROSSA'
 WHEN '#185adb' THEN 'BLU' WHEN '#ffe438' THEN 'GIALLA' WHEN '#009954' THEN 'VERDE' WHEN '#ff7700' THEN 'ARANCIONE' ELSE c END
$$;

ALTER TABLE matches ADD COLUMN evening_sent boolean NOT NULL DEFAULT false, ADD COLUMN soon_sent boolean NOT NULL DEFAULT false;
CREATE FUNCTION private.reminders() RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE m matches; soon boolean;
BEGIN
 FOR m IN SELECT * FROM matches WHERE status='scheduled' AND starts_at>now() AND (
  (NOT soon_sent AND starts_at<=now()+interval '2 hours') OR
  (NOT evening_sent AND (starts_at at time zone 'Europe/Rome')::date=(now() at time zone 'Europe/Rome')::date+1
   AND (now() at time zone 'Europe/Rome')::time>='18:00')) FOR UPDATE LOOP
  soon:=m.starts_at<=now()+interval '2 hours';
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'reminder',m.id,m.group_id,jsonb_build_object('kind',case when soon then 'soon' else 'evening' end,
   'body',format('%s alle %s · %s · Maglia %s',case when soon then 'Si gioca' else 'Domani' end,
    to_char(m.starts_at at time zone 'Europe/Rome','HH24:MI'),m.field_name,
    case p.team when 'A' then private.color_name(m.shirt_color_a) when 'B' then private.color_name(m.shirt_color_b)
    else private.color_name(m.shirt_color_a)||' / '||private.color_name(m.shirt_color_b) end),
   'payment',case when not p.paid then m.payment_url end)
  FROM match_players p WHERE p.match_id=m.id AND p.status IN ('confirmed','needs_reconfirm');
  UPDATE matches SET soon_sent=soon_sent OR soon,evening_sent=true WHERE id=m.id;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.reminders() FROM PUBLIC,anon,authenticated;

-- Solo Supabase
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
SELECT cron.schedule('partita-riconferme','*/5 * * * *','select private.expire_places()');
SELECT cron.schedule('partita-promemoria','*/5 * * * *','select private.reminders()');
GRANT SELECT,INSERT,UPDATE ON push_config TO service_role;
GRANT SELECT,DELETE ON push_subscriptions TO service_role;
GRANT SELECT ON notifications TO service_role;
INSERT INTO push_config(key,value) VALUES('webhook_secret',encode(extensions.gen_random_bytes(32),'hex'));
CREATE FUNCTION private.dispatch_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT FROM push_subscriptions WHERE user_id=new.user_id) THEN
  PERFORM net.http_post(
    url:='https://zfgckamulyptirxlriqf.supabase.co/functions/v1/send-push',
    headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',(SELECT value FROM push_config WHERE key='webhook_secret')),
    body:=jsonb_build_object('notification_id',new.id),timeout_milliseconds:=10000);
 END IF;
 RETURN new;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Invio push non disponibile'; RETURN new;
END $$;
REVOKE ALL ON FUNCTION private.dispatch_push() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER dispatch AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION private.dispatch_push();
