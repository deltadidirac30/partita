CREATE FUNCTION private.new_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE nick text := trim(new.raw_user_meta_data->>'nickname');
BEGIN
 INSERT INTO profiles(id,nickname) VALUES(new.id,case when length(nick) between 2 and 30 then nick else 'Giocatore' end);
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION private.new_profile() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.new_profile();

CREATE FUNCTION private.create_group(p_name text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE g uuid;
BEGIN
 INSERT INTO groups(name,created_by) VALUES(trim(p_name),auth.uid()) RETURNING id INTO g;
 RETURN g;
END $$;
SELECT private.expose('private.create_group(text)');

CREATE FUNCTION private.manage_group(p_group uuid,p_action text,p_user uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM 1 FROM groups WHERE id=p_group FOR UPDATE;
 IF NOT private.is_group_member(p_group) OR
    NOT (private.is_group_admin(p_group) OR (p_action='remove' AND p_user=auth.uid())) IS TRUE
 THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 CASE p_action
 WHEN 'renew' THEN UPDATE groups SET invite_code=encode(extensions.gen_random_bytes(6),'hex') WHERE id=p_group;
 WHEN 'promote' THEN UPDATE group_members SET role='admin' WHERE group_id=p_group AND user_id=p_user;
 WHEN 'remove' THEN
  DELETE FROM group_members WHERE group_id=p_group AND user_id=p_user;
  IF NOT EXISTS(SELECT FROM group_members WHERE group_id=p_group AND role='admin') THEN
   UPDATE group_members SET role='admin' WHERE group_id=p_group AND user_id=(
    SELECT user_id FROM group_members WHERE group_id=p_group ORDER BY joined_at,user_id LIMIT 1);
   IF NOT FOUND THEN DELETE FROM groups WHERE id=p_group; END IF;
  END IF;
 ELSE RAISE EXCEPTION 'Azione sconosciuta';
 END CASE;
END $$;
SELECT private.expose('private.manage_group(uuid,text,uuid)');
CREATE POLICY "Nessun accesso client" ON push_config FOR ALL TO authenticated USING(false) WITH CHECK(false);
