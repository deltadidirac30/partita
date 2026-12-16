import { teams, icon, cached } from '../core.js'
import { state as s, $, esc, field, options, submit, on, rpc, toast } from '../core.js'
export async function score({ m, manager, confirmed }) {
  const can =
    manager &&
    m.status !== 'cancelled' &&
    Date.now() >= Date.parse(m.starts_at) + m.duration_min * 60000
  const events = m.match_events
  const names = Object.fromEntries(
    confirmed
      .filter((p) => p.team)
      .map((p) => [p.id, teams[p.team] + ' · ' + (p.profiles?.nickname || 'Ex membro')]),
  )
  function goal(e = {}) {
    return `<fieldset class="card"><legend>Gol</legend>
 <label>Marcatore<select name="scorer_id">${options(names, e.scorer_id)}</select></label>
 <label>Tipo<select name="type">${options({ goal: 'Gol', own_goal: 'Autogol' }, e.type)}</select></label>
 <label>Assist<select name="assist_id">${options({ '': 'Nessuno', ...names }, e.assist_id)}</select></label>
 ${field('Minuto (facoltativo)', 'minute', 'number', e.minute ?? '', `min="1" max="${m.duration_min}" inputmode="numeric"`)}
 <button type="button" class="danger">Rimuovi gol</button></fieldset>`
  }
  const number = (t) =>
    field(
      teams[t],
      'score_' + t.toLowerCase(),
      'number',
      m['score_' + t.toLowerCase()] ?? 0,
      'required min="0" max="999"',
    )
  $('#panel').innerHTML =
    `<section class="card"><h2><span class="team"><i class="dot A"></i>Chiari · Scuri<i class="dot B"></i></span></h2>
 <strong class="big">${m.score_a ?? '–'} : ${m.score_b ?? '–'}</strong>
 ${events.map((e) => `<p>${e.minute ? e.minute + '′ · ' : ''}${esc(names[e.scorer_id])} ${e.type === 'own_goal' ? '(autogol)' : ''} ${e.assist_id ? ' · Assist ' + esc(names[e.assist_id]) : ''}</p>`).join('')}</section>
 ${
   can
     ? `<form id="score"><div class="row">${number('A')}${number('B')}</div>
 <div id="events" class="stack">${events.map(goal).join('')}</div>
 ${Object.keys(names).length ? `<button type="button" id="add">${icon('plus', 18)} Aggiungi gol</button>` : '<small>Per indicare i marcatori servono le squadre.</small>'}
 <button class="primary">Salva risultato</button></form>
 <a class="btn" href="#partita/${m.id}/squadre">Un giocatore ha cambiato squadra? Correggi</a>`
     : '<small>Gli organizzatori e gli admin possono inserire il risultato dopo la fine della partita.</small>'
 }`
  on('#add', () => $('#events').insertAdjacentHTML('beforeend', goal()))
  if (!can) return
  $('#events').onclick = (e) => e.target.closest('button')?.closest('fieldset').remove()
  submit('#score', async ({ score_a, score_b }) => {
    const rows = Array.from(document.querySelectorAll('fieldset'), (el) =>
      Object.fromEntries(
        Array.from(el.querySelectorAll('[name]'), (x) => [x.name, x.value || null]),
      ),
    )
    await rpc('record_result', {
      p_match: m.id,
      p_a: +score_a,
      p_b: +score_b,
      p_events: rows,
      p_version: m.result_version,
    })
    toast('Risultato salvato')
    await s.render()
  })
}
export async function statistics(season = null) {
  const owner = $('main')
  const group = s.group.id
  const data = await cached(
    'game:stats:' + group + ':' + season,
    () => rpc('statistics', { p_group: group, p_season: season }),
    15000,
  )
  if (owner !== $('main') || s.group?.id !== group || location.hash !== '#statistiche') return
  const people = data.players || []
  const seasons = {
    '': 'Tutte le stagioni',
    ...Object.fromEntries((data.seasons || []).map((y) => [y, `${y} / ${y + 1}`])),
  }
  $('main').innerHTML =
    `<h1>Statistiche</h1><label>Stagione<select id="season">${options(seasons, season ?? '')}</select></label>
 <div class="tabs"><button class="active" data-rank="goals">Gol</button><button data-rank="assists">Assist</button><button data-rank="wins">% Vittorie</button><button data-rank="km">Km corsi</button></div>
 <section id="ranking" class="stack"></section>
 <h2>Premi del gruppo</h2><div class="badges">${data.badges?.map((b) => `<article class="card"><small>${icon('trophy', 15)} ${esc(b.label)}</small><strong>${esc(b.nickname)}</strong><h2>${esc(b.value)}</h2></article>`).join('') || 'Ancora nessun premio.'}</div>
 <h2>Storico</h2><p>Serie migliori · Chiari ${data.streaks?.A || 0} · Scuri ${data.streaks?.B || 0}</p>
 ${data.history?.map((h) => `<a href="#partita/${h.id}/risultato" class="card fixture"><small>${new Date(h.date).toLocaleDateString('it-IT')}</small>${esc(h.name)}<b class="big">${h.a} – ${h.b}</b></a>`).join('') || '<p>Nessun risultato registrato.</p>'}`
  const dec = (n) =>
    Number(n).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 2 })
  const runners = people.filter((p) => Number(p.km) > 0).sort((a, b) => b.km - a.km)
  const total = runners.reduce((sum, p) => sum + Number(p.km), 0)
  function rank(key) {
    if (key === 'km' && !runners.length) {
      $('#ranking').innerHTML =
        '<p class="muted">Ancora nessuna corsa: ognuno la scrive nella scheda Corsa della partita.</p>'
      return
    }
    const sorted =
      key === 'goals'
        ? people
        : key === 'km'
          ? runners
          : (data[key] || []).map((id) => people.find((p) => p.user_id === id))
    $('#ranking').innerHTML =
      (key === 'wins'
        ? '<small>Minimo tre presenze</small>'
        : key === 'km'
          ? `<small>${dec(total)} km in tutto · contano solo le partite con la corsa inserita</small>`
          : '') + sections(sorted, key)
  }
  function sections(sorted, key) {
    const render = (list) =>
      list.length
        ? `<div class="card block">${list
            .map(
              (p, i) => `<details class="inset">
 <summary>${i + 1}. ${esc(p.nickname)} · ${key === 'wins' ? p.rate + '%' : key === 'km' ? `${dec(p.km)} km <span class="muted average">media ${dec(p.avg_km)}</span>` : p[key]}</summary>
 <p>${p.played} presenze · ${p.keeper} in porta</p>
 <p>${p.wins} vittorie · ${p.draws} pareggi · ${p.losses} sconfitte · ${p.rate ?? '–'}%</p>
 <p>${p.goals} gol · ${p.assists} assist · ${p.average} gol a partita</p>
 ${p.km != null ? `<p>${dec(p.km)} km corsi · media ${dec(p.avg_km)} km a partita</p>` : ''}</details>`,
            )
            .join('')}</div>`
        : '<p>Classifica ancora vuota.</p>'
    const members = sorted.filter((p) => !p.external)
    const guests = sorted.filter((p) => p.external)
    return render(members) + (guests.length ? '<h2>Esterni</h2>' + render(guests) : '')
  }
  rank('goals')
  on('[data-rank]', (el) => {
    $('.tabs .active').classList.remove('active')
    el.classList.add('active')
    rank(el.dataset.rank)
  })
  on('#season', (el) => statistics(+el.value || null), 'change')
}
