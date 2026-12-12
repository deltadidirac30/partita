const VERSION='partita-v0.3.0'
const shell=['js/views/alerts.js','js/views/matches.js','vendor/leaflet/leaflet.js','vendor/leaflet/leaflet.css','./','index.html','style.css','manifest.webmanifest','icons/stadio.svg','icons/mark.svg','icons/icon-192.png','icons/icon-512.png','fonts/barlow.woff2','fonts/manrope.woff2','vendor/supabase.js','js/config.js','js/core.js','js/views/account.js','js/app.js']
self.addEventListener('install',e=>e.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(shell))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('partita-v')&&key!==VERSION)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return
 e.respondWith(fetch(req).catch(async()=>await caches.match(req,{ignoreSearch:true})||Response.error()))
})
