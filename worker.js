const RETENTION_MS = 45 * 24 * 60 * 60 * 1000;

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function pruneRooms(roomsObj, quotaBytes) {
  const cutoff = Date.now() - RETENTION_MS;
  const out = {};
  for (const [gid, r] of Object.entries(roomsObj || {})) {
    if (!r || !Array.isArray(r.msgs)) continue;
    const msgs = r.msgs.filter(m => !m || !m.ts || Number(m.ts) >= cutoff || m.sys);
    out[gid] = { ...r, msgs };
  }
  let used = new TextEncoder().encode(JSON.stringify(out)).length;
  while (used > quotaBytes) {
    let oldestRoom = null, oldestIdx = -1, oldestTs = Infinity;
    for (const r of Object.values(out)) {
      for (let i = 0; i < r.msgs.length; i++) {
        const m = r.msgs[i];
        if (!m || m.sys) continue;
        const ts = Number(m.ts || 0);
        if (ts < oldestTs) { oldestTs = ts; oldestRoom = r; oldestIdx = i; }
      }
    }
    if (!oldestRoom || oldestIdx < 0) break;
    oldestRoom.msgs.splice(oldestIdx, 1);
    used = new TextEncoder().encode(JSON.stringify(out)).length;
  }
  return { rooms: out, usedBytes: used };
}

