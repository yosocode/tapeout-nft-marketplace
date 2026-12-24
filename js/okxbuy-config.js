// Address of the OKX buy backend (Cloudflare Worker). Leave empty to keep "Buy on OKX" links that open OKX.
// The site checks the backend before it changes any Buy button; if the backend is missing or down, the buttons stay "Buy on OKX".
// On darkhouse.online the backend is served on the same origin under /api.
window.OKX_BUY_API = /(^|\.)darkhouse\.online$/.test(location.hostname) ? location.origin : "https://darkhouse.online";
