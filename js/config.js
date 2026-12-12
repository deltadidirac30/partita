// Configurazione pubblica del client Supabase.
// La publishable key è pensata per stare nel browser: i dati li protegge RLS.
// Valori presi da .env.local (stesso contenuto, vedi .env.example).
window.PARTITA_CONFIG = {
    SUPABASE_URL: 'https://<project-ref>.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_xxxxxxxxxxxxxxxx',
    SITE_URL: 'https://deltadidirac30.github.io/partita/',
};
