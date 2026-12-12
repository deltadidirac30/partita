import { offline, forget } from './offline.js'
import { statistics } from './views/score.js'
import { alerts, watch } from './views/alerts.js'
import { home, editor, detail } from './views/matches.js'
import {
  db,
  cached,
  invalidate,
  state as s,
  $,
  options,
  brand,
  icon,
  result,
  rpc,
  on,
  task,
  toast,
  applyLook,
} from './core.js'
import { login, profile, groups, playerSheet } from './views/account.js'
const params = new URLSearchParams(location.search)
if (params.get('invito')) {
  localStorage.invite = params.get('invito')
  history.replaceState(null, '', location.pathname + location.hash)
}
const views = {
  statistiche: () => statistics(),
  modifica: editor,
  avvisi: alerts,
  partite: home,
  nuova: editor,
  partita: detail,
  profilo: profile,
  gruppo: groups,
  prossima: nextMatch,
  giocatore: playerSheet,
}
// Scorciatoia della barra in basso: apre la partita più vicina del gruppo.
async function nextMatch() {
  const [m] = await result(
    db
      .from('matches')
      .select('id')
      .eq('group_id', s.group.id)
      .eq('status', 'scheduled')
      .gt('starts_at', new Date(Date.now() - 3 * 3600000).toISOString())
      .order('starts_at')
      .limit(1),
  )
  s.nextId = m?.id
  location.replace('#' + (m ? 'partita/' + m.id : 'partite'))
  if (!m) toast('Nessuna partita in programma: creane una')
}
async function render() {
  s.cleanup?.()
  s.cleanup = null
  const [route, id, section] = location.hash.slice(1).split('/')
  if (!s.user || !navigator.onLine || route !== 'partita' || id !== s.following) s.unwatch?.()
  if (!s.user) {
    forget()
    watch()
  }
  if (!navigator.onLine) return offline()
  if (!s.user) return login()
  if (params.has('reset')) return login('reset')
  if (localStorage.invite) {
    await task(async () => {
      localStorage.active = await rpc('join_group', { p_code: localStorage.invite })
    })
    delete localStorage.invite
  }
  const user = s.user.id
  const [list, p] = await cached('account', () =>
    Promise.all([
      result(db.from('groups').select('*').order('name')),
      result(db.from('profiles').select('*').eq('id', s.user.id).single()),
    ]),
  )
  if (s.user?.id !== user || queued) return
  s.profile = p
  // Lo stile segue l'account: se su questo telefono è diverso, si allinea.
  if ((p.app_style || 'classico') !== (localStorage.style || 'classico')) applyLook(p.app_style)
  s.group = list.find((g) => g.id === localStorage.active) || list[0]
  s.members = s.group
    ? await cached('members:' + s.group.id, () =>
        result(
          db
            .from('group_members')
            .select('*,profiles(*)')
            .eq('group_id', s.group.id)
            .order('joined_at'),
        ),
      )
    : []
  if (s.user?.id !== user || queued) return
  s.admin = s.members.some((m) => m.user_id === s.user.id && m.role === 'admin')
  if (!s.group || !list.some((g) => g.id === localStorage.active)) forget()
  if (s.group) localStorage.active = s.group.id
  const page =
    !s.group && route !== 'profilo' ? 'gruppo' : Object.hasOwn(views, route) ? route : 'partite'
  const fresh = !$('#app > nav')
  if (fresh) {
    $('#app').innerHTML =
      `<header>${brand}<a class="btn" aria-label="Notifiche" href="#avvisi">${icon('bell')}<span id="count"></span></a></header>
 <div class="selector"></div><main></main><nav><div class="nav">${[
   'Partite',
   'Gruppo',
   'Prossima',
   'Statistiche',
   'Profilo',
 ]
   .map((label) => {
     const key = label.toLowerCase()
     return key === 'prossima'
       ? `<a href="#prossima" class="next-match"><span>${icon('football', 24)}</span>${label}</a>`
       : `<a href="#${key}">${icon(key)}${label}</a>`
   })
   .join('')}</div></nav>`
    task(watch)
  }
  const active =
    page === 'partita' && id && id === s.nextId
      ? 'prossima'
      : ['modifica', 'partita', 'nuova'].includes(page)
        ? 'partite'
        : page === 'giocatore'
          ? 'gruppo'
          : page
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + active) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  await views[page](id, section)
  if (queued) return
  $('main').classList.toggle('match', page === 'partita')
  const selector = $('.selector')
  selector.hidden = !(s.group && ['gruppo', 'partite', 'statistiche'].includes(page))
  if (!selector.hidden) {
    selector.innerHTML = `<select aria-label="Gruppo attivo">${options(Object.fromEntries(list.map((g) => [g.id, g.name])), s.group.id)}</select>`
    on(
      '.selector select',
      (el) => {
        localStorage.active = el.value
        forget()
        invalidate()
        return s.render()
      },
      'change',
    )
  }
}
// Serializza le transizioni. Gli eventi Realtime ravvicinati condividono un aggiornamento.
let running = false,
  queued = false
s.render = async () => {
  if (running) {
    queued = true
    return
  }
  running = true
  try {
    do {
      queued = false
      await task(async () => {
        try {
          await render()
        } catch (error) {
          invalidate()
          s.unwatch?.()
          if (!navigator.onLine || /failed to fetch|load failed|networkerror/i.test(error.message))
            return offline()
          $('main').innerHTML =
            '<h1>Vista non disponibile</h1><a href="#partite">Torna alle partite</a><button id="retry">Riprova</button>'
          on('#retry', s.render)
          throw error
        }
      })
    } while (queued)
  } finally {
    running = false
  }
}
window.addEventListener('online', () => {
  invalidate()
  if ($('#retry')) s.render()
})
window.addEventListener('hashchange', () => {
  scrollTo(0, 0)
  if (location.hash === '#gruppo') invalidate('members:')
  s.render()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !s.user || !navigator.onLine) return
  invalidate()
  task(watch)
  if (
    /^#partita\/[^/]+(?:\/(riepilogo|iscritti))?$/.test(location.hash) ||
    ['#partite', '#gruppo', ''].includes(location.hash)
  )
    s.render()
})
db.auth.onAuthStateChange((event, session) => {
  if (
    event === 'INITIAL_SESSION' ||
    s.user?.id !== session?.user.id ||
    event === 'PASSWORD_RECOVERY'
  ) {
    invalidate()
    s.unwatch?.()
    if (s.user?.id && s.user.id !== session?.user.id) {
      forget()
      document.querySelectorAll('dialog').forEach((el) => el.close())
      $('#app').innerHTML = '<main>Caricamento…</main>'
    }
    s.user = session?.user
    setTimeout(s.render, 0)
  }
})
