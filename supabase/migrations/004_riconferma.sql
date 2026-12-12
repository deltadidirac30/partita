CREATE FUNCTION private.change_match(p_match uuid,p_field uuid,p_start timestamptz) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches:=private.open_match(p_match); f fields;
BEGIN
 IF NOT private.manager(m) THEN RAISE EXCEPTION 'Solo chi organizza può modificare'; END IF;
 IF p_start IS NULL AND p_field IS NULL THEN
  UPDATE matches SET status='cancelled' WHERE id=p_match;
 ELSE
  SELECT * INTO f FROM fields WHERE id=p_field AND group_id=m.group_id;
  IF NOT FOUND OR p_start<=now() THEN RAISE EXCEPTION 'Verifica orario e campo'; END IF;
  UPDATE matches SET starts_at=p_start,field_id=f.id,field_name=f.name,field_address=f.address,
   field_lat=f.lat,field_lng=f.lng WHERE id=p_match;
 END IF;
END $$;
SELECT private.expose('private.change_match(uuid,uuid,timestamptz)');

CREATE FUNCTION private.changes() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF (new.starts_at,new.field_id) IS DISTINCT FROM (old.starts_at,old.field_id) THEN
  new.revision:=old.revision+1;
  new.reconfirm_by:=least(now()+interval '12 hours',new.starts_at-interval '2 hours');
  UPDATE match_players SET status='needs_reconfirm',updated_at=now() WHERE match_id=new.id AND status='confirmed';
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'match_changed',new.id,new.group_id,jsonb_build_object(
   'body',format('Partita cambiata · %s · %s. %s',private.moment(new.starts_at),new.field_name,
    case when status='needs_reconfirm' then 'Riconfermi?' else 'Sei in lista.' end),
   'old_starts_at',old.starts_at,'new_starts_at',new.starts_at,'old_field',old.field_name,'new_field',new.field_name)
   FROM match_players WHERE match_id=new.id AND status IN ('needs_reconfirm','waitlist');
 ELSIF new.status='cancelled' AND old.status<>'cancelled' THEN
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'match_cancelled',new.id,new.group_id,jsonb_build_object('body','Partita annullata · '||private.moment(new.starts_at)||' · '||new.field_name)
  FROM match_players WHERE match_id=new.id AND status<>'declined';
 END IF;
 new.updated_at:=now();
 RETURN new;
END $$;
CREATE TRIGGER changes BEFORE UPDATE ON matches FOR EACH ROW EXECUTE FUNCTION private.changes();

CREATE FUNCTION private.reconfirm_match(p_match uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches:=private.open_match(p_match);
BEGIN
 IF m.reconfirm_by<=clock_timestamp() THEN RAISE EXCEPTION 'Tempo scaduto. Il posto sarà liberato entro cinque minuti.'; END IF;
 UPDATE match_players SET status='confirmed',confirmed_revision=m.revision,updated_at=now()
 WHERE match_id=p_match AND user_id=auth.uid() AND status='needs_reconfirm';
 IF NOT FOUND THEN RAISE EXCEPTION 'Niente da riconfermare'; END IF;
END $$;
SELECT private.expose('private.reconfirm_match(uuid)');
CREATE FUNCTION private.expire_places() RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
DECLARE m matches; person uuid;
BEGIN
 FOR m IN SELECT * FROM matches WHERE status='scheduled' AND reconfirm_by<=now() ORDER BY id FOR UPDATE LOOP
  FOR person IN SELECT user_id FROM match_players WHERE match_id=m.id AND status='needs_reconfirm' LOOP
   PERFORM private.release_spot(m,person,false);
  END LOOP;
  UPDATE matches SET reconfirm_by=null WHERE id=m.id;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.expire_places() FROM PUBLIC,anon,authenticated;
