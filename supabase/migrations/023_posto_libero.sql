-- Le notifiche della partita arrivano solo a chi ha detto «Ci sono» (o è in lista d'attesa).
-- Unica eccezione oltre alla convocazione: «Posto libero» va anche a chi non ha ancora risposto,
-- ma non più a chi ha detto di no (né a chi ha appena lasciato il posto).
CREATE OR REPLACE FUNCTION private.drop_place(m matches,entry uuid,voluntary boolean) RETURNS void
 LANGUAGE plpgsql SET search_path=public AS $$
DECLARE cutoff constant interval:=interval '3 hours'; previous match_players; next_row match_players; n int;
BEGIN
 SELECT * INTO previous FROM match_players WHERE id=entry AND match_id=m.id;
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE match_players SET status='declined',confirmed_revision=null,waitlist_since=null,team=null,
  pitch_x=null,pitch_y=null,pitch_role=null,updated_at=now() WHERE id=entry;
 IF previous.status NOT IN ('confirmed','needs_reconfirm') THEN RETURN; END IF;
 DELETE FROM goalkeeper_turns WHERE match_id=m.id;
 IF voluntary AND previous.user_id IS NOT NULL THEN
  INSERT INTO withdrawals(match_id,user_id,starts_at) VALUES(m.id,previous.user_id,m.starts_at);
 END IF;
 SELECT * INTO next_row FROM match_players WHERE match_id=m.id AND status='waitlist' ORDER BY waitlist_since,id LIMIT 1;
 IF FOUND AND m.starts_at-now()>=cutoff THEN
  UPDATE match_players SET status='confirmed',confirmed_revision=m.revision,waitlist_since=null,updated_at=now() WHERE id=next_row.id;
  IF next_row.user_id IS NOT NULL THEN
   INSERT INTO notifications(user_id,type,match_id,group_id,payload)
   VALUES(next_row.user_id,'promoted_from_waitlist',m.id,m.group_id,jsonb_build_object('body','Si è liberato un posto, sei dentro!'));
  END IF;
 ELSE
  SELECT count(*) INTO n FROM match_players WHERE match_id=m.id AND status IN ('confirmed','needs_reconfirm');
  INSERT INTO notifications(user_id,type,match_id,group_id,payload)
  SELECT g.user_id,'spot_free',m.id,m.group_id,jsonb_build_object('body',format('Posto libero · %s · %s/%s',private.moment(m.starts_at),n,m.capacity))
  FROM group_members g LEFT JOIN match_players p ON p.match_id=m.id AND p.user_id=g.user_id
  WHERE g.group_id=m.group_id AND (p.status='waitlist' OR (next_row.id IS NULL AND p.status IS NULL AND g.user_id IS DISTINCT FROM previous.user_id)
  OR EXISTS(SELECT FROM match_players q WHERE q.match_id=m.id AND q.status='waitlist' AND q.invited_by=g.user_id));
 END IF;
END $$;
