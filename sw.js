// Service worker di Partita — scheletro da completare (vedi PROMPT_CODEX.md, sezione PWA).
// Aumenta VERSION a ogni rilascio: i telefoni scaricano i file nuovi.
const VERSION = 'partita-v0.0.1';

self.addEventListener('install', (event) => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

// Chrome su Android mostra il prompt di installazione solo se c'è un handler fetch.
self.addEventListener('fetch', () => { /* TODO: cache del guscio dell'app + fallback offline */ });

// TODO: 'push' e 'notificationclick' come in traccia-libri-sito/sw.js
