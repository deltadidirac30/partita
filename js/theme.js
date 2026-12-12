// Stile e tema scelti nel profilo, applicati prima del primo disegno.
// Tabellone è sempre chiaro, Riflettori sempre scuro; Classico segue la scelta
// (chiaro, scuro o quello del telefono).
;(function () {
  try {
    var root = document.documentElement
    var style = localStorage.getItem('style')
    var theme = localStorage.getItem('theme')
    if (style === 'tabellone' || style === 'riflettori') root.dataset.style = style
    if (style === 'tabellone') theme = 'light'
    if (style === 'riflettori') theme = 'dark'
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme
  } catch (e) {}
})()
