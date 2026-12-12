-- Stile dell'app scelto da ciascuno (Classico, Tabellone, Riflettori): segue l'account su tutti i dispositivi.
ALTER TABLE profiles ADD COLUMN app_style text CHECK(app_style IN ('classico','tabellone','riflettori'));
GRANT UPDATE(app_style) ON profiles TO authenticated;
