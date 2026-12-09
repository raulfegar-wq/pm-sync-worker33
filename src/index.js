export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Sync-Key"
    };
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const u = new URL(request.url);
    if (u.pathname === "/sync") {
      if (!env.SYNC_KV) {
        return Response.json({ ok: false, error: "Falta vincular SYNC_KV en Bindings del Worker" }, { status: 501, headers: cors });
      }
      const secret = (request.headers.get("X-Sync-Key") || "").trim();
      if (secret.length < 4) {
        return Response.json({ ok: false, error: "Clave demasiado corta (mín. 4 caracteres)" }, { status: 401, headers: cors });
      }
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pm-sync:" + secret));
      const kvKey = "sync:" + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");

      if (request.method === "GET") {
        const raw = await env.SYNC_KV.get(kvKey);
        return new Response(raw || JSON.stringify({ empty: true }), {
          headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
        });
      }
      if (request.method === "POST" || request.method === "PUT") {
        const body = await request.text();
        if (body.length > 2 * 1024 * 1024) {
          return Response.json({ ok: false, error: "Datos demasiado grandes" }, { status: 413, headers: cors });
        }
        try { JSON.parse(body); } catch {
          return Response.json({ ok: false, error: "JSON inválido" }, { status: 400, headers: cors });
        }
        await env.SYNC_KV.put(kvKey, body);
        return Response.json({ ok: true }, { headers: { ...cors, "Cache-Control": "no-store" } });
      }
      return new Response("Method not allowed", { status: 405, headers: cors });
    }

    const target = u.searchParams.get("url");
    if (!target || !/^https:\/\/(query[12]\.finance\.yahoo\.com|api\.bybit\.com|www\.okx\.com|api\.bitget\.com|www\.deribit\.com|fapi\.binance\.com)\//.test(target)) {
      if (!target && (request.headers.get("Accept") || "").includes("text/html")) {
        const me = u.origin;
        const app = (env.APP_URL || "").trim();
        const link = app ? app + (app.includes("#") ? "&" : "#") + "cf=" + encodeURIComponent(btoa(JSON.stringify({ p: me }))) : "";
        const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
        const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Worker activo</title>
<body style="font-family:system-ui;background:#10131a;color:#d7dce5;max-width:560px;margin:12vh auto;padding:0 16px;line-height:1.5">
<h2>✓ Tu Worker está activo</h2>
<p>Esta es tu URL:</p>
<p><code style="background:#1a202b;padding:6px 8px;border-radius:6px;word-break:break-all">${esc(me)}</code></p>
${link
  ? `<p><a href="${esc(link)}" style="display:inline-block;background:#2fbf8f;color:#10131a;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">Conectar con la app</a></p>`
  : `<p>Pega esa URL en <b>Ajustes → Proxy</b> de la app.</p>`}
`;
        return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", ...cors } });
      }
      return new Response("Worker activo. Falta ?url=https://query1.finance.yahoo.com/...", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8", ...cors }
      });
    }

    const res = await fetch(target, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json"
      },
      cf: { cacheTtl: 8, cacheEverything: true }
    });

    return new Response(res.body, {
      status: res.status,
      headers: {
        ...cors,
        "Content-Type": res.headers.get("Content-Type") || "application/json",
        "Cache-Control": "public, max-age=8"
      }
    });
  }
};
