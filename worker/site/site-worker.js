// Serves the TapeOut NFT marketplace static files and the on-site OKX buy API on the same origin.
import buy from "../okx-buy-worker.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return buy.fetch(request);
    return env.ASSETS.fetch(request);
  },
};
