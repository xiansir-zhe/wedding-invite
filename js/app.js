/* Invitation runtime. Static layout lives in index.html (generated); this file only adds behaviour.
   Runtime settings come from <script id="site-config"> which tools/build.py emits from config/site.json. */
(() => {
  const cfg = JSON.parse(document.getElementById("site-config").textContent);
  const canvas = document.getElementById("root-page-container");
  const stage = document.getElementById("stage");
  const CANVAS_W = parseFloat(canvas.style.width) || 500;
  const CANVAS_H = parseFloat(canvas.style.height) || 8956;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nodes = [...canvas.querySelectorAll('[data-node-id][style*="position: absolute"]')];
  const textBlocks = [...canvas.querySelectorAll('[contenteditable]')].filter((el) => el.textContent.trim());
  const $ = (s, r = document) => r.querySelector(s);

  /* ---- 1. fit the 500px canvas to any viewport; keep small text readable on phones ---- */
  let boosted = null;
  function viewportWidth() {
    // some in-app webviews report 0 before the first layout pass; never scale by that
    const w = window.innerWidth || document.documentElement.clientWidth || (window.visualViewport && window.visualViewport.width) || 0;
    return w > 0 ? w : 0;
  }
  function fit() {
    const vw = viewportWidth();
    if (!vw) return; // keep the unscaled canvas and wait for the next resize / pageshow
    const s = Math.min(1, vw / CANVAS_W);
    canvas.style.transform = `scale(${s})`;
    canvas.style.left = `${(vw - CANVAS_W * s) / 2}px`;
    stage.style.height = `${CANVAS_H * s}px`;
    document.documentElement.style.setProperty("--scale", s);
    // the calendar / countdown grid is 14px at canvas scale; on phones undo the shrink (capped)
    document.documentElement.style.setProperty("--cal-fs", `${s < 0.85 ? Math.min(cfg.cjkStyle.phoneBoxFont, 14 / s) : 14}px`);
    const want = s < 0.85;
    if (want !== boosted) {
      boosted = want;
      textBlocks.forEach((el) => {
        const base = parseFloat(el.dataset.baseFont || (el.dataset.baseFont = el.style.fontSize));
        if (base && base < cfg.cjkStyle.phoneMinFont) el.style.fontSize = `${want ? cfg.cjkStyle.phoneMinFont : base}px`;
      });
    }
  }
  fit();
  ["resize", "orientationchange", "pageshow", "load"].forEach((ev) => window.addEventListener(ev, fit));
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fit);
  // release the animation layer once a node has finished revealing
  canvas.addEventListener("transitionend", (e) => { const n = e.target && e.target.parentElement; if (n) n.classList.remove("animating"); }, true);

  /* ---- 2. reveal on scroll + lazy background images (one observer for both) ---- */
  const r = cfg.reveal;
  document.documentElement.style.setProperty("--reveal-distance", `${r.distance}px`);

  // Phones get the small photo set: 15 full-size photos decode to ~119 MB, which kills the iOS
  // WebContent process (black screen). The desktop set stays untouched for wide screens.
  const isPhone = () => (window.innerWidth || 0) > 0 && window.innerWidth < 520;
  let phoneMode = isPhone();
  const bgFor = (el) => (phoneMode && el.dataset.bgPhone) || el.dataset.bg;

  // effect names contain hyphens ("slide-up") and ids may contain them too, so anchor on the tail:
  // "<id>-<effect>-<duration>-<delay>-<easing>-<flag>". A few nodes use the camelCase "fadeIn".
  const EFFECT = /-(fadeIn|(?:fade|slide|zoom)-(?:in|out|up|down|left|right))-[\d.]+-[\d.]+-[a-z-]+-(?:true|false)$/;

  function prepare(node) {
    const key = node.querySelector("[data-transition-key]");
    if (!key) return;
    const m = EFFECT.exec(key.dataset.transitionKey);
    node.dataset.anim = m ? m[1].replace("fadeIn", "fade-in") : "";
    if (!reducedMotion) node.classList.add("pending");
  }

  function applyBackgrounds(root) {
    root.querySelectorAll("[data-bg]").forEach((el) => {
      el.style.backgroundImage = `url("${bgFor(el)}")`;
      // keep the source around: phones drop the decoded bitmap once it scrolls far away
      el.dataset.bgSrc = el.dataset.bg;
      el.dataset.bgPhoneSrc = el.dataset.bgPhone || "";
      delete el.dataset.bg;
      delete el.dataset.bgPhone;
    });
  }

  function show(node) {
    node.classList.add("animating"); // layer only for the duration of the reveal
    node.classList.remove("pending");
    applyBackgrounds(node);
  }

  // A phone keeps every decoded photo alive for the whole session, so scrolling the full 8000px
  // canvas still adds up to more than iOS allows. Dropping the background of photos that are far
  // outside the viewport releases the bitmap; they are restored when they come back.
  function releaseFarBackgrounds() {
    if (!phoneMode) return;
    const vh = window.innerHeight || 800;
    canvas.querySelectorAll(".photo-bg-wrap[data-bg-src]").forEach((el) => {
      const b = el.getBoundingClientRect();
      const far = b.bottom < -vh * 1.5 || b.top > vh * 2.5;
      if (far && el.style.backgroundImage !== "none") {
        el.dataset.bg = el.dataset.bgSrc;
        el.dataset.bgPhone = el.dataset.bgPhoneSrc;
        el.style.backgroundImage = "none";
      }
    });
  }

  function restoreNearBackgrounds() {
    if (!phoneMode) return;
    const vh = window.innerHeight || 800;
    canvas.querySelectorAll('.photo-bg-wrap[data-bg-src][style*="none"]').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.bottom > -vh * 1.5 && b.top < vh * 2.5) {
        el.style.backgroundImage = `url("${bgFor(el)}")`;
        delete el.dataset.bg;
        delete el.dataset.bgPhone;
      }
    });
  }

  nodes.forEach(prepare);

  // the two photos left inline in the HTML are the first screen; on a phone swap them to the small
  // set before they are painted, so a phone never decodes a full-size photo at all
  if (phoneMode) {
    canvas.querySelectorAll('.photo-bg-wrap[style*="background-image"]').forEach((el) => {
      const m = /url\(["\']?(assets\/photos\/[^"\')]+)["\']?\)/.exec(el.style.backgroundImage || "");
      if (!m) return;
      const phone = m[1].replace("assets/photos/", `${cfg.phoneImages.dir}/`).replace(/\.jpe?g$/, ".jpeg");
      el.dataset.bgSrc = m[1];
      el.dataset.bgPhoneSrc = phone;
      el.style.backgroundImage = `url("${phone}")`;
    });
  }

  // phones: keep only what is near the viewport decoded
  let releaseTimer = 0;
  if (phoneMode) {
    window.addEventListener("scroll", () => {
      restoreNearBackgrounds();
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(releaseFarBackgrounds, 400);
    }, { passive: true });
  }

  if (!("IntersectionObserver" in window) || reducedMotion) {
    nodes.forEach(show);
  } else {
    let revealed = 0;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { show(e.target); io.unobserve(e.target); revealed += 1; }
      });
    }, { rootMargin: isPhone() ? "300px 0px" : r.lazyRootMargin, threshold: r.threshold });
    nodes.forEach((n) => io.observe(n));
    // safety net: some in-app webviews never report intersections, which would leave everything
    // below the cover invisible; fall back to revealing by scroll position
    function revealInView() {
      const vh = window.innerHeight || 800;
      nodes.forEach((n) => {
        if (!n.classList.contains("pending")) return;
        const b = n.getBoundingClientRect();
        if (b.top < vh * 2 && b.bottom > -vh) show(n);
      });
    }
    setTimeout(() => {
      if (revealed) return;
      revealInView();
      window.addEventListener("scroll", revealInView, { passive: true });
    }, 2500);
  }

  /* ---- 3. countdown to the wedding; counts up after the day ---- */
  const target = new Date(cfg.wedding.countdownTarget);
  const cdBoxes = [...canvas.querySelectorAll(".countdown > div")];
  const pad = (n) => String(n).padStart(2, "0");

  function tick() {
    const diff = target - Date.now();
    if (diff > 0) {
      const d = Math.floor(diff / 864e5), h = Math.floor(diff / 36e5) % 24, m = Math.floor(diff / 6e4) % 60, s = Math.floor(diff / 1e3) % 60;
      cdBoxes.forEach((box, i) => { $("div:first-child", box).textContent = i === 0 ? d : pad([d, h, m, s][i]); $("div:last-child", box).textContent = cfg.countdownLabels[i]; });
      boxVisibility(true);
    } else {
      const days = Math.floor(-diff / 864e5) + 1;
      $("div:first-child", cdBoxes[0]).textContent = days;
      $("div:last-child", cdBoxes[0]).textContent = `${cfg.afterWeddingLabel} · 天`;
      boxVisibility(false);
    }
  }
  function boxVisibility(all) { cdBoxes.forEach((box, i) => { box.style.display = all || i === 0 ? "" : "none"; }); }
  tick();
  setInterval(tick, 1000);

  /* ---- 4. background music ---- */
  const bgm = document.getElementById("bgm");
  const btn = document.getElementById("audio-control-wrapper");
  const spinner = btn && btn.querySelector(".audio-toggle");
  const slash = btn && btn.querySelector(".icon-cancel");

  function renderAudio() {
    const playing = !bgm.paused;
    if (spinner) spinner.classList.toggle("mrotate", playing);
    if (slash) slash.style.display = playing ? "none" : "";
  }
  async function playMusic() {
    if (bgm.paused) { try { await bgm.play(); } catch (err) { /* needs a user gesture */ } }
  }

  if (btn) {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (bgm.paused) await playMusic(); else bgm.pause();
      renderAudio();
    });
  }
  ["play", "pause", "ended"].forEach((ev) => bgm.addEventListener(ev, renderAudio));
  renderAudio();

  /* ---- 5. auto scroll (px per ms), stops on any manual scroll or second tap ---- */
  const playBtn = document.getElementById("auto-scroll-play");
  let scrolling = false, rafId = 0, lastY = 0;

  function step(now) {
    if (!scrolling) return;
    const y = window.scrollY + cfg.autoScroll.speed * (now - lastY);
    lastY = now;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (y >= max) { stopAutoScroll(); return; }
    window.scrollTo(0, y);
    rafId = requestAnimationFrame(step);
  }
  function startAutoScroll() {
    if (scrolling) return;
    scrolling = true;
    playBtn.setAttribute("aria-pressed", "true");
    lastY = performance.now();
    playMusic();
    rafId = requestAnimationFrame(step);
  }
  function stopAutoScroll() {
    scrolling = false;
    playBtn.setAttribute("aria-pressed", "false");
    cancelAnimationFrame(rafId);
  }
  if (playBtn) {
    playBtn.setAttribute("role", "button");
    playBtn.setAttribute("aria-pressed", "false");
    playBtn.setAttribute("aria-label", "自动滚动");
    playBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      scrolling ? stopAutoScroll() : startAutoScroll();
    });
    ["wheel", "touchstart"].forEach((ev) => window.addEventListener(ev, () => scrolling && stopAutoScroll(), { passive: true }));
  }

  /* ---- 6. helpers ---- */
  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    document.body.appendChild(t);
    t.addEventListener("animationend", () => t.remove());
  }

  /* ---- 7. floating hearts ---- */
  const HEART = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.4-7 10-7 10z"/></svg>';
  const TINTS = ["#c91212", "#d63030", "#e8596a", "#f08a96"];

  function burstHearts(count = 14) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const h = document.createElement("span");
      h.className = "heart-fx";
      h.innerHTML = HEART;
      h.style.left = `${Math.random() * window.innerWidth}px`;
      h.style.setProperty("--size", `${14 + Math.random() * 22}px`);
      h.style.setProperty("--dur", `${1.6 + Math.random() * 1.4}s`);
      h.style.setProperty("--drift", `${(Math.random() - 0.5) * 160}px`);
      h.style.setProperty("--spin", `${(Math.random() - 0.5) * 60}deg`);
      h.style.setProperty("--tint", TINTS[i % TINTS.length]);
      h.style.animationDelay = `${Math.random() * 0.35}s`;
      document.body.appendChild(h);
      h.addEventListener("animationend", () => h.remove());
    }
  }

  /* ---- 8. blessings, stored in the cloud database (shared by every guest) ---- */
  const cloudCfg = cfg.cloud || {};
  const bl = cloudCfg.blessings || {};
  const sheet = $("#sheet"), list = $("#bless-list"), empty = $("#bless-empty"), statusEl = $("#bless-status");
  const form = $("#bless-form"), submitBtn = $("#bless-submit");
  const sheetText = cfg.toolbar.sheet;
  let cloud = null;

  function setStatus(msg, isError) {
    if (!statusEl) return;
    statusEl.textContent = msg || "";
    statusEl.classList.toggle("error", !!isError);
  }

  function escapeHtml(s) { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }
  function fmt(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // database errors are reported by code; anything else is a transport / platform problem
  function describeError(error) {
    const code = error && (error.code || (error.cause && error.cause.code));
    if (code === "42P01") return "祝福表还没建好，请稍后再试";
    if (code === "42501") return "没有权限写入祝福";
    if (code === "23514") return "内容太短或太长（名字 24 字、祝福 200 字以内）";
    if (code === "23505") return "这条祝福已经存在了";
    if (typeof navigator !== "undefined" && navigator.onLine === false) return "当前离线，祝福暂时发不出去";
    return "网络开小差了，请稍后再试";
  }

  async function ensureCloud() {
    if (cloud) return cloud;
    if (!cloudCfg.enabled) throw new Error("cloud disabled");
    let api = window.WorkBuddyCloud;
    if (!api && cloudCfg.sdkCdn) {
      // the vendored SDK failed to load (offline / blocked); try the CDN once
      api = await new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = cloudCfg.sdkCdn;
        s.onload = () => resolve(window.WorkBuddyCloud);
        s.onerror = () => reject(new Error("sdk unavailable"));
        document.head.appendChild(s);
      });
    }
    if (!api || !api.createWorkBuddyCloud) throw new Error("sdk unavailable");
    cloud = api.createWorkBuddyCloud({
      endpoint: cloudCfg.endpoint,
      oauthRelayBaseUrl: cloudCfg.oauthRelayBaseUrl,
      publishableKey: cloudCfg.publishableKey,
    });
    return cloud;
  }

  function renderBlessings(rows) {
    list.innerHTML = rows.map((r) =>
      `<li><time>${escapeHtml(fmt(r.created_at))}</time><b>${escapeHtml(r.guest_name || "朋友")}</b>${escapeHtml(r.message)}</li>`).join("");
    empty.style.display = rows.length ? "none" : "";
    setStatus(rows.length ? `${rows.length}${sheetText.countSuffix}` : "");
  }

  async function loadBlessings() {
    setStatus(sheetText.loading);
    try {
      const c = await ensureCloud();
      const { data, error } = await c.database
        .from(bl.table)
        .select("id, guest_name, message, created_at")
        .order("created_at", { ascending: false })
        .limit(bl.pageSize);
      if (error) throw error;
      renderBlessings(data || []);
    } catch (err) {
      if (err && err.message === "sdk unavailable") setStatus("祝福功能加载失败，请检查网络后重试", true);
      else setStatus(describeError(err), true);
      empty.style.display = "";
    }
  }

  // one-off upload of blessings written on this device before the cloud was connected
  async function migrateLocalBlessings(c) {
    const key = bl.migrateLocalKey;
    if (!key || localStorage.getItem(`${key}-migrated`)) return 0;
    let items = [];
    try { items = JSON.parse(localStorage.getItem(key)) || []; } catch (err) { items = []; }
    if (!items.length) { localStorage.setItem(`${key}-migrated`, "1"); return 0; }
    const rows = items
      .map((it) => ({ guest_name: String(it.name || "朋友").slice(0, bl.nameMax), message: String(it.text || "").trim().slice(0, bl.messageMax) }))
      .filter((r) => r.message);
    if (!rows.length) { localStorage.setItem(`${key}-migrated`, "1"); return 0; }
    const { error } = await c.database.from(bl.table).insert(rows);
    if (error) throw error;
    localStorage.setItem(`${key}-migrated`, "1");
    localStorage.removeItem(key);
    return rows.length;
  }

  // The whole feature is absent on static hosts (build.py drops the markup when cloud is off);
  // without the form there is nothing to wire up.
  if (form && cloudCfg.enabled) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = form.name.value.trim().slice(0, bl.nameMax) || "朋友";
      const message = form.text.value.trim().slice(0, bl.messageMax);
      if (!message) return;
      submitBtn.disabled = true;
      setStatus(sheetText.sending);
      try {
        const c = await ensureCloud();
        const { data, error } = await c.database
          .from(bl.table)
          .insert({ guest_name: name, message })
          .select("id, guest_name, message, created_at");
        if (error) throw error;
        if (!Array.isArray(data) || data.length === 0) throw Object.assign(new Error("not written"), { code: "42501" });
        form.text.value = "";
        burstHearts(8);
        await loadBlessings();
      } catch (err) {
        setStatus(describeError(err), true);
      } finally {
        submitBtn.disabled = false;
      }
    });

    (async () => {
      try {
        const c = await ensureCloud();
        await migrateLocalBlessings(c);
      } catch (err) { /* the list load below reports the problem */ }
      loadBlessings();
    })();
  }

  /* ---- 9. toolbar ---- */
  const toolbar = $("#toolbar"), qrModal = $("#qr-modal");
  function closeAll() {
    if (sheet) { sheet.classList.remove("open"); sheet.setAttribute("aria-hidden", "true"); }
    qrModal.classList.remove("open"); qrModal.setAttribute("aria-hidden", "true");
    toolbar.querySelectorAll("button").forEach((b) => b.classList.remove("on"));
  }
  function toggle(el, btn) {
    const open = !el.classList.contains("open");
    closeAll();
    if (open) { el.classList.add("open"); el.setAttribute("aria-hidden", "false"); btn.classList.add("on"); }
  }
  toolbar.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    switch (btn.dataset.act) {
      case "bless": toggle(sheet, btn); break;
      case "hearts": burstHearts(); playMusic(); break;
      case "share": await share(); break;
      case "qr": toggle(qrModal, btn); break;
    }
  });
  [sheet, qrModal].filter(Boolean).forEach((el) => el.addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target === el) closeAll(); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });

  async function share() {
    const data = { title: document.title, text: cfg.toolbar.shareText, url: location.href };
    if (navigator.share) { try { await navigator.share(data); return; } catch (err) { if (err.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(data.url); toast("链接已复制"); }
    catch (err) { toast("请复制浏览器地址栏链接"); }
  }
})();
