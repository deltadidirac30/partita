// Estensione futura per attività personali. Prima di abilitarla occorre
// garantire autorizzazioni limitate e revocabili. Nessun token nel browser.
/** @typedef {{activities: (start: Date, end: Date) => Promise<File[]>}} ActivityProvider */
/** @type {ActivityProvider|null} */
export const garmin = null
