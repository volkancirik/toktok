// The theme of this browser, set before the page draws, so that it does not change color after a moment. The Me page saves the choice.
try { const t = localStorage.getItem('toktok-theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* no storage: follow the system */ }
