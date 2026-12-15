// Shared settings for the coin site.
// After you deploy the Worker (see README.md), paste its address here.
var WORKER_URL = "https://dc35-coin-leaderboard.flecks55-triumph.workers.dev/";

function workerReady() {
  return WORKER_URL.indexOf("REPLACE-ME") === -1;
}

// Show a message in a .note box. kind is "ok", "bad" or "" for neutral.
function showNote(el, text, kind) {
  el.textContent = text;
  el.className = "note" + (kind ? " " + kind : "");
  el.hidden = false;
}
