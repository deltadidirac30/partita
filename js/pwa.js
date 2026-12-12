import { db, icon, state as s, $, result, rpc, toast, on, task, SUPABASE_URL } from './core.js'
// Si possono silenziare solo gli avvisi secondari: convocazioni, modifiche, campo e
// spogliatoio, posti, promemoria e solleciti arrivano sempre.
const types = {
  keeper_draw: 'Sorteggio dei portieri',
  lineup_ready: 'Squadre pronte',
  result: 'Risultati',
}
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone
const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
let prompt
function banner(text, label, action) {
  const el = document.createElement('aside')
  el.className = 'banner row'
  el.innerHTML = `<span>${text}</span><button>${label}</button><button aria-label="Chiudi">${icon('x', 16)}</button>`
  el.querySelector('button').onclick = () => {
    task(action)
    el.remove()
  }
  el.lastChild.onclick = () => el.remove()
  document.body.append(el)
}
async function install() {
  if (prompt) {
    await prompt.prompt()
    prompt = null
  } else
    toast(
      ios
        ? 'In Safari usa Condividi → Aggiungi alla schermata Home'
        : 'Apri il menu del browser e scegli Installa app o Aggiungi alla schermata Home',
    )
}
function offer() {
  if (!installed && !localStorage.offered) {
    banner('Partita sul telefono', 'Installa l’app', install)
    localStorage.offered = '1'
  }
}
if (ios) offer()
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  prompt = e
  offer()
})
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker
  let updating = false
  sw.addEventListener('controllerchange', () => {
    if (updating) location.reload()
  })
  const started = Date.now()
  sw.register('./sw.js')
    .then((reg) => {
      s.registration = reg
      const apply = () => {
        updating = true
        reg.waiting?.postMessage('update')
      }
      s.applyUpdate = apply
      const check = () => {
        if (!reg.waiting || !sw.controller) return
        // Appena aperta l'app si aggiorna da sola; più tardi chiede, per non perdere ciò che si sta scrivendo.
        if (
          Date.now() - started < 6000 &&
          !document.activeElement?.matches('input, textarea, select')
        )
          return apply()
        banner('Nuova versione disponibile', 'Aggiorna', apply)
      }
      check()
      reg.addEventListener('updatefound', () =>
        reg.installing?.addEventListener('statechange', check),
      )
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) reg.update().catch(() => {})
      })
      reg.update().catch(() => {})
    })
    .catch(() => toast('Installazione non disponibile'))
}
async function current() {
  if (!('PushManager' in window && 'serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration()
  if (reg?.active) return reg.pushManager.getSubscription()
}
s.unsubscribe = async () => {
  const sub = await current()
  if (sub) {
    await result(db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint))
    await sub.unsubscribe()
  }
}
async function subscribe() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Consenti le notifiche nelle impostazioni del browser')
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg?.active) throw Error('Attendi l’installazione e riprova')
  const { publicKey } = await (await fetch(SUPABASE_URL + '/functions/v1/send-push?vapid')).json()
  const sub =
    (await current()) ||
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }))
  const { keys } = sub.toJSON()
  await rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: navigator.userAgent,
  })
}
export async function preferences() {
  const host = $('#preferences')
  const pref = await result(
    db.from('preferences').select('*').eq('user_id', s.user.id).maybeSingle(),
  )
  const sub = await current()
  const active =
    sub &&
    (await result(
      db.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint).maybeSingle(),
    ))
  const denied = window.Notification?.permission === 'denied'
  const supported = 'PushManager' in window && 'Notification' in window && (!ios || installed)
  if (!host || !host.isConnected) return
  $('#preferences').innerHTML = `<section class="card"><h2>App e notifiche</h2>
 ${installed ? '' : `<button id="install">Installa l’app</button>${ios ? '<p>In Safari tocca Condividi → Aggiungi alla schermata Home.</p>' : ''}`}
 <small>Su iPhone le push funzionano dalla Home con iOS 16.4 o successivo.</small>
 <button id="check-update">Cerca aggiornamenti</button>
 ${denied ? '<p>Permesso negato. Abilita le notifiche nelle impostazioni del sito o dell’app.</p>' : supported ? (active ? `<p class="positive">${'Notifiche attive su questo dispositivo'}</p>` : `<button class="primary" id="push">Attiva le notifiche su questo dispositivo</button>`) : '<p>Push non disponibili in questo browser.</p>'}
 ${Object.entries(types)
   .map(
     ([k, label]) =>
       `<label class="row"><input type="checkbox" value="${k}" ${pref?.muted.includes(k) ? '' : 'checked'}>${label}</label>`,
   )
   .join('')}
 <small>Convocazioni, modifiche, campo e spogliatoio, posti liberi, promemoria e solleciti arrivano sempre: sono quelli che servono per non perdersi la partita.</small></section>`
  on('#install', install)
  on('#check-update', async () => {
    const reg = s.registration || (await navigator.serviceWorker?.getRegistration())
    if (!reg) return toast('Aggiornamenti non disponibili in questo browser')
    await reg.update()
    if (reg.waiting) return (s.applyUpdate || (() => reg.waiting.postMessage('update')))()
    if (reg.installing) {
      toast('Scarico la nuova versione…')
      reg.installing.addEventListener('statechange', (e) => {
        if (e.target.state === 'installed') s.applyUpdate?.()
      })
      return
    }
    toast('Hai già l’ultima versione')
  })
  on('#push', async () => {
    await subscribe()
    await preferences()
  })
  on(
    '#preferences input',
    async () => {
      const muted = Array.from(
        document.querySelectorAll('#preferences input:not(:checked)'),
        (el) => el.value,
      )
      await result(db.from('preferences').upsert({ user_id: s.user.id, muted }))
      toast('Preferenze aggiornate')
    },
    'change',
  )
}
