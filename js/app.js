import { offline, forget } from './offline.js'
import { statistics } from './views/score.js'
import { alerts, watch } from './views/alerts.js'
import { home, editor, detail } from './views/matches.js'
import { db, state as s, $, options, brand, icon, result, rpc, on, task } from './core.js'
import { login, profile, groups } from './views/account.js'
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
}
async function render() {
  s.cleanup?.()
  s.cleanup = null
  const [route, id, section] = location.hash.slice(1).split('/')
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
  const [list, p] = await Promise.all([
    result(db.from('groups').select('*').order('name')),
    result(db.from('profiles').select('*').eq('id', s.user.id).single()),
  ])
  s.profile = p
  s.group = list.find((g) => g.id === localStorage.active) || list[0]
  s.members = s.group
    ? await result(
        db.from('group_members').select('*,profiles(*)').eq('group_id', s.group.id).order('joined_at'),
      )
    : []
  s.admin = s.members.some((m) => m.user_id === s.user.id && m.role === 'admin')
  if (!s.group || !list.some((g) => g.id === localStorage.active)) forget()
  if (s.group) localStorage.active = s.group.id
  const page =
    !s.group && route !== 'profilo' ? 'gruppo' : Object.hasOwn(views, route) ? route : 'partite'
  $('#app').innerHTML =
    `<header>${brand}<a class="btn" aria-label="Notifiche" href="#avvisi">${icon('bell')}<span id="count"></span></a></header>
 <main></main><nav><div class="nav">${['Partite', 'Gruppo', 'Statistiche', 'Profilo']
   .map((label) => {
     const key = label.toLowerCase()
     return `<a href="#${key}" ${key === page || (key === 'partite' && ['modifica', 'partita', 'nuova'].includes(page)) ? 'aria-current="page"' : ''}>${icon(key)}${label}</a>`
   })
   .join('')}</div></nav>`
  if (s.group && ['gruppo', 'partite', 'statistiche'].includes(page)) {
    $('main').insertAdjacentHTML(
      'beforebegin',
      `<div class="selector"><select aria-label="Gruppo attivo">${options(Object.fromEntries(list.map((g) => [g.id, g.name])), s.group.id)}</select></div>`,
    )
    on(
      '.selector select',
      (el) => {
        localStorage.active = el.value
        return s.render()
      },
      'change',
    )
  }
  $('main').className = ''
  task(watch)
  await views[page](id, section)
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
  if ($('#retry')) s.render()
})
window.addEventListener('hashchange', () => {
  scrollTo(0, 0)
  s.render()
})
db.auth.onAuthStateChange((event, session) => {
  if (event === 'INITIAL_SESSION' || s.user?.id !== session?.user.id || event === 'PASSWORD_RECOVERY') {
    s.user = session?.user
    setTimeout(s.render, 0)
  }
})
