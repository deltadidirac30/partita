ALTER TABLE matches ADD COLUMN field_booked boolean NOT NULL DEFAULT false;
CREATE FUNCTION private.organize(p_match uuid,p_action text,p_player uuid,p_value boolean)
 RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches; n int;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match FOR UPDATE;
 IF NOT FOUND OR NOT private.manager(m) OR m.status='cancelled' THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 CASE p_action
 WHEN 'book' THEN UPDATE matches SET field_booked=p_value WHERE id=p_match;
 WHEN 'paid' THEN UPDATE match_players SET paid=p_value, verified=p_value
  WHERE match_id=p_match AND user_id=p_player AND status IN ('confirmed','needs_reconfirm');
 WHEN 'verify' THEN UPDATE match_players SET verified=p_value
  WHERE match_id=p_match AND user_id=p_player AND paid AND status IN ('confirmed','needs_reconfirm');
 WHEN 'remind' THEN
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT user_id,'payment_due',m.id,m.group_id,jsonb_build_object('body','Quota da pagare · '||m.field_name||' · '||
    private.moment(m.starts_at),'payment',m.payment_url)
  FROM match_players WHERE match_id=p_match AND user_id IS NOT NULL AND status IN ('confirmed','needs_reconfirm')
   AND NOT paid AND (m.price_per_person>0 OR m.payment_url IS NOT NULL);
 ELSE RAISE EXCEPTION 'Azione non valida';
 END CASE;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
SELECT private.expose('private.organize(uuid,text,uuid,boolean)');

-- Cambiando campo serve una nuova prenotazione.
CREATE FUNCTION private.clear_booking() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF new.field_id IS DISTINCT FROM old.field_id THEN new.field_booked:=false; END IF;
 RETURN new;
END $$;
CREATE TRIGGER clear_booking BEFORE UPDATE OF field_id ON matches FOR EACH ROW EXECUTE FUNCTION private.clear_booking();
