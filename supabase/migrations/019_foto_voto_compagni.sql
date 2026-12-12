-- Foto profilo e voto dei compagni.

-- 1. Voto dei compagni ------------------------------------------------------------
-- Ognuno può dare un voto da 1 a 5 ai compagni dei suoi gruppi. I singoli voti restano
-- privati: si vede solo la media, e solo quando i voti sono almeno due.
CREATE TABLE peer_ratings(
 rater_id uuid NOT NULL REFERENCES profiles ON DELETE CASCADE,
 rated_id uuid NOT NULL REFERENCES profiles ON DELETE CASCADE,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(rater_id,rated_id),
 CHECK(rater_id<>rated_id)
);
CREATE INDEX ON peer_ratings(rated_id);
ALTER TABLE peer_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON peer_ratings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON peer_ratings TO authenticated;
CREATE POLICY "Solo i voti che ho dato" ON peer_ratings FOR SELECT TO authenticated USING(rater_id=(select auth.uid()));

CREATE FUNCTION private.rate_teammate(p_user uuid,p_rating int) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR p_user=auth.uid() OR NOT private.teammate(p_user) THEN RAISE EXCEPTION 'Puoi votare solo i compagni dei tuoi gruppi'; END IF;
 IF p_rating IS NULL THEN DELETE FROM peer_ratings WHERE rater_id=auth.uid() AND rated_id=p_user; RETURN; END IF;
 IF p_rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Voto da 1 a 5'; END IF;
 INSERT INTO peer_ratings(rater_id,rated_id,rating) VALUES(auth.uid(),p_user,p_rating)
 ON CONFLICT(rater_id,rated_id) DO UPDATE SET rating=excluded.rating,updated_at=now();
END $$;
SELECT private.expose('private.rate_teammate(uuid,integer)');

-- Media dei voti ricevuti dai compagni: { id: { avg, n } }, solo con almeno due voti.
CREATE FUNCTION private.peer_scores() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce(jsonb_object_agg(rated_id,jsonb_build_object('avg',round(avg_rating,2),'n',n)),'{}') FROM (
  SELECT rated_id,avg(rating) avg_rating,count(*) n FROM peer_ratings
  WHERE rated_id=auth.uid() OR private.teammate(rated_id)
  GROUP BY rated_id HAVING count(*)>=2
 ) r
$$;
SELECT private.expose('private.peer_scores()');

-- 2. Foto profilo -------------------------------------------------------------------
ALTER TABLE profiles ADD COLUMN photo_url text CHECK(photo_url ~ '^https://');
GRANT UPDATE(photo_url) ON profiles TO authenticated;

-- Solo Supabase: lo spazio file per le foto (non esiste nel Postgres dei test locali).
-- Cartella per utente (<id utente>/<nome casuale>), lettura pubblica tramite URL non indovinabile.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('avatars','avatars',true,400000,ARRAY['image/jpeg','image/webp','image/png'])
ON CONFLICT(id) DO NOTHING;
CREATE POLICY "Foto: carico nella mia cartella" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='avatars' AND (storage.foldername(name))[1]=(select auth.uid())::text);
CREATE POLICY "Foto: aggiorno le mie" ON storage.objects FOR UPDATE TO authenticated
 USING(bucket_id='avatars' AND (storage.foldername(name))[1]=(select auth.uid())::text);
CREATE POLICY "Foto: cancello le mie" ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='avatars' AND (storage.foldername(name))[1]=(select auth.uid())::text);
