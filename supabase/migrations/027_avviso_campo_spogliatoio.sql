-- «Campo 4, spogliatoio 13-14» anche tra gli avvisi pronti, quando è stato inserito.
CREATE OR REPLACE FUNCTION private.nudge_body(m matches,p_key text,p_team text) RETURNS text LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT private.countdown(m.starts_at)||' '||CASE p_key
  WHEN 'place' THEN upper(left(private.arrival_text(m),1))||substr(private.arrival_text(m),2)||', '||m.field_name||'.'
  WHEN 'office' THEN 'Inizia a terminare il lavoro in ufficio.'
  WHEN 'laptop' THEN 'Chiudi il PC e vieni a giocare.'
  WHEN 'bag' THEN 'Prepara la borsa: scarpe, acqua e '||CASE p_team WHEN 'A' THEN 'maglia chiara.' WHEN 'B' THEN 'maglia scura.'
   ELSE 'una maglia chiara e una scura.' END
  WHEN 'leave' THEN 'È ora di partire. Ci vediamo al campo: '||m.field_name||'.'
  WHEN 'late' THEN 'Se sei in ritardo, avvisa nel gruppo.'
  WHEN 'waiting' THEN 'Siamo già al campo, ti aspettiamo'||coalesce(': '||private.arrival_text(m),'')||'.'
 END
$$;

CREATE OR REPLACE FUNCTION private.nudge_options(p_match uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE m matches;
BEGIN
 SELECT * INTO m FROM matches WHERE id=p_match;
 IF NOT FOUND OR NOT private.manager(m) THEN RAISE EXCEPTION 'Operazione non consentita'; END IF;
 RETURN (SELECT jsonb_agg(jsonb_build_object('key',k,'body',private.nudge_body(m,k,null)) ORDER BY o)
  FROM unnest(ARRAY['place','office','laptop','bag','leave','late','waiting']) WITH ORDINALITY x(k,o)
  WHERE private.nudge_body(m,k,null) IS NOT NULL);
END $$;
