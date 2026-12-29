'use strict';
/* prima di disegnare: altrimenti chi usa lo scuro vede un lampo chiaro a ogni apertura */
try { document.documentElement.dataset.theme = localStorage.getItem('synk.theme') || 'chiaro'; } catch { /* memoria del browser spenta: resta il chiaro */ }
