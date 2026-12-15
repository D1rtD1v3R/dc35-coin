// Cipher coin leaderboard Worker.
//
// GET  -> { solves: [{ handle, at }] }            public list, no key needed by the page
// POST -> body { handle, flag }                    checks the flag, records the solve
//
// Settings (Cloudflare dashboard > Worker > Settings > Variables and Secrets):
//   JSONBIN_BIN_ID   text     the id of the coin's own JSONBin bin
//   JSONBIN_KEY      secret   that JSONBin account's X-Master-Key
//   FLAG_SHA256      secret   SHA-256 of the flag, lower-case hex
//
// The flag and the JSONBin key never appear in the website or in this file.

const ALLOWED_ORIGIN = "https://d1rtd1v3r.github.io";
const HANDLE_RE = /^[A-Za-z0-9_.\-]{2,24}$/;
const MAX_SOLVES = 2000;
const MAX_BODY = 1024;

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json", "Cache-Control": "no-store" }, corsHeaders()),
  });
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Compare without stopping at the first difference.
function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function binUrl(env) {
  return "https://api.jsonbin.io/v3/b/" + env.JSONBIN_BIN_ID;
}

async function readSolves(env) {
  const res = await fetch(binUrl(env) + "/latest", {
    headers: { "X-Master-Key": env.JSONBIN_KEY, "X-Bin-Meta": "false" },
  });
  if (!res.ok) throw new Error("bin read failed: " + res.status);
  const record = await res.json();
  const list = Array.isArray(record.solves) ? record.solves : [];
  // Keep only well-formed rows; "init" is the placeholder row the bin is created with.
  return list.filter((s) => s && typeof s.handle === "string" && typeof s.at === "number" && HANDLE_RE.test(s.handle) && !s.init);
}

async function writeSolves(env, solves) {
  const res = await fetch(binUrl(env), {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Master-Key": env.JSONBIN_KEY },
    body: JSON.stringify({ solves: solves }),
  });
  if (!res.ok) throw new Error("bin write failed: " + res.status);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });

    if (!env.JSONBIN_BIN_ID || !env.JSONBIN_KEY || !env.FLAG_SHA256) {
      return json({ ok: false, error: "The leaderboard isn't set up yet." }, 503);
    }

    try {
      if (request.method === "GET") {
        const solves = await readSolves(env);
        solves.sort((a, b) => a.at - b.at);
        return json({ solves: solves });
      }

      if (request.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);

      // Browsers send Origin on cross-site POSTs; refuse any other site's page.
      const origin = request.headers.get("Origin");
      if (origin && origin !== ALLOWED_ORIGIN) return json({ ok: false, error: "Wrong origin." }, 403);

      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({ ok: false, error: "Request too large." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch (e) { return json({ ok: false, error: "Bad request." }, 400); }

      const handle = typeof body.handle === "string" ? body.handle.trim() : "";
      const flag = typeof body.flag === "string" ? body.flag.trim() : "";
      if (!HANDLE_RE.test(handle)) {
        return json({ ok: false, error: "That handle won't work. Use 2 to 24 letters, digits, dots, dashes or underscores." }, 400);
      }
      if (!flag || flag.length > 80) return json({ ok: false, error: "Enter the flag." }, 400);

      const given = await sha256Hex(flag);
      if (!sameString(given, String(env.FLAG_SHA256).trim().toLowerCase())) {
        return json({ ok: false, error: "That isn't the flag. Check it character by character." }, 403);
      }

      const solves = await readSolves(env);
      const lower = handle.toLowerCase();
      const existing = solves.findIndex((s) => s.handle.toLowerCase() === lower);
      solves.sort((a, b) => a.at - b.at);
      if (existing !== -1) {
        const rank = solves.findIndex((s) => s.handle.toLowerCase() === lower) + 1;
        return json({ ok: false, error: "That handle is already on the board at number " + rank + ". Pick another if that wasn't you." }, 409);
      }
      if (solves.length >= MAX_SOLVES) return json({ ok: false, error: "The leaderboard is full." }, 507);

      solves.push({ handle: handle, at: Date.now() });
      await writeSolves(env, solves);
      return json({ ok: true, rank: solves.length });
    } catch (err) {
      return json({ ok: false, error: "The leaderboard had a problem. Try again in a minute." }, 502);
    }
  },
};
