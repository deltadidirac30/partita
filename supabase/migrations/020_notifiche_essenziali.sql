-- Le notifiche essenziali della partita non si possono silenziare: le preferenze valgono
-- solo per sorteggio dei portieri, squadre pronte e risultati.
CREATE OR REPLACE FUNCTION private.filter_notification() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF new.type IN ('keeper_draw','lineup_ready','result')
  AND EXISTS(SELECT FROM preferences WHERE user_id=new.user_id AND new.type=ANY(muted)) THEN RETURN null; END IF;
 RETURN new;
END $$;
UPDATE preferences SET muted=ARRAY(SELECT t FROM unnest(muted) t WHERE t IN ('keeper_draw','lineup_ready','result'));