export default {
  async fetch(request, env) {
    try {
      if (request.method === "OPTIONS") return jsonResp({ ok: true });
      if (request.method === "GET") {
          return jsonResp({
            ok: true,
            service: "whatstrix-biz-d1",
            dbBound: !!env.DB,
            hint: "Send POST JSON with an action (ping, super_login, super_list_clients, super_upsert_client, super_toggle_client, client_login, client_verify, sync_chat, logout)"
          });
        }
        if (request.method !== "POST") return jsonResp({ ok: false, message: "POST required" }, 405);

      const body = await request.json().catch(() => ({}));
      const action = body.action || "";

      if (action === "ping") return jsonResp({ ok: true, service: "whatstrix-biz-d1" });

      if (action === "super_login") {
        if (!env.SUPER_ADMIN_SECRET || body.secret !== env.SUPER_ADMIN_SECRET) {
          return jsonResp({ ok: false, message: "Invalid Super Admin secret" }, 401);
        }
        const token = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO sessions (token, role, subject_id, expires_at) VALUES (?, 'super', 'superadmin', ?)")
          .bind(token, Date.now() + 86400000).run();
        return jsonResp({ ok: true, auth_token: token });
      }

      if (action === "super_list_clients") {
        const sess = await env.DB.prepare("SELECT * FROM sessions WHERE token = ? AND role = 'super' AND expires_at > ?")
          .bind(body.auth_token || "", Date.now()).first();
        if (!sess) return jsonResp({ ok: false, message: "Unauthorized" }, 401);
        const rows = await env.DB.prepare("SELECT client_id, username, company_name, plan_notes, quota_bytes, status, created_at FROM clients ORDER BY created_at DESC").all();
        return jsonResp({ ok: true, clients: rows.results || [] });
      }

      if (action === "super_upsert_client") {
        const sess = await env.DB.prepare("SELECT * FROM sessions WHERE token = ? AND role = 'super' AND expires_at > ?")
          .bind(body.auth_token || "", Date.now()).first();
        if (!sess) return jsonResp({ ok: false, message: "Unauthorized" }, 401);
        const username = String(body.username || "").trim().toLowerCase();
        if (!username) return jsonResp({ ok: false, message: "Username required" }, 400);
        const quotaBytes = Math.max(262144, Number(body.quota_bytes || 5242880));
        const existing = await env.DB.prepare("SELECT * FROM clients WHERE username = ?").bind(username).first();
        const pwHash = body.password ? await sha256Hex(body.password) : (existing ? existing.password_hash : await sha256Hex("changeme123"));
        const clientId = existing ? existing.client_id : ("cli_" + crypto.randomUUID().slice(0, 8));
        await env.DB.prepare(`
          INSERT INTO clients (client_id, username, password_hash, company_name, plan_notes, quota_bytes, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
          ON CONFLICT(username) DO UPDATE SET
            password_hash = excluded.password_hash,
            company_name = excluded.company_name,
            plan_notes = excluded.plan_notes,
            quota_bytes = excluded.quota_bytes
        `).bind(clientId, username, pwHash, String(body.company_name || username), String(body.plan_notes || "Standard"), quotaBytes, Date.now()).run();
        return jsonResp({ ok: true, message: "Client saved", client_id: clientId });
      }

      if (action === "super_toggle_client") {
        const sess = await env.DB.prepare("SELECT * FROM sessions WHERE token = ? AND role = 'super' AND expires_at > ?")
          .bind(body.auth_token || "", Date.now()).first();
        if (!sess) return jsonResp({ ok: false, message: "Unauthorized" }, 401);
        const status = body.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
        await env.DB.prepare("UPDATE clients SET status = ? WHERE client_id = ?").bind(status, body.client_id || "").run();
        return jsonResp({ ok: true, status });
      }

      if (action === "client_login") {
        const username = String(body.username || "").trim().toLowerCase();
        const pwHash = await sha256Hex(String(body.password || ""));
        const client = await env.DB.prepare("SELECT * FROM clients WHERE username = ? AND password_hash = ?")
          .bind(username, pwHash).first();
        if (!client) return jsonResp({ ok: false, message: "Invalid credentials" }, 401);
        if (client.status !== "ACTIVE") return jsonResp({ ok: false, message: "Account suspended" }, 403);
        const token = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO sessions (token, role, subject_id, expires_at) VALUES (?, 'client', ?, ?)")
          .bind(token, client.client_id, Date.now() + 604800000).run();
        return jsonResp({
          ok: true,
          auth_token: token,
          client: {
            client_id: client.client_id,
            username: client.username,
            company_name: client.company_name,
            quota_bytes: client.quota_bytes
          }
        });
      }

      if (action === "client_verify") {
        const sess = await env.DB.prepare("SELECT * FROM sessions WHERE token = ? AND role = 'client' AND expires_at > ?")
          .bind(body.auth_token || "", Date.now()).first();
        if (!sess) return jsonResp({ ok: false, message: "Session expired" }, 401);
        const client = await env.DB.prepare("SELECT client_id, username, company_name, quota_bytes, status FROM clients WHERE client_id = ?").bind(sess.subject_id).first();
        if (!client || client.status !== "ACTIVE") return jsonResp({ ok: false, message: "Account inactive" }, 403);
        return jsonResp({ ok: true, client });
      }

      if (action === "logout") {
        if (body.auth_token) {
          await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(body.auth_token).run();
        }
        return jsonResp({ ok: true });
      }

      if (action === "sync_chat") {
        const sess = await env.DB.prepare("SELECT * FROM sessions WHERE token = ? AND role = 'client' AND expires_at > ?")
          .bind(body.auth_token || "", Date.now()).first();
        if (!sess) return jsonResp({ ok: false, message: "Session expired" }, 401);
        const client = await env.DB.prepare("SELECT * FROM clients WHERE client_id = ?").bind(sess.subject_id).first();
        const quotaBytes = Number((client && client.quota_bytes) || 5242880);
        const { rooms, usedBytes } = pruneRooms(body.rooms || {}, quotaBytes);
        await env.DB.prepare(`
          INSERT INTO chat_sync (client_id, rooms_json, used_bytes, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(client_id) DO UPDATE SET
            rooms_json = excluded.rooms_json,
            used_bytes = excluded.used_bytes,
            updated_at = excluded.updated_at
        `).bind(sess.subject_id, JSON.stringify(rooms), usedBytes, Date.now()).run();
        return jsonResp({ ok: true, used_bytes: usedBytes, quota_bytes: quotaBytes, server_rooms: rooms });
      }

      return jsonResp({ ok: false, message: "Unknown action" }, 400);
    } catch (err) {
      return jsonResp({ ok: false, message: err && err.message ? err.message : "Worker error" }, 500);
    }
  }
};
