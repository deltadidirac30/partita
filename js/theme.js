// Tema scelto nel profilo (chiaro o scuro), applicato prima del primo disegno.
// Senza scelta segue il telefono.
;(function () {
  try {
    var t = localStorage.getItem('theme')
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
  } catch (e) {}
})()
