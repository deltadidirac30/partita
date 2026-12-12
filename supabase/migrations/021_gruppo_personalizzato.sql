-- Il gruppo ha un'identità: stemma (foto), colore, motto e campo di casa. Li cambiano gli admin.
ALTER TABLE groups
 ADD COLUMN motto text CHECK(length(motto)<=80),
 ADD COLUMN color text CHECK(color IN ('stone','green','blue','violet','red','orange','yellow','black')),
 ADD COLUMN crest_url text CHECK(crest_url ~ '^https://'),
 ADD COLUMN home_field_id uuid REFERENCES fields ON DELETE SET NULL;
GRANT SELECT(motto,color,crest_url,home_field_id) ON groups TO authenticated;
CREATE INDEX ON groups(home_field_id);

CREATE FUNCTION private.update_group(p_group uuid,p_name text,p_motto text,p_color text,p_crest text,p_home uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT private.is_group_admin(p_group) THEN RAISE EXCEPTION 'Solo gli admin possono modificare il gruppo'; END IF;
 IF length(trim(p_name)) NOT BETWEEN 2 AND 60 THEN RAISE EXCEPTION 'Nome da 2 a 60 caratteri'; END IF;
 IF p_home IS NOT NULL AND NOT EXISTS(SELECT FROM fields WHERE id=p_home AND group_id=p_group) THEN RAISE EXCEPTION 'Campo non trovato'; END IF;
 UPDATE groups SET name=trim(p_name),motto=nullif(trim(p_motto),''),color=nullif(p_color,''),
  crest_url=nullif(p_crest,''),home_field_id=p_home WHERE id=p_group;
END $$;
SELECT private.expose('private.update_group(uuid,text,text,text,text,uuid)');
