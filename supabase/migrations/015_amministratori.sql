-- Se il fondatore di un vecchio gruppo ha già lasciato il gruppo, subentra il primo admin.
UPDATE groups g SET created_by=(SELECT user_id FROM group_members WHERE group_id=g.id AND role='admin' ORDER BY joined_at,user_id LIMIT 1)
WHERE NOT EXISTS(SELECT FROM group_members WHERE group_id=g.id AND user_id=g.created_by AND role='admin');

CREATE OR REPLACE FUNCTION private.manage_group(p_group uuid,p_action text,p_user uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner_id uuid; successor uuid;
BEGIN
 SELECT created_by INTO owner_id FROM groups WHERE id=p_group FOR UPDATE;
 IF NOT FOUND OR NOT private.is_group_member(p_group) THEN RAISE EXCEPTION 'Gruppo non disponibile'; END IF;
 IF p_action IN ('promote','demote') THEN
  IF auth.uid() IS DISTINCT FROM owner_id OR p_user=owner_id THEN RAISE EXCEPTION 'Solo il titolare può scegliere gli admin'; END IF;
  UPDATE group_members SET role=case when p_action='promote' then 'admin' else 'member' end
  WHERE group_id=p_group AND user_id=p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membro non trovato'; END IF;
 ELSIF p_action='remove' AND p_user IS NOT NULL THEN
  IF p_user<>auth.uid() AND (NOT private.is_group_admin(p_group) OR
    (auth.uid() IS DISTINCT FROM owner_id AND EXISTS(SELECT FROM group_members WHERE group_id=p_group AND user_id=p_user AND role='admin')))
  THEN RAISE EXCEPTION 'Rimozione non consentita'; END IF;
  DELETE FROM group_members WHERE group_id=p_group AND user_id=p_user;
  IF owner_id=p_user OR owner_id IS NULL THEN
   SELECT user_id INTO successor FROM group_members WHERE group_id=p_group ORDER BY (role='admin') DESC,joined_at,user_id LIMIT 1;
   IF FOUND THEN
    UPDATE group_members SET role='admin' WHERE group_id=p_group AND user_id=successor;
    UPDATE groups SET created_by=successor WHERE id=p_group;
   ELSE DELETE FROM groups WHERE id=p_group;
   END IF;
  END IF;
 ELSIF p_action='renew' AND private.is_group_admin(p_group) THEN
  UPDATE groups SET invite_code=encode(extensions.gen_random_bytes(6),'hex') WHERE id=p_group;
 ELSE RAISE EXCEPTION 'Operazione non consentita';
 END IF;
END $$;
