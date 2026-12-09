(() => {
  "use strict";
  const RETENTION_MS = 45 * 24 * 60 * 60 * 1000;
  const DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024;
  const API_URL_KEY = "wt_cf_api_url";
  const CLIENT_TOKEN_KEY = "wt_cf_client_token";
  const IMG_MODE_KEY = "wt_img_quality_mode";

  window.WT_BIZ = {
    retentionDays: 45,
    imgMode: localStorage.getItem(IMG_MODE_KEY) || "compress",
    quotaBytes: DEFAULT_QUOTA_BYTES,
    usedBytes: 0,
    client: null,
    getApiUrl() {
      const saved = (localStorage.getItem(API_URL_KEY) || "").trim();
      if (saved) return saved;
      if (window.WT_CONFIG && window.WT_CONFIG.CF_API_URL) return String(window.WT_CONFIG.CF_API_URL).trim();
      if (location.hostname.endsWith(".workers.dev")) return location.origin + "/api";
      return "/api";
    },
    triggerSync() {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(syncWithCloudflare, 600);
    },
    processImageAttachment(file) {
      const mode = window.WT_BIZ.imgMode || "compress";
      const maxDim = mode === "hd" ? 1920 : 1024;
      const quality = mode === "hd" ? 0.90 : 0.68;
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          cv.toBlob(blob => {
            if (!blob) return reject(new Error("Image processing failed"));
            const baseName = file.name.replace(/\.[^.]+$/, "");
            const outName = mode === "hd" ? `${baseName}-HD.jpg` : `${baseName}-comp.jpg`;
            const outFile = new File([blob], outName, { type: "image/jpeg" });
            outFile._wtQualityMode = mode;
            resolve(outFile);
          }, "image/jpeg", quality);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Invalid image file"));
        };
        img.src = url;
      });
    }
  };

  function estimateRoomsBytes(roomsObj) {
    try { return new Blob([JSON.stringify(roomsObj || {})]).size; } catch { return 0; }
  }

  function enforceStoragePolicy(roomsObj) {
    if (!roomsObj || typeof roomsObj !== "object") return { prunedAge: 0, prunedQuota: 0 };
    const cutoff = Date.now() - RETENTION_MS;
    let prunedAge = 0, prunedQuota = 0;
    for (const gid of Object.keys(roomsObj)) {
      const r = roomsObj[gid];
      if (!r || !Array.isArray(r.msgs)) continue;
      const before = r.msgs.length;
      r.msgs = r.msgs.filter(m => !m || !m.ts || Number(m.ts) >= cutoff || m.sys);
      prunedAge += Math.max(0, before - r.msgs.length);
    }
    const quota = Math.max(262144, Number(window.WT_BIZ.quotaBytes || DEFAULT_QUOTA_BYTES));
    let used = estimateRoomsBytes(roomsObj);
    while (used > quota) {
      let oldestRoom = null, oldestIdx = -1, oldestTs = Infinity;
      for (const gid of Object.keys(roomsObj)) {
        const r = roomsObj[gid];
        if (!r || !Array.isArray(r.msgs)) continue;
        for (let i = 0; i < r.msgs.length; i++) {
          const m = r.msgs[i];
          if (!m || m.sys) continue;
          const ts = Number(m.ts || 0);
          if (ts < oldestTs) { oldestTs = ts; oldestRoom = r; oldestIdx = i; }
        }
      }
      if (!oldestRoom || oldestIdx < 0) break;
      oldestRoom.msgs.splice(oldestIdx, 1);
      prunedQuota++;
      used = estimateRoomsBytes(roomsObj);
    }
    window.WT_BIZ.usedBytes = used;
    updateQuotaUI(used, quota, prunedQuota);
    return { prunedAge, prunedQuota, used, quota };
  }

  function updateQuotaUI(used, quota, prunedQuota) {
    const qLabel = document.getElementById("qLabel");
    const qMeter = document.getElementById("qMeter");
    if (!qLabel || !qMeter) return;
    const fmtSize = b => b < 1024 ? b + " B" : b < 1048576 ? (b/1024).toFixed(0) + " KB" : (b/1024/1024).toFixed(2) + " MB";
    const pct = Math.min(100, Math.round((used / Math.max(1, quota)) * 100));
    qLabel.textContent = `D1 Quota: ${fmtSize(used)} / ${fmtSize(quota)} (${pct}%)`;
    qMeter.querySelector("i").style.width = pct + "%";
    qMeter.classList.toggle("warn", pct >= 85 || prunedQuota > 0);
  }

  let syncTimer = null;
  async function syncWithCloudflare() {
    const token = sessionStorage.getItem(CLIENT_TOKEN_KEY) || localStorage.getItem(CLIENT_TOKEN_KEY) || "";
    if (!token || !navigator.onLine) return;
    try {
      const rawRooms = JSON.parse(localStorage.getItem("rooms4") || "{}");
      enforceStoragePolicy(rawRooms);
      const res = await fetch(window.WT_BIZ.getApiUrl(), {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_chat",
          auth_token: token,
          retention_days: 45,
          rooms: rawRooms,
          used_bytes: window.WT_BIZ.usedBytes
        })
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) return;
      if (data.quota_bytes) {
        window.WT_BIZ.quotaBytes = Number(data.quota_bytes);
        enforceStoragePolicy(rawRooms);
      }
      if (data.server_rooms && typeof data.server_rooms === "object") {
        for (const gid of Object.keys(data.server_rooms)) {
          const sRoom = data.server_rooms[gid];
          if (!sRoom || !Array.isArray(sRoom.msgs)) continue;
          if (!rawRooms[gid]) rawRooms[gid] = sRoom;
          else {
            const seen = new Set((rawRooms[gid].msgs || []).map(m => m && m.id).filter(Boolean));
            for (const sm of sRoom.msgs) {
              if (sm && sm.id && !seen.has(sm.id)) rawRooms[gid].msgs.push(sm);
            }
            rawRooms[gid].msgs.sort((a, b) => (a.ts || 0) - (b.ts || 0));
          }
        }
        enforceStoragePolicy(rawRooms);
        localStorage.setItem("rooms4", JSON.stringify(rawRooms));
      }
    } catch (_) {}
  }

  setInterval(() => {
    try {
      const rawRooms = JSON.parse(localStorage.getItem("rooms4") || "{}");
      const r = enforceStoragePolicy(rawRooms);
      if (r.prunedAge > 0 || r.prunedQuota > 0) localStorage.setItem("rooms4", JSON.stringify(rawRooms));
    } catch {}
    syncWithCloudflare();
  }, 25000);

  document.addEventListener("DOMContentLoaded", () => {
    const qmBox = document.getElementById("imgQualMode");
    if (qmBox) {
      qmBox.querySelectorAll("button").forEach(btn => {
        btn.classList.toggle("on", btn.dataset.qm === window.WT_BIZ.imgMode);
        btn.onclick = () => {
          window.WT_BIZ.imgMode = btn.dataset.qm;
          localStorage.setItem(IMG_MODE_KEY, window.WT_BIZ.imgMode);
          qmBox.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === btn));
        };
      });
    }
    const origSetItem = localStorage.setItem.bind(localStorage);
    localStorage.setItem = function(k, v) {
      if (k === "rooms4") {
        try {
          const parsed = JSON.parse(v);
          enforceStoragePolicy(parsed);
          v = JSON.stringify(parsed);
          window.WT_BIZ.triggerSync();
        } catch {}
      }
      return origSetItem(k, v);
    };
    try {
      enforceStoragePolicy(JSON.parse(localStorage.getItem("rooms4") || "{}"));
    } catch {}
  });
})();
