(() => {
  "use strict";
  const API_URL_KEY = "wt_cf_api_url";
  const CLIENT_TOKEN_KEY = "wt_cf_client_token";
  const CLIENT_META_KEY = "wt_cf_client_meta";
  const SUPER_TOKEN_KEY = "wt_cf_super_token";

  function getApiUrl() {
    const saved = (localStorage.getItem(API_URL_KEY) || "").trim();
    if (saved) return saved;
    if (window.WT_CONFIG && window.WT_CONFIG.CF_API_URL) return String(window.WT_CONFIG.CF_API_URL).trim();
    if (typeof location !== "undefined" && location.hostname.endsWith(".workers.dev")) {
      return location.origin + "/api";
    }
    return "/api";
  }

  function setApiUrl(u) {
    const clean = String(u || "").trim().replace(/\/+$/, "");
    if (!clean) localStorage.removeItem(API_URL_KEY);
    else localStorage.setItem(API_URL_KEY, clean.endsWith("/api") ? clean : clean + "/api");
  }

  async function apiCall(action, payload = {}, tokenKey = CLIENT_TOKEN_KEY) {
    const url = getApiUrl();
    const token = sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey) || "";
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, action, auth_token: token })
      });
    } catch (e) {
      throw new Error("Cannot reach Cloudflare Worker API (" + url + "). Set your Worker URL below.");
    }
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (_) {
      throw new Error("Non-JSON response from " + url + ". Check your Worker URL.");
    }
    if (!res.ok || data.ok === false || data.status === "error") {
      throw new Error(data.message || data.error || "Request failed.");
    }
    return data;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function injectStyles() {
    if (document.getElementById("wt-auth-css")) return;
    const st = document.createElement("style");
    st.id = "wt-auth-css";
    st.textContent = `
      .wt-gate{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.92);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}
      .wt-card{background:#162033;color:#f8fafc;border:1px solid #334155;border-radius:16px;width:min(440px,100%);padding:24px;box-shadow:0 24px 60px rgba(0,0,0,.45);font-family:system-ui,-apple-system,sans-serif}
      .wt-card.wide{width:min(960px,100%)}
      .wt-card h2{margin:0 0 4px;font-size:1.3rem;text-align:center;color:#f8fafc}
      .wt-sub{margin:0 0 16px;text-align:center;font-size:.76rem;color:#94a3b8;font-weight:700;letter-spacing:.04em}
      .wt-in{width:100%;padding:10px 12px;border:1px solid #475569;border-radius:10px;font-size:.94rem;margin-bottom:10px;background:#0f172a;color:#f8fafc}
      .wt-in:focus{outline:2px solid #2563eb;border-color:#2563eb}
      .wt-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      .wt-btn{padding:10px 14px;border-radius:10px;border:1px solid #475569;background:#1e293b;color:#f8fafc;font-weight:600;cursor:pointer;font-size:.88rem;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
      .wt-btn.primary{background:#2563eb;border-color:#3b82f6;color:#fff}
      .wt-btn.orange{background:#ea580c;border-color:#f97316;color:#fff}
      .wt-btn.danger{background:#b91c1c;border-color:#ef4444;color:#fff}
      .wt-btn.sm{padding:6px 10px;font-size:.78rem;border-radius:8px}
      .wt-err{color:#fca5a5;font-size:.83rem;min-height:1.2em;margin-top:8px;text-align:center}
      .wt-ok{color:#93c5fd;font-size:.83rem;margin-top:6px;text-align:center}
      .wt-bar{position:fixed;bottom:10px;right:12px;z-index:9000;background:#162033;color:#f8fafc;border:1px solid #334155;padding:6px 12px;border-radius:999px;font-size:.76rem;display:flex;align-items:center;gap:8px;box-shadow:0 8px 20px rgba(0,0,0,.35)}
      .wt-bar button{background:#2563eb;border:0;color:#fff;border-radius:999px;padding:3px 9px;cursor:pointer;font-size:.74rem;font-weight:700}
      .wt-tbl{width:100%;border-collapse:collapse;font-size:.86rem;margin-top:12px}
      .wt-tbl th,.wt-tbl td{padding:8px 10px;border-bottom:1px solid #334155;text-align:left}
      .wt-tbl th{background:#0f172a;color:#cbd5e1;font-weight:700}
      .wt-badge{padding:2px 8px;border-radius:999px;font-size:.72rem;font-weight:700}
      .wt-badge.on{background:rgba(37,99,235,.22);color:#93c5fd;border:1px solid #3b82f6}
      .wt-badge.off{background:rgba(234,88,12,.2);color:#fdba74;border:1px solid #ea580c}
      details.wt-cfg{margin-top:14px;border-top:1px solid #334155;padding-top:10px;font-size:.8rem;color:#94a3b8}
      details.wt-cfg summary{cursor:pointer;font-weight:600}
    `;
    document.head.appendChild(st);
  }

  function workerConfigHtml() {
    return `
      <details class="wt-cfg">
        <summary>Cloudflare Worker API Endpoint</summary>
        <div style="margin-top:8px">
          <input id="wtWorkerUrl" class="wt-in" placeholder="https://whatstrix.<subdomain>.workers.dev/api" value="${esc(getApiUrl())}">
          <div class="wt-row">
            <button type="button" id="wtSaveUrl" class="wt-btn sm">Save URL</button>
            <button type="button" id="wtPingUrl" class="wt-btn sm">Test Connection</button>
          </div>
        </div>
      </details>
    `;
  }

  function bindWorkerConfig(container, statusEl) {
    const saveBtn = container.querySelector("#wtSaveUrl");
    const pingBtn = container.querySelector("#wtPingUrl");
    const urlIn = container.querySelector("#wtWorkerUrl");
    if (saveBtn && urlIn) {
      saveBtn.onclick = () => {
        setApiUrl(urlIn.value);
        if (statusEl) { statusEl.className = "wt-ok"; statusEl.textContent = "Saved Worker URL: " + getApiUrl(); }
      };
    }
    if (pingBtn && urlIn) {
      pingBtn.onclick = async () => {
        setApiUrl(urlIn.value);
        try {
          const r = await apiCall("ping");
          if (statusEl) { statusEl.className = "wt-ok"; statusEl.textContent = "Connected: " + (r.service || "OK"); }
        } catch (e) {
          if (statusEl) { statusEl.className = "wt-err"; statusEl.textContent = e.message; }
        }
      };
    }
  }

  function showClientGate(errMsg = "") {
    injectStyles();
    let gate = document.getElementById("wtClientGate");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "wtClientGate";
      gate.className = "wt-gate";
      document.body.appendChild(gate);
    }
    let savedUser = "";
    try { savedUser = JSON.parse(localStorage.getItem(CLIENT_META_KEY) || "{}").username || ""; } catch (_) {}

    gate.innerHTML = `
      <div class="wt-card">
        <img src="icon-192.png" alt="WhatsTrix" style="width:60px;height:60px;border-radius:14px;display:block;margin:0 auto 10px" onerror="this.style.display='none'">
        <h2>WhatsTrix Client Sign-In</h2>
        <p class="wt-sub">SHIVTRIX ENTERPRISES · CLOUDFLARE D1 AUTH</p>
        <input id="wtUser" class="wt-in" placeholder="Client Username (e.g. client01)" autocomplete="username" value="${esc(savedUser)}">
        <input id="wtPass" class="wt-in" type="password" placeholder="Password" autocomplete="current-password">
        <div class="wt-row">
          <button type="button" id="wtLoginBtn" class="wt-btn primary" style="flex:1">Sign In</button>
          <a href="./superadmin.html" class="wt-btn">Super Admin</a>
        </div>
        <div id="wtStatus" class="wt-err">${esc(errMsg)}</div>
        ${workerConfigHtml()}
      </div>
    `;

    const uIn = gate.querySelector("#wtUser");
    const pIn = gate.querySelector("#wtPass");
    const statusEl = gate.querySelector("#wtStatus");
    bindWorkerConfig(gate, statusEl);

    const doLogin = async () => {
      statusEl.className = "wt-err";
      statusEl.textContent = "Signing in...";
      try {
        const r = await apiCall("client_login", { username: uIn.value.trim(), password: pIn.value }, CLIENT_TOKEN_KEY);
        sessionStorage.setItem(CLIENT_TOKEN_KEY, r.auth_token);
        localStorage.setItem(CLIENT_TOKEN_KEY, r.auth_token);
        localStorage.setItem(CLIENT_META_KEY, JSON.stringify(r.client));
        if (window.WT_BIZ) {
          window.WT_BIZ.client = r.client;
          if (r.client && r.client.quota_bytes) window.WT_BIZ.quotaBytes = Number(r.client.quota_bytes);
          window.WT_BIZ.triggerSync && window.WT_BIZ.triggerSync();
        }
        gate.remove();
        mountSessionBar(r.client);
      } catch (e) {
        statusEl.textContent = e.message;
      }
    };

    gate.querySelector("#wtLoginBtn").onclick = doLogin;
    pIn.addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
  }

  function mountSessionBar(client) {
    injectStyles();
    let bar = document.getElementById("wtSessionBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "wtSessionBar";
      bar.className = "wt-bar";
      document.body.appendChild(bar);
    }
    bar.innerHTML = `
      <span>${esc(client.company_name || client.username)} (<b>${esc(client.username)}</b>)</span>
      <button type="button" id="wtSignOutBtn">Sign out</button>
    `;
    bar.querySelector("#wtSignOutBtn").onclick = async () => {
      try { await apiCall("logout", {}, CLIENT_TOKEN_KEY); } catch (_) {}
      sessionStorage.removeItem(CLIENT_TOKEN_KEY);
      localStorage.removeItem(CLIENT_TOKEN_KEY);
      bar.remove();
      showClientGate();
    };
  }

  async function initClientPage() {
    const token = sessionStorage.getItem(CLIENT_TOKEN_KEY) || localStorage.getItem(CLIENT_TOKEN_KEY) || "";
    if (!token) {
      showClientGate();
      return;
    }
    try {
      const r = await apiCall("client_verify", {}, CLIENT_TOKEN_KEY);
      localStorage.setItem(CLIENT_META_KEY, JSON.stringify(r.client));
      if (window.WT_BIZ) {
        window.WT_BIZ.client = r.client;
        if (r.client && r.client.quota_bytes) window.WT_BIZ.quotaBytes = Number(r.client.quota_bytes);
        window.WT_BIZ.triggerSync && window.WT_BIZ.triggerSync();
      }
      mountSessionBar(r.client);
    } catch (e) {
      sessionStorage.removeItem(CLIENT_TOKEN_KEY);
      localStorage.removeItem(CLIENT_TOKEN_KEY);
      showClientGate(e.message);
    }
  }

  function showSuperLogin(root, errMsg = "") {
    root.innerHTML = `
      <div class="wt-gate" style="position:static;min-height:100vh;background:#0f172a">
        <div class="wt-card">
          <img src="icon-192.png" alt="WhatsTrix" style="width:60px;height:60px;border-radius:14px;display:block;margin:0 auto 10px" onerror="this.style.display='none'">
          <h2>Super Admin</h2>
          <p class="wt-sub">WHATSTRIX BUSINESS · CLOUDFLARE D1 CONSOLE</p>
          <input id="saSecret" class="wt-in" type="password" placeholder="Super Admin Secret Key" autocomplete="off">
          <div class="wt-row">
            <button type="button" id="saLoginBtn" class="wt-btn primary" style="flex:1">Sign In</button>
            <a href="./index.html" class="wt-btn">Client App</a>
          </div>
          <div id="saStatus" class="wt-err">${esc(errMsg)}</div>
          ${workerConfigHtml()}
        </div>
      </div>
    `;
    const statusEl = root.querySelector("#saStatus");
    bindWorkerConfig(root, statusEl);
    const sIn = root.querySelector("#saSecret");
    const go = async () => {
      statusEl.className = "wt-err";
      statusEl.textContent = "Authenticating...";
      try {
        const r = await apiCall("super_login", { secret: sIn.value.trim() }, SUPER_TOKEN_KEY);
        sessionStorage.setItem(SUPER_TOKEN_KEY, r.auth_token);
        renderSuperDashboard(root);
      } catch (e) {
        statusEl.textContent = e.message;
      }
    };
    root.querySelector("#saLoginBtn").onclick = go;
    sIn.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  }

  async function renderSuperDashboard(root) {
    root.innerHTML = `
      <div style="min-height:100vh;background:#0f172a;padding:20px;font-family:system-ui,-apple-system,sans-serif;color:#f8fafc">
        <div class="wt-card wide" style="margin:0 auto">
          <div class="wt-row" style="justify-content:space-between;margin-bottom:14px">
            <div>
              <h2 style="text-align:left;margin:0">WhatsTrix Client Accounts &amp; D1 Quotas</h2>
              <div style="font-size:.8rem;color:#94a3b8">Super Admin · Provision Client Logins &amp; Storage Limits (45-Day Retention Auto-Prune)</div>
            </div>
            <div class="wt-row">
              <a href="./index.html" class="wt-btn sm">Open App</a>
              <button type="button" id="saOut" class="wt-btn sm danger">Sign out</button>
            </div>
          </div>

          <div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:14px;margin-bottom:14px">
            <div style="font-weight:700;margin-bottom:8px;color:#60a5fa">Create or Update Client Account</div>
            <div class="wt-row">
              <input id="cUser" class="wt-in" style="flex:1 1 150px;margin:0" placeholder="Username (e.g. client01)">
              <input id="cPass" class="wt-in" style="flex:1 1 150px;margin:0" type="password" placeholder="Password (6+ chars)">
              <input id="cComp" class="wt-in" style="flex:1 1 180px;margin:0" placeholder="Client / Business Name">
              <input id="cQuotaMb" class="wt-in" style="flex:1 1 110px;margin:0" type="number" min="1" max="500" value="5" placeholder="Quota MB">
              <input id="cNote" class="wt-in" style="flex:1 1 130px;margin:0" placeholder="Plan / Notes" value="Standard">
              <button type="button" id="cSave" class="wt-btn orange">Save Client</button>
            </div>
            <div id="saMsg" class="wt-ok" style="text-align:left"></div>
          </div>

          <div id="saList">Loading clients from Cloudflare D1...</div>
        </div>
      </div>
    `;

    root.querySelector("#saOut").onclick = () => {
      sessionStorage.removeItem(SUPER_TOKEN_KEY);
      showSuperLogin(root);
    };

    const msgEl = root.querySelector("#saMsg");
    const listEl = root.querySelector("#saList");

    async function loadList() {
      try {
        const r = await apiCall("super_list_clients", {}, SUPER_TOKEN_KEY);
        const clients = r.clients || [];
        if (!clients.length) {
          listEl.innerHTML = `<p style="color:#94a3b8;text-align:center;padding:20px">No client accounts yet. Create <b>client01</b> above.</p>`;
          return;
        }
        listEl.innerHTML = `
          <table class="wt-tbl">
            <thead>
              <tr><th>Username</th><th>Client / Business</th><th>Quota</th><th>Plan</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${clients.map((c) => `
                <tr>
                  <td><b>${esc(c.username)}</b></td>
                  <td>${esc(c.company_name)}</td>
                  <td>${((Number(c.quota_bytes || 5242880)) / 1048576).toFixed(1)} MB</td>
                  <td>${esc(c.plan_notes || "Standard")}</td>
                  <td><span class="wt-badge ${c.status === "ACTIVE" ? "on" : "off"}">${esc(c.status)}</span></td>
                  <td>
                    <button type="button" class="wt-btn sm" data-edit="${esc(c.username)}" data-comp="${esc(c.company_name)}" data-quota="${Math.round((Number(c.quota_bytes || 5242880)) / 1048576)}" data-note="${esc(c.plan_notes || "Standard")}">Edit</button>
                    <button type="button" class="wt-btn sm" data-toggle="${esc(c.client_id)}" data-next="${c.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}">${c.status === "ACTIVE" ? "Suspend" : "Activate"}</button>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        `;

        listEl.querySelectorAll("[data-edit]").forEach((btn) => {
          btn.onclick = () => {
            root.querySelector("#cUser").value = btn.getAttribute("data-edit");
            root.querySelector("#cComp").value = btn.getAttribute("data-comp");
            root.querySelector("#cQuotaMb").value = btn.getAttribute("data-quota") || "5";
            root.querySelector("#cNote").value = btn.getAttribute("data-note");
            root.querySelector("#cPass").value = "";
            root.querySelector("#cPass").focus();
          };
        });

        listEl.querySelectorAll("[data-toggle]").forEach((btn) => {
          btn.onclick = async () => {
            try {
              await apiCall("super_toggle_client", {
                client_id: btn.getAttribute("data-toggle"),
                status: btn.getAttribute("data-next")
              }, SUPER_TOKEN_KEY);
              loadList();
            } catch (e) {
              msgEl.className = "wt-err";
              msgEl.textContent = e.message;
            }
          };
        });
      } catch (e) {
        sessionStorage.removeItem(SUPER_TOKEN_KEY);
        showSuperLogin(root, e.message);
      }
    }

    root.querySelector("#cSave").onclick = async () => {
      msgEl.className = "wt-ok";
      msgEl.textContent = "Saving...";
      try {
        const quotaMb = Math.max(1, Number(root.querySelector("#cQuotaMb").value || 5));
        const r = await apiCall("super_upsert_client", {
          username: root.querySelector("#cUser").value.trim(),
          password: root.querySelector("#cPass").value,
          company_name: root.querySelector("#cComp").value.trim(),
          quota_bytes: quotaMb * 1024 * 1024,
          plan_notes: root.querySelector("#cNote").value.trim() || "Standard"
        }, SUPER_TOKEN_KEY);
        msgEl.textContent = r.message || "Saved";
        root.querySelector("#cPass").value = "";
        loadList();
      } catch (e) {
        msgEl.className = "wt-err";
        msgEl.textContent = e.message;
      }
    };

    loadList();
  }

  function initSuperAdminPage() {
    injectStyles();
    const root = document.getElementById("superAdminApp");
    if (!root) return;
    if (sessionStorage.getItem(SUPER_TOKEN_KEY)) {
      renderSuperDashboard(root);
    } else {
      showSuperLogin(root);
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    if (document.getElementById("superAdminApp")) {
      initSuperAdminPage();
    } else {
      initClientPage();
    }
  });
})();
