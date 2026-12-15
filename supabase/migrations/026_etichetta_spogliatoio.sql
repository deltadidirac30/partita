-- «13-14» diventa «spogliatoio 13-14»: il nome si aggiunge sempre, tranne se è già scritto.
CREATE OR REPLACE FUNCTION private.place_label(v text,prefix text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE WHEN v IS NULL THEN NULL WHEN v ~* left(prefix,-1) THEN v ELSE prefix||' '||v END
$$;
