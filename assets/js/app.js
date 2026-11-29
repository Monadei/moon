/* ============================================================
   moon — интерфейс, роутер и вся интерактивность.
   ============================================================ */
(function () {
  "use strict";

  const cfg = window.KC_CONFIG || {};
  const seed = window.KC_DATA;
  const S = window.KC_STORE;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  const app = $("#app");
  const modalRoot = $("#modalRoot");
  const palette = $("#commandPalette");
  const paletteInput = $("#paletteInput");
  const paletteResults = $("#paletteResults");
  const mobileMenu = $("#mobileMenu");
  const toasts = $("#toasts");
  const boot = $("#boot");

  const catMap = new Map(seed.categories.map((c) => [c.id, c]));
  const newsCatMap = new Map(seed.newsCategories.map((c) => [c.id, c]));
  const distroMap = new Map(seed.distros.map((d) => [d.id, d]));

  const THEMES = [
    { id: "noir", name: "Noir", desc: "Полностью чёрно-белая", swatches: ["#ffffff", "#a6a6a6", "#171717"] },
    { id: "liquid", name: "Liquid", desc: "Кислотный лайм и лёд", swatches: ["#c2ff5e", "#7cf5ff", "#b69cff"] },
    { id: "ice", name: "Ice", desc: "Холодный синий и бирюза", swatches: ["#7cf5ff", "#5eead4", "#a5b4fc"] },
    { id: "ember", name: "Ember", desc: "Тёплый янтарь и медь", swatches: ["#ffb86b", "#ff7a59", "#ffd166"] }
  ];

  const themeName = (id) => (THEMES.find((theme) => theme.id === id) || THEMES[0]).name;

  const state = {
    route: { name: "home", query: {} },
    user: null,
    news: seed.news.slice(),
    newsUpdatedAt: null,
    newsLive: false,
    newsLoading: false,
    forum: { cat: "all", q: "", sort: "new" },
    newsFilter: { cat: "all", q: "", sort: "new" },
    distroFilter: "all",
    profileTab: "threads",
    composerTags: [],
    pending: null,
    paletteIndex: 0,
    paletteItems: [],
    confirmHandler: null,
    lastFocused: null
  };

  /* ============================================================
     Helpers
     ============================================================ */

  const esc = (value) =>
    String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[ch]);

  const icon = (name, cls) => {
    const filled = name === "i-github" || name === "i-rss";
    return `<svg class="icon${filled ? " icon--fill" : ""}${cls ? ` ${cls}` : ""}" aria-hidden="true"><use href="#${name}"></use></svg>`;
  };

  const num = (value) => new Intl.NumberFormat("ru-RU").format(Number(value) || 0);

  const plural = (n, forms) => {
    const abs = Math.abs(Number(n));
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
    return forms[2];
  };

  const relativeTime = (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "недавно";
    const diff = Math.max(0, Date.now() - date.getTime()) / 1000;
    if (diff < 60) return "только что";
    if (diff < 3600) {
      const mins = Math.floor(diff / 60);
      return `${mins} ${plural(mins, ["минуту", "минуты", "минут"])} назад`;
    }
    if (diff < 86400) {
      const hours = Math.floor(diff / 3600);
      return `${hours} ${plural(hours, ["час", "часа", "часов"])} назад`;
    }
    if (diff < 604800) {
      const days = Math.floor(diff / 86400);
      return `${days} ${plural(days, ["день", "дня", "дней"])} назад`;
    }
    return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" }).format(date);
  };

  const fullDate = (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  };

  const shortDate = (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
  };

  const profileOf = (id) => S.getProfile(id);

  const avatar = (profile, size) => {
    const p = profile || { name: "?", hue: 100 };
    const initial = String(p.name || "?").trim().charAt(0).toUpperCase();
    return `<span class="avatar${size ? ` ${size}` : ""}" style="--hue:${Number(p.hue) || 100}" aria-hidden="true">${esc(initial)}</span>`;
  };

  const roleLabel = (role) => ({
    admin: "админ",
    moderator: "модератор",
    member: "участник"
  })[role] || "участник";

  const roleBadge = (role) => {
    if (role === "admin") return `<span class="role-badge role-badge--admin">${icon("i-award")} admin</span>`;
    if (role === "moderator") return `<span class="role-badge">${icon("i-shield")} mod</span>`;
    return "";
  };

  const categoryName = (id) => catMap.get(id)?.name || id;
  const categoryIcon = (id) => catMap.get(id)?.icon || "i-message";
  const newsCatName = (id) => newsCatMap.get(id)?.name || "Linux";
  const readingTime = (minutes) => `${minutes || 3} мин чтения`;

  const safeUrl = (url) => {
    try {
      const parsed = new URL(url, location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (error) { /* noop */ }
    return "#";
  };

  const external = (url, label, cls) =>
    `<a class="${cls || ""}" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label} ${icon("i-external")}</a>`;

  const nl2br = (value) => esc(value).replace(/\n/g, "<br>");

  /* Safe mini-Markdown: HTML is escaped first, then a small whitelist. */
  function renderMarkdown(text) {
    const source = String(text || "");
    const codeBlocks = [];
    let escaped = esc(source).replace(/```([a-zA-Z0-9#+._-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
      const token = `@@CODEBLOCK${codeBlocks.length}@@`;
      codeBlocks.push(`<pre><code>${code.replace(/\n$/, "")}</code></pre>`);
      return token;
    });

    const inline = (value) => value
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    const blocks = escaped.split(/\n{2,}/);
    return blocks.map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      if (/^@@CODEBLOCK\d+@@$/.test(trimmed)) return trimmed;
      if (/^###\s+/.test(trimmed)) {
        return `<h3>${inline(trimmed.replace(/^###\s+/, ""))}</h3>`;
      }
      if (/^&gt;\s+/.test(trimmed)) {
        return `<blockquote>${inline(trimmed.replace(/^&gt;\s+/gm, ""))}</blockquote>`;
      }
      const lines = trimmed.split("\n");
      const listLines = lines.filter((line) => /^([-*]|\d+\.)\s+/.test(line));
      if (listLines.length === lines.length && lines.length > 0) {
        const ordered = /^\d+\.\s+/.test(lines[0]);
        const items = lines.map((line) => `<li>${inline(line.replace(/^([-*]|\d+\.)\s+/, ""))}</li>`).join("");
        return `<${ordered ? "ol" : "ul"} class="md-list">${items}</${ordered ? "ol" : "ul"}>`;
      }
      return `<p>${inline(trimmed).replace(/\n/g, "<br>")}</p>`;
    }).join("").replace(/@@CODEBLOCK(\d+)@@/g, (match, index) => codeBlocks[Number(index)] || "");
  }

  function toast(message, type) {
    if (!toasts) return;
    const kind = type || "success";
    const icons = { success: "i-check-circle", error: "i-alert", info: "i-info" };
    const el = document.createElement("div");
    el.className = `toast toast--${kind}`;
    el.innerHTML = `${icon(icons[kind] || "i-info")}<span>${esc(message)}</span>`;
    toasts.appendChild(el);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  function requireAuth(message) {
    if (state.user) return true;
    openAuth("login");
    if (message) toast(message, "info");
    return false;
  }

  function syncLock() {
    const locked = modalRoot.classList.contains("open") ||
      palette.classList.contains("open") ||
      mobileMenu.classList.contains("open");
    document.body.classList.toggle("is-locked", locked);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy") ? resolve() : reject(new Error("copy failed"));
      } catch (error) {
        reject(error);
      } finally {
        area.remove();
      }
    });
  }

  /* ============================================================
     Data formatting
     ============================================================ */

  const artPalettes = {
    kernel: ["rgba(94,234,212,.72)", "rgba(124,245,255,.5)", "rgba(194,255,94,.35)"],
    distro: ["rgba(194,255,94,.62)", "rgba(90,220,170,.45)", "rgba(182,156,255,.38)"],
    desktop: ["rgba(182,156,255,.65)", "rgba(124,245,255,.42)", "rgba(255,122,217,.32)"],
    security: ["rgba(255,124,124,.56)", "rgba(255,209,102,.38)", "rgba(182,156,255,.28)"],
    hardware: ["rgba(124,245,255,.6)", "rgba(94,234,212,.42)", "rgba(194,255,94,.28)"],
    gaming: ["rgba(255,122,217,.58)", "rgba(182,156,255,.42)", "rgba(124,245,255,.32)"],
    dev: ["rgba(194,255,94,.58)", "rgba(124,245,255,.4)", "rgba(255,209,102,.3)"]
  };

  function newsArt(item) {
    const palette = artPalettes[item.category] || artPalettes.distro;
    return `style="--art-a:${palette[0]};--art-b:${palette[1]};--art-c:${palette[2]}"`;
  }

  function normalizeNewsItem(item, index) {
    const category = newsCatMap.has(item.category) ? item.category : "distro";
    const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean).slice(0, 5) : [];
    return {
      id: String(item.id || `news-${index}`),
      title: String(item.title || "Без заголовка").slice(0, 240),
      excerpt: String(item.excerpt || item.summary || "").slice(0, 400),
      lede: String(item.lede || item.summary || item.excerpt || "").slice(0, 1200),
      points: Array.isArray(item.points) ? item.points.filter(Boolean).slice(0, 6) : [],
      category,
      source: String(item.source || "Linux"),
      sourceUrl: safeUrl(item.sourceUrl || item.url || "#"),
      url: safeUrl(item.url || item.sourceUrl || "#"),
      date: item.date && !Number.isNaN(new Date(item.date).getTime()) ? new Date(item.date).toISOString() : new Date().toISOString(),
      readTime: Number(item.readTime) || 3,
      tags,
      curated: Boolean(item.curated)
    };
  }

  async function loadNews(options) {
    const opts = options || {};
    if (state.newsLoading) return;
    state.newsLoading = true;
    if (opts.manual) {
      const btn = $('[data-action="refresh-news"]');
      if (btn) btn.classList.add("is-loading");
    }
    try {
      const response = await fetch(`${cfg.newsUrl || "data/news.json"}?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("news fetch failed");
      const payload = await response.json();
      const items = Array.isArray(payload) ? payload : payload.items;
      if (!Array.isArray(items) || !items.length) throw new Error("empty news");
      const normalized = items.map(normalizeNewsItem).sort((a, b) => new Date(b.date) - new Date(a.date));
      state.news = normalized;
      state.newsUpdatedAt = payload.updatedAt || normalized[0].date;
      state.newsLive = true;
      if (opts.manual) toast("Лента обновлена", "success");
    } catch (error) {
      state.newsLive = false;
      if (opts.manual) toast("Не удалось обновить ленту. Показан сохранённый набор.", "error");
    } finally {
      state.newsLoading = false;
      if (state.route.name === "news") {
        const results = $("#newsResults");
        if (results) {
          renderNewsResults();
          updateNewsMeta();
        }
      } else if (state.route.name === "home" && !opts.noHomeRefresh) {
        const hasFocus = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
        if (!hasFocus && !modalRoot.classList.contains("open")) renderRoute({ preserveScroll: true });
      }
    }
  }

  /* ============================================================
     Components
     ============================================================ */

  function newsCard(item, variant) {
    const kind = variant || "default";
    const saved = S.isNewsBookmarked(item.id, state.user?.id);
    const artMark = String(item.source || "K").trim().charAt(0).toUpperCase();
    const classes = ["news-card"];
    if (kind === "feature") classes.push("news-card--feature");
    if (kind === "compact") classes.push("news-card--compact");
    return `
      <article class="${classes.join(" ")}" data-article="${esc(item.id)}" tabindex="0" role="link" aria-label="${esc(item.title)}" ${newsArt(item)}>
        <div class="news-card__art">
          <span class="news-card__art-label">${icon(categoryIcon(item.category))} ${esc(newsCatName(item.category))}</span>
          <span class="news-card__art-mark" aria-hidden="true">${esc(artMark)}</span>
        </div>
        <div class="news-card__body">
          <div class="news-meta">
            <span class="news-source">${esc(item.source)}</span>
            <span class="dot"></span>
            <span>${esc(shortDate(item.date))}</span>
            <span class="dot"></span>
            <span>${esc(readingTime(item.readTime))}</span>
          </div>
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.excerpt)}</p>
          <div class="news-card__foot">
            <span class="news-read">Читать ${icon("i-arrow-up-right")}</span>
            <button class="news-save${saved ? " saved" : ""}" type="button" data-action="save-news" data-id="${esc(item.id)}" aria-label="${saved ? "Убрать из сохранённых" : "Сохранить новость"}" aria-pressed="${saved}">
              ${icon("i-bookmark")}
            </button>
          </div>
        </div>
      </article>`;
  }

  function threadRow(thread) {
    const author = profileOf(thread.authorId);
    const cat = catMap.get(thread.category) || { name: thread.category, icon: "i-message" };
    const solved = thread.solved
      ? `<span class="solved-badge">${icon("i-check-circle")} решено</span>`
      : "";
    return `
      <a class="thread-row" href="#/thread/${encodeURIComponent(thread.id)}">
        <span class="thread-row__avatar">${avatar(author, "avatar--sm")}</span>
        <span class="thread-row__main">
          <span class="thread-row__title">
            ${thread.pinned ? icon("i-pin", "icon--muted") : ""}
            ${thread.locked ? icon("i-lock", "icon--muted") : ""}
            ${esc(thread.title)}
            ${solved}
          </span>
          <span class="thread-row__meta">
            <span class="cat">${esc(cat.name)}</span>
            <span class="dot"></span>
            <span>${esc(author?.name || "участник")}</span>
            <span class="dot"></span>
            <span>${relativeTime(thread.createdAt)}</span>
          </span>
          <span class="thread-row__tags">
            ${thread.tags.slice(0, 3).map((tag) => `<span class="tag">#${esc(tag)}</span>`).join("")}
          </span>
        </span>
        <span class="thread-row__stats">
          <span class="thread-stat"><b>${num(thread.replies.length)}</b><span>${plural(thread.replies.length, ["ответ", "ответа", "ответов"])}</span></span>
          <span class="thread-stat"><b>${num(thread.views)}</b><span>просмотров</span></span>
        </span>
      </a>`;
  }

  function distroCard(distro) {
    const dots = Array.from({ length: 5 }, (_, index) => `<i class="${index < distro.difficulty ? "on" : ""}"></i>`).join("");
    return `
      <article class="distro-card spotlight" style="--dh:${distro.hue}" data-distro="${esc(distro.id)}" tabindex="0" role="button" aria-label="${esc(distro.name)} — подробнее">
        <div class="distro-card__top">
          <span class="distro-logo">${esc(distro.logo)}</span>
          <span class="distro-diff" title="Сложность ${distro.difficulty} из 5">${dots}</span>
        </div>
        <h3 class="distro-card__name">${esc(distro.name)}</h3>
        <p class="distro-card__tag">${esc(distro.tagline)}</p>
        <div class="distro-card__facts">
          <span class="tag">${esc(distro.model)}</span>
          <span class="tag">${esc(distro.pkg)}</span>
        </div>
        <span class="distro-card__arrow">${icon("i-arrow-up-right")}</span>
      </article>`;
  }

  function tickerMarkup() {
    const items = state.news.slice(0, 7).map((item) =>
      `<button class="ticker__item" type="button" data-article="${esc(item.id)}"><b>${esc(item.source)}</b>${esc(item.title)}</button>`
    ).join("");
    return `
      <div class="ticker" aria-label="Последние новости">
        <div class="ticker__track">
          <div class="ticker__group">${items}</div>
          <div class="ticker__group" aria-hidden="true">${items}</div>
        </div>
      </div>`;
  }

  function topContributors() {
    const scores = new Map();
    S.threads().forEach((thread) => {
      scores.set(thread.authorId, (scores.get(thread.authorId) || 0) + 4 + thread.likedBy.length);
      thread.replies.forEach((reply) => {
        scores.set(reply.authorId, (scores.get(reply.authorId) || 0) + 2 + (reply.likedBy?.length || 0));
      });
    });
    return [...scores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id, score]) => ({ profile: profileOf(id), score }))
      .filter((item) => item.profile);
  }

  /* ============================================================
     Chrome
     ============================================================ */

  function renderAuthAreas() {
    const authArea = $("#authArea");
    const mobileAuth = $("#mobileAuthArea");
    if (!authArea || !mobileAuth) return;
    if (state.user) {
      authArea.innerHTML = `
        <a class="user-chip" href="#/profile" title="Мой профиль">
          ${avatar(state.user, "avatar--sm")}
          <span class="user-chip__name">${esc(state.user.name)}</span>
        </a>
        <button class="icon-btn" type="button" data-action="logout" aria-label="Выйти" title="Выйти">${icon("i-log-out")}</button>`;
      mobileAuth.innerHTML = `
        <a class="btn btn--primary btn--block" href="#/profile" data-close-menu>${avatar(state.user, "avatar--sm")} ${esc(state.user.name)}</a>
        <button class="btn btn--ghost btn--block" type="button" data-action="logout">${icon("i-log-out")} Выйти</button>
        <button class="btn btn--ghost btn--block btn--sm" type="button" data-action="open-theme">${icon("i-moon")} Тема: ${esc(themeName(document.documentElement.dataset.theme))}</button>`;
    } else {
      authArea.innerHTML = `
        <button class="btn btn--ghost btn--sm" type="button" data-open-auth="login">Войти</button>
        <button class="btn btn--primary btn--sm" type="button" data-open-auth="register">Регистрация</button>`;
      mobileAuth.innerHTML = `
        <button class="btn btn--primary btn--block" type="button" data-open-auth="register">Создать аккаунт</button>
        <button class="btn btn--ghost btn--block" type="button" data-open-auth="login">У меня уже есть аккаунт</button>
        <button class="btn btn--ghost btn--block btn--sm" type="button" data-action="open-theme">${icon("i-moon")} Тема: ${esc(themeName(document.documentElement.dataset.theme))}</button>`;
    }
  }

  function updateNav() {
    const active = state.route.name === "thread" ? "forum" : state.route.name;
    $$("[data-nav]").forEach((link) => {
      link.classList.toggle("active", link.dataset.nav === active);
    });
  }

  function updateChrome() {
    renderAuthAreas();
    updateNav();
    const year = $("#year");
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function setTitle(title) {
    document.title = title ? `${title} — moon` : "moon — сообщество Linux";
  }

  function pageWrap(inner) {
    return `<div class="page page-enter"><div class="container">${inner}</div></div>`;
  }

  function sectionHead(index, title, sub, linkHref, linkText) {
    return `
      <div class="section-head">
        <div class="section-head__left">
          <span class="section-index">${esc(index)}</span>
          <h2 class="section-title">${title}</h2>
          ${sub ? `<p class="section-sub">${esc(sub)}</p>` : ""}
        </div>
        ${linkHref ? `<a class="section-link" href="${linkHref}">${esc(linkText)} ${icon("i-arrow")}</a>` : ""}
      </div>`;
  }

  /* ============================================================
     Home
     ============================================================ */

  function renderHome() {
    const stats = S.stats();
    const latest = S.listThreads({ sort: "new" }).slice(0, 6);
    const curated = state.news.filter((item) => item.curated).sort((a, b) => new Date(b.date) - new Date(a.date));
    const top = (curated.length >= 3 ? curated : state.news).slice(0, 3);
    const feature = top[0];
    const side = top.slice(1, 3);
    const contributors = topContributors();
    const online = [state.user, ...contributors.map((c) => c.profile)].filter(Boolean).slice(0, 5);

    return `
    <div class="page-enter">
      <section class="hero">
        <div class="hero__inner">
          <div class="hero__copy">
            <span class="hero-eyebrow"><i class="live-dot"></i> ${stats.members ? `<b>${num(stats.members)}</b> ${plural(stats.members, ["участник", "участника", "участников"])}` : "сообщество открыто"} · Linux без снобизма</span>
            <h1 class="hero-title">
              <span class="line">Linux.</span>
              <span class="line line--accent">Твои правила.</span>
              <span class="line line--small">Форум, новости и люди, которые живут в терминале</span>
            </h1>
            <p class="hero-sub">
              Здесь обсуждают дистрибутивы, ломают и чинят системы, делятся райсами и следят за обновлениями ядра.
              Без «поставь Ubuntu и не парься». <b>С уважением к выбору каждого.</b>
            </p>
            <div class="hero-actions">
              ${stats.threads
                ? `<a class="btn btn--primary btn--lg" href="#/forum">${icon("i-message")} Войти в сообщество</a>`
                : `<button class="btn btn--primary btn--lg" type="button" data-action="open-composer">${icon("i-plus")} Создать первую тему</button>`}
              <a class="btn btn--ghost btn--lg" href="#/news">${icon("i-newspaper")} Смотреть новости</a>
            </div>
            <p class="hero-note">${icon("i-shield")} Регистрация за 20 секунд · без спама и слежки</p>
            <div class="hero-stats">
              <div class="hero-stat"><strong>${num(stats.members)}${stats.members ? "<span>+</span>" : ""}</strong><small>${plural(stats.members, ["участник", "участника", "участников"])}</small></div>
              <div class="hero-stat"><strong>${num(seed.distros.length)}</strong><small>${plural(seed.distros.length, ["дистрибутив", "дистрибутива", "дистрибутивов"])}</small></div>
              <div class="hero-stat"><strong>${num(state.news.length)}</strong><small>${plural(state.news.length, ["новость", "новости", "новостей"])}</small></div>
            </div>
          </div>

          <div class="hero-stage" id="heroStage">
            <div class="stage-rings" aria-hidden="true">
              <span class="stage-ring"></span>
              <span class="stage-ring"></span>
              <span class="stage-ring"></span>
            </div>
            <div class="orb-wrap">
              <div class="orb" aria-hidden="true">
                <div class="orb__liquid"><span></span><span></span><span></span></div>
                <div class="orb-shine"></div>
              </div>
              <div class="orb-label">
                <span>community</span>
                <b>moon</b>
                <span class="orb-cross"></span>
                <span>linux people</span>
              </div>
            </div>
            <div class="chip-float chip-float--1">${icon("i-cpu")} kernel 7.4-rc4</div>
            <div class="chip-float chip-float--2">${icon("i-monitor")} wayland · 100%</div>
            <div class="chip-float chip-float--3">${icon("i-users")} ${stats.members ? `${num(stats.members)} в клубе` : "стань первым"}</div>
            <div class="terminal" aria-hidden="true">
              <div class="terminal__bar">
                <span class="terminal__dot"></span><span class="terminal__dot"></span><span class="terminal__dot"></span>
                <span class="terminal__title">zsh — moon.community</span>
              </div>
              <div class="terminal__body">
                <div><span class="p1">${state.user ? esc(state.user.name) : "guest"}</span><span class="dim">@</span><span class="p2">moon</span> <span class="dim">~</span> <span class="cmd">neofetch</span></div>
                <div><span class="p3">OS</span> <span class="dim">·······</span> moon</div>
                <div><span class="p3">Kernel</span> <span class="dim">···</span> 7.4.0-rc4</div>
                <div><span class="p3">Shell</span> <span class="dim">····</span> zsh 5.9</div>
                <div><span class="p3">DE</span> <span class="dim">·······</span> Liquid Glass</div>
                <div><span class="p3">Members</span> <span class="dim">··</span> ${stats.members ? num(stats.members) : "open"}</div>
                <div><span class="p1">➜</span> <span class="cmd">join --now</span><span class="terminal__cursor"></span></div>
              </div>
            </div>
          </div>
        </div>
        <div class="hero-scroll"><i></i> scroll to explore</div>
      </section>

      ${tickerMarkup()}

      <div class="container">
        <section class="section">
          ${sectionHead("/ 01", "Свежие <em>обновления</em>", "Ядро, дистрибутивы и рабочие столы. Кураторская подборка + автоматическая лента из RSS.", "#/news", "Все новости")}
          <div class="news-board" id="homeNews">
            ${feature ? newsCard(feature, "feature") : ""}
            <div class="news-side">
              ${side.map((item) => newsCard(item, "compact")).join("")}
              <div class="panel panel--pad" style="display:flex;align-items:center;justify-content:space-between;gap:15px">
                <div>
                  <span class="eyebrow eyebrow--accent">live feed</span>
                  <p style="font-size:12px;color:var(--muted);margin-top:5px">Лента обновляется автоматически через GitHub Actions.</p>
                </div>
                <a class="icon-btn" href="#/news" aria-label="Открыть новости">${icon("i-arrow-up-right")}</a>
              </div>
            </div>
          </div>
        </section>

        <section class="section section--tight">
          ${sectionHead("/ 02", "Выбери свой <em>ритм</em>", "Rolling, LTS или декларативная система. Здесь нет «лучшего» дистрибутива — есть подходящий вам.", "#/distros", "Все дистрибутивы")}
          <div class="distro-rail">
            ${seed.distros.slice(0, 4).map(distroCard).join("")}
          </div>
        </section>

        <section class="section">
          ${sectionHead("/ 03", "Сейчас <em>обсуждают</em>", "Живые темы, вопросы и решения. Подключайтесь — здесь отвечают по делу.", "#/forum", "Весь форум")}
          <div class="forum-board">
            <div class="thread-list">
              ${latest.length ? latest.map(threadRow).join("") : `
                <div class="empty-state" style="padding:44px 24px">
                  ${icon("i-message")}
                  <h3>Пока здесь тихо</h3>
                  <p>Форум только открылся. Создайте первую тему — вопрос, наблюдение или рассказ о своём рабочем столе.</p>
                  <button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать первую тему</button>
                </div>`}
            </div>
            <aside class="forum-aside">
              <div class="panel aside-card">
                <div class="aside-card__title">В клубе ${icon("i-users")}</div>
                ${online.length ? `
                  <div class="online-avatars">
                    ${online.map((profile) => avatar(profile, "avatar--sm")).join("")}
                    ${stats.members > online.length ? `<span class="avatar avatar--sm" style="--hue:80">+${num(stats.members - online.length)}</span>` : ""}
                  </div>` : `<p class="aside-note" style="margin-bottom:13px">Пока нет активности. Создайте первую тему — и здесь появятся лица.</p>`}
                <div class="pulse-row"><span><i class="dot"></i> Участников</span><b>${num(stats.members)}</b></div>
                <div class="pulse-row"><span><i class="dot"></i> Тем в клубе</span><b>${num(stats.threads)}</b></div>
                <div class="pulse-row"><span><i class="dot"></i> Ответов</span><b>${num(stats.replies)}</b></div>
                <div class="pulse-row"><span><i class="dot"></i> Новостей в ленте</span><b>${num(state.news.length)}</b></div>
              </div>
              <div class="panel aside-card">
                <div class="aside-card__title">Топ участников ${icon("i-award")}</div>
                ${contributors.length ? contributors.slice(0, 3).map((item) => `
                  <div class="pulse-row">
                    <span style="color:var(--ink-soft)">${avatar(item.profile, "avatar--sm")} ${esc(item.profile.name)}</span>
                    <b>${num(item.score)}</b>
                  </div>`).join("") : `<p class="aside-note">Рейтинг появится, когда в клубе начнут отвечать. Первый ответ — ваш.</p>`}
              </div>
              <div class="panel aside-card aside-card--cta">
                <h3>Правила простые</h3>
                <p>Уважай выбор дистрибутива, аргументируй и помогай новичкам. Всё остальное — по желанию.</p>
                <button class="btn btn--dark btn--block btn--sm" type="button" data-open-rules">${icon("i-shield")} Кодекс клуба</button>
              </div>
            </aside>
          </div>
        </section>
      </div>

      <section class="section">
        <div class="container">
          <div class="panel panel--pad" style="position:relative;overflow:hidden;text-align:center;padding-block:clamp(42px,7vw,82px)">
            <div style="position:absolute;inset:-40%;background:radial-gradient(circle at 50% 50%,rgba(194,255,94,.13),transparent 55%);pointer-events:none"></div>
            <div style="position:relative;display:grid;justify-items:center;gap:18px">
              <span class="eyebrow eyebrow--accent">open community · open source</span>
              <h2 class="section-title" style="max-width:16ch">Зайди на <em>огонёк</em></h2>
              <p class="section-sub" style="max-width:48ch;text-align:center">Зарегистрируйся, создай первую тему или просто читай. Здесь рады всем — от первого дня в Linux до двадцатого года в ядре.</p>
              <div class="hero-actions" style="justify-content:center;margin-top:4px">
                ${state.user
                  ? `<a class="btn btn--primary btn--lg" href="#/forum/new">${icon("i-plus")} Создать тему</a><a class="btn btn--ghost btn--lg" href="#/profile">${icon("i-user")} Мой профиль</a>`
                  : `<button class="btn btn--primary btn--lg" type="button" data-open-auth="register">${icon("i-sparkles")} Создать аккаунт</button><a class="btn btn--ghost btn--lg" href="#/forum">${icon("i-message")} Сначала посмотреть</a>`}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>`;
  }

  /* ============================================================
     News page
     ============================================================ */

  function filteredNews() {
    const filter = state.newsFilter;
    let list = state.news.slice();
    if (filter.cat !== "all") list = list.filter((item) => item.category === filter.cat);
    if (filter.q.trim()) {
      const query = filter.q.trim().toLowerCase();
      list = list.filter((item) =>
        `${item.title} ${item.excerpt} ${item.source} ${item.tags.join(" ")}`.toLowerCase().includes(query)
      );
    }
    if (filter.sort === "old") list.sort((a, b) => new Date(a.date) - new Date(b.date));
    else list.sort((a, b) => new Date(b.date) - new Date(a.date));
    return list;
  }

  function newsCategoryCounts() {
    const counts = { all: state.news.length };
    state.news.forEach((item) => { counts[item.category] = (counts[item.category] || 0) + 1; });
    return counts;
  }

  function renderNewsResults() {
    const container = $("#newsResults");
    if (!container) return;
    const list = filteredNews();
    const count = $("#newsCount");
    if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["материал", "материала", "материалов"])}`;
    container.innerHTML = list.length
      ? list.map((item) => newsCard(item)).join("")
      : `<div class="empty-state" style="grid-column:1/-1">${icon("i-search")}<h3>Ничего не нашлось</h3><p>Попробуйте другой запрос или сбросьте фильтр.</p><button class="btn btn--ghost btn--sm" type="button" data-action="reset-news-filter">Сбросить фильтр</button></div>`;
    $$("[data-news-cat]").forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.newsCat === state.newsFilter.cat);
    });
  }

  function updateNewsMeta() {
    const updated = $("#newsUpdated");
    if (!updated) return;
    const stamp = state.newsUpdatedAt ? relativeTime(state.newsUpdatedAt) : "недавно";
    updated.textContent = state.newsLive ? `лента обновлена ${stamp}` : `офлайн-набор · ${stamp}`;
  }

  function renderNewsPage() {
    const counts = newsCategoryCounts();
    return pageWrap(`
      <div class="news-hero">
        <div>
          <span class="eyebrow eyebrow--accent">Linux newsroom</span>
          <h1>Все новости<br><em>о Linux</em></h1>
          <p class="section-sub" style="margin-top:16px">Релизы дистрибутивов, ядро, KDE и GNOME, безопасность и железо. Кураторская подборка и автоматическая лента из открытых RSS.</p>
        </div>
        <div class="news-hero__aside">
          <span class="news-live"><i class="live-dot"></i> ${state.newsLive ? "live feed" : "offline set"}</span>
          <span class="news-updated" id="newsUpdated">${state.newsLive ? `лента обновлена ${relativeTime(state.newsUpdatedAt)}` : "офлайн-набор"}</span>
          <button class="btn btn--ghost btn--sm" type="button" data-action="refresh-news">${icon("i-refresh")} Обновить</button>
        </div>
      </div>

      <div class="news-controls">
        <div class="filter-row" role="group" aria-label="Категории новостей">
          ${seed.newsCategories.map((cat) => `
            <button class="filter-chip${state.newsFilter.cat === cat.id ? " active" : ""}" type="button" data-news-cat="${cat.id}">
              ${esc(cat.name)} <span class="filter-count">${counts[cat.id] || 0}</span>
            </button>`).join("")}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label class="news-search">
            ${icon("i-search")}
            <input id="newsSearch" type="search" placeholder="Поиск по новостям…" value="${esc(state.newsFilter.q)}" autocomplete="off">
          </label>
          <span class="select-wrap">
            <select id="newsSort" aria-label="Сортировка новостей">
              <option value="new"${state.newsFilter.sort === "new" ? " selected" : ""}>Сначала новые</option>
              <option value="old"${state.newsFilter.sort === "old" ? " selected" : ""}>Сначала старые</option>
            </select>
            ${icon("i-chevron-down")}
          </span>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:16px">
        <span class="distro-count" id="newsCount">${num(filteredNews().length)} ${plural(filteredNews().length, ["материал", "материала", "материалов"])}</span>
        <span class="eyebrow eyebrow--plain" style="font-size:8px">rss · phoronix · kde · fedora · ubuntu · nixos · debian</span>
      </div>
      <div class="news-list" id="newsResults">
        ${filteredNews().map((item) => newsCard(item)).join("")}
      </div>
      <div class="news-load">
        <button class="btn btn--ghost" type="button" data-action="refresh-news">${icon("i-refresh")} Проверить обновления</button>
      </div>
    `);
  }

  /* ============================================================
     Forum page
     ============================================================ */

  function forumCounts() {
    const counts = { all: S.threads().length };
    S.threads().forEach((t) => { counts[t.category] = (counts[t.category] || 0) + 1; });
    return counts;
  }

  function forumQuery() {
    return { category: state.forum.cat, search: state.forum.q, sort: state.forum.sort };
  }

  function renderForumResults() {
    const list = S.listThreads(forumQuery());
    const container = $("#forumResults");
    if (!container) return;
    container.innerHTML = list.length
      ? list.map(threadRow).join("")
      : `<div class="empty-state">${icon("i-search")}<h3>Здесь пока тихо</h3><p>Ни одной темы по этому фильтру. Попробуйте другой раздел или создайте первую.</p><button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button></div>`;
    const count = $("#forumCount");
    if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["тема", "темы", "тем"])}`;
    $$("[data-forum-cat]").forEach((chip) => {
      const id = chip.dataset.forumCat;
      const span = chip.querySelector("b");
      if (span) span.textContent = forumCounts()[id] || 0;
      chip.classList.toggle("active", id === state.forum.cat);
    });
  }

  function renderForumPage() {
    const counts = forumCounts();
    const visible = S.listThreads(forumQuery());
    const contributors = topContributors();
    return pageWrap(`
      <div class="page-hero">
        <div class="page-hero__row">
          <div>
            <span class="eyebrow eyebrow--accent">community / forum</span>
            <h1>Форум <em>клуба</em></h1>
            <p>Дистрибутивы, помощь, райсы и разговоры. Здесь можно спросить новичком и ответить экспертом — без рейтинга токсичности.</p>
          </div>
          <button class="btn btn--primary" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button>
        </div>
      </div>

      <div class="forum-toolbar">
        <div class="forum-cats" role="group" aria-label="Разделы форума">
          <button class="forum-cat${state.forum.cat === "all" ? " active" : ""}" type="button" data-forum-cat="all">Все <b>${counts.all || 0}</b></button>
          ${seed.categories.map((cat) => `
            <button class="forum-cat${state.forum.cat === cat.id ? " active" : ""}" type="button" data-forum-cat="${cat.id}">
              ${esc(cat.name)} <b>${counts[cat.id] || 0}</b>
            </button>`).join("")}
        </div>
        <div class="forum-tools">
          <label class="forum-search">
            ${icon("i-search")}
            <input id="forumSearch" type="search" placeholder="Найти тему…" value="${esc(state.forum.q)}" autocomplete="off">
          </label>
          <span class="select-wrap">
            <select id="forumSort" aria-label="Сортировка тем">
              <option value="new"${state.forum.sort === "new" ? " selected" : ""}>Новые</option>
              <option value="popular"${state.forum.sort === "popular" ? " selected" : ""}>Популярные</option>
              <option value="discussed"${state.forum.sort === "discussed" ? " selected" : ""}>Обсуждаемые</option>
            </select>
            ${icon("i-chevron-down")}
          </span>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <span class="distro-count" id="forumCount">${num(visible.length)} ${plural(visible.length, ["тема", "темы", "тем"])}</span>
        <span class="eyebrow eyebrow--plain" style="font-size:8px">${state.user ? "вы в клубе" : "читайте без регистрации"}</span>
      </div>

      <div class="forum-board">
        <div class="thread-list" id="forumResults">
          ${visible.map(threadRow).join("")}
        </div>
        <aside class="forum-aside">
          <div class="panel aside-card">
            <div class="aside-card__title">Разделы ${icon("i-grid")}</div>
            ${seed.categories.map((cat) => `
              <button class="pulse-row" type="button" data-forum-cat="${cat.id}" style="width:100%;text-align:left;color:inherit">
                <span>${icon(cat.icon)} ${esc(cat.name)}</span><b>${counts[cat.id] || 0}</b>
              </button>`).join("")}
          </div>
          <div class="panel aside-card">
            <div class="aside-card__title">Активные участники ${icon("i-award")}</div>
            ${contributors.length ? contributors.map((item) => `
              <div class="pulse-row">
                <span style="color:var(--ink-soft)">${avatar(item.profile, "avatar--sm")} ${esc(item.profile.name)}</span>
                <b>${num(item.score)}</b>
              </div>`).join("") : `<p class="aside-note">Пока нет активности. Создайте тему или ответьте — и рейтинг начнёт складываться из реальных сообщений.</p>`}
          </div>
          <div class="panel aside-card aside-card--cta">
            <h3>Есть вопрос?</h3>
            <p>Опишите систему, что делали и что получили. Чем больше деталей — тем быстрее ответ.</p>
            <button class="btn btn--primary btn--block btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Новая тема</button>
          </div>
        </aside>
      </div>
    `);
  }

  /* ============================================================
     Thread detail
     ============================================================ */

  function renderThreadPage(threadId) {
    const thread = S.getThread(threadId);
    if (!thread) return renderNotFound();
    const author = profileOf(thread.authorId);
    const cat = catMap.get(thread.category) || { name: thread.category, icon: "i-message" };
    const user = state.user;
    const liked = Boolean(user && thread.likedBy.includes(user.id));
    const saved = Boolean(user && S.isBookmarked(thread.id, user.id));
    const canSolve = Boolean(user && (user.id === thread.authorId || S.canModerate(user)));
    const related = S.threads()
      .filter((t) => t.id !== thread.id && t.category === thread.category)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 3);
    const isMod = S.canModerate(user);
    const authorIsMe = Boolean(user && user.id === thread.authorId);
    const authorTag = authorIsMe ? "a" : "span";
    const authorAttrs = authorIsMe ? 'class="author" href="#/profile"' : 'class="author"';

    return pageWrap(`
      <div class="breadcrumbs">
        <a href="#/home">moon</a> ${icon("i-chevron-right")}
        <a href="#/forum">Форум</a> ${icon("i-chevron-right")}
        <a href="#/forum?cat=${esc(thread.category)}">${esc(cat.name)}</a> ${icon("i-chevron-right")}
        <span>${esc(thread.title.slice(0, 42))}${thread.title.length > 42 ? "…" : ""}</span>
      </div>

      <div class="thread-layout">
        <div>
          <article class="panel thread-detail">
            <div class="thread-detail__head">
              <div class="thread-detail__badges">
                <span class="tag tag--accent">${icon(cat.icon)} ${esc(cat.name)}</span>
                ${thread.pinned ? `<span class="tag">${icon("i-pin")} закреплено</span>` : ""}
                ${thread.locked ? `<span class="tag">${icon("i-lock")} закрыто</span>` : ""}
                ${thread.solved ? `<span class="tag tag--accent">${icon("i-check-circle")} решено</span>` : ""}
              </div>
              <h1>${esc(thread.title)}</h1>
              <div class="thread-detail__sub">
                <${authorTag} ${authorAttrs}>
                  ${avatar(author, "avatar--sm")} ${esc(author?.name || "участник")} ${roleBadge(author?.role)}
                </${authorTag}>
                <span class="dot"></span>
                <span>${fullDate(thread.createdAt)}</span>
                <span class="dot"></span>
                <span>${icon("i-eye")} ${num(thread.views)}</span>
                <span class="dot"></span>
                <span>${icon("i-message")} ${num(thread.replies.length)}</span>
              </div>
            </div>

            <div class="thread-body">${renderMarkdown(thread.body)}</div>

            <div class="thread-tags">
              ${thread.tags.map((tag) => `<a class="tag" href="#/forum?q=${encodeURIComponent(tag)}">#${esc(tag)}</a>`).join("")}
            </div>

            <div class="thread-actions">
              <button class="action-btn${liked ? " liked" : ""}" type="button" data-action="like-thread" data-id="${esc(thread.id)}" aria-pressed="${liked}">
                ${icon("i-heart")} <span class="js-like-count">${num(thread.likedBy.length)}</span>
              </button>
              <button class="action-btn${saved ? " saved" : ""}" type="button" data-action="save-thread" data-id="${esc(thread.id)}" aria-pressed="${saved}">
                ${icon("i-bookmark")} <span>${saved ? "В избранном" : "Сохранить"}</span>
              </button>
              <button class="action-btn" type="button" data-action="copy-link" data-id="${esc(thread.id)}">
                ${icon("i-copy")} Поделиться
              </button>
              <span class="spacer"></span>
              ${isMod ? `
                <button class="action-btn" type="button" data-action="pin-thread" data-id="${esc(thread.id)}">${icon("i-pin")} ${thread.pinned ? "Открепить" : "Закрепить"}</button>
                <button class="action-btn" type="button" data-action="lock-thread" data-id="${esc(thread.id)}">${icon("i-lock")} ${thread.locked ? "Открыть" : "Закрыть"}</button>
                <button class="action-btn" type="button" data-action="delete-thread" data-id="${esc(thread.id)}">${icon("i-trash")}</button>` : ""}
            </div>
          </article>

          <div class="replies-head" id="replies">
            <h2>Ответы <span style="color:var(--muted-2)">/ ${num(thread.replies.length)}</span></h2>
            <span>${thread.locked ? "тема закрыта" : "присоединяйтесь к обсуждению"}</span>
          </div>

          <div class="thread-replies">
            ${thread.replies.length ? thread.replies.map((reply) => renderReply(thread, reply, canSolve)).join("") : `
              <div class="empty-state" style="margin-bottom:8px">
                ${icon("i-message")}
                <h3>Пока никто не ответил</h3>
                <p>Будьте первым, кто поможет или задаст уточняющий вопрос.</p>
              </div>`}
          </div>

          ${renderReplyComposer(thread)}
        </div>

        <aside class="thread-side">
          <div class="panel author-card">
            <div class="author-card__top">
              ${avatar(author, "avatar--lg")}
              <div>
                <div class="author-card__name">${esc(author?.name || "участник")}</div>
                <div class="author-card__role">${roleLabel(author?.role)} · ${esc(author?.distro || "Linux")}</div>
              </div>
            </div>
            <p class="author-card__bio">${esc(author?.bio || "Участник moon.")}</p>
            <div class="author-card__stats">
              <div class="author-card__stat"><b>${num(S.userStats(author?.id).threads)}</b><span>тем</span></div>
              <div class="author-card__stat"><b>${num(S.userStats(author?.id).replies)}</b><span>ответов</span></div>
            </div>
          </div>
          <div class="panel aside-card">
            <div class="aside-card__title">Похожие темы ${icon("i-layers")}</div>
            ${related.length ? related.map((item) => `
              <a class="pulse-row" href="#/thread/${encodeURIComponent(item.id)}" style="color:var(--ink-soft)">
                <span style="display:block;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.title)}</span>
                ${icon("i-chevron-right")}
              </a>`).join("") : `<p class="aside-note">В этом разделе пока нет других тем.</p>`}
          </div>
          <div class="panel aside-card aside-card--cta">
            <h3>Помогите клубу</h3>
            <p>Ответьте на вопрос, который знаете. Даже короткий совет экономит кому-то вечер.</p>
            <a class="btn btn--ghost btn--block btn--sm" href="#/forum">${icon("i-message")} Все темы</a>
          </div>
        </aside>
      </div>
    `);
  }

  function renderReply(thread, reply, canSolve) {
    const author = profileOf(reply.authorId);
    const liked = Boolean(state.user && reply.likedBy?.includes(state.user.id));
    const solution = reply.solution;
    return `
      <article class="reply" id="reply-${esc(reply.id)}">
        <div>${avatar(author, "avatar--sm")}</div>
        <div>
          <div class="reply__head">
            <span class="reply__author">${esc(author?.name || "участник")}</span>
            ${author?.role !== "member" ? `<span class="reply__role">${roleLabel(author?.role)}</span>` : ""}
            <span class="reply__time">${relativeTime(reply.createdAt)}</span>
            ${solution ? `<span class="reply-solution">${icon("i-check-circle")} решение</span>` : ""}
          </div>
          <div class="reply__body">${renderMarkdown(reply.body)}</div>
          <div class="reply__foot">
            <button class="reply-like${liked ? " liked" : ""}" type="button" data-action="like-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}" aria-pressed="${liked}">
              ${icon("i-heart")} <span class="js-reply-like">${num(reply.likedBy?.length || 0)}</span>
            </button>
            ${canSolve ? `<button class="reply-like" type="button" data-action="solve-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">${icon("i-check-circle")} ${solution ? "снять решение" : "отметить решением"}</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function renderReplyComposer(thread) {
    if (!state.user) {
      return `
        <div class="panel reply-composer">
          <div class="empty-state" style="padding:22px;border:0;background:none">
            ${icon("i-user")}
            <h3>Хотите ответить?</h3>
            <p>Войдите или создайте аккаунт — это займёт меньше минуты.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
              <button class="btn btn--primary btn--sm" type="button" data-open-auth="login">Войти</button>
              <button class="btn btn--ghost btn--sm" type="button" data-open-auth="register">Регистрация</button>
            </div>
          </div>
        </div>`;
    }
    if (thread.locked) {
      return `<div class="panel reply-composer"><p class="aside-note" style="text-align:center;padding:10px">${icon("i-lock")} Тема закрыта. Новые ответы не принимаются.</p></div>`;
    }
    return `
      <form class="panel reply-composer" id="replyForm" data-thread="${esc(thread.id)}">
        <div class="reply-composer__head">${avatar(state.user, "avatar--sm")} Отвечаете как <b style="color:var(--ink-soft)">${esc(state.user.name)}</b></div>
        <textarea name="body" id="replyBody" placeholder="Напишите ответ… Поддерживается Markdown: **жирный**, &#96;код&#96;, &#96;&#96;&#96;блок кода&#96;&#96;&#96;." aria-label="Текст ответа" required></textarea>
        <div class="reply-composer__foot">
          <span class="reply-composer__hint">Ctrl+Enter — отправить</span>
          <button class="btn btn--primary btn--sm" type="submit">${icon("i-send")} Ответить</button>
        </div>
      </form>`;
  }

  /* ============================================================
     Distros page
     ============================================================ */

  function distroFilters() {
    return [
      { id: "all", name: "Все" },
      { id: "beginner", name: "Новичкам" },
      { id: "balanced", name: "Баланс" },
      { id: "hard", name: "Хардкор" },
      { id: "rolling", name: "Rolling" },
      { id: "stable", name: "Стабильные" }
    ];
  }

  function filteredDistros() {
    const all = seed.distros.slice();
    switch (state.distroFilter) {
      case "beginner": return all.filter((d) => d.difficulty <= 2);
      case "balanced": return all.filter((d) => d.difficulty === 3);
      case "hard": return all.filter((d) => d.difficulty >= 4);
      case "rolling": return all.filter((d) => d.model.toLowerCase().includes("rolling"));
      case "stable": return all.filter((d) => !d.model.toLowerCase().includes("rolling"));
      default: return all;
    }
  }

  function renderDistrosPage() {
    const filters = distroFilters();
    const list = filteredDistros();
    return pageWrap(`
      <div class="distros-hero">
        <div>
          <span class="eyebrow eyebrow--accent">distro atlas / 09</span>
          <h1>Найди свой <em>дистрибутив</em></h1>
        </div>
        <p>Каталог без религии и холивара: сложность, модель обновлений, пакетный менеджер и кому это реально подходит.</p>
      </div>
      <div class="distro-toolbar">
        <div class="filter-row">
          ${filters.map((filter) => `
            <button class="filter-chip${state.distroFilter === filter.id ? " active" : ""}" type="button" data-distro-filter="${filter.id}">${esc(filter.name)}</button>`).join("")}
        </div>
        <span class="distro-count">${num(list.length)} ${plural(list.length, ["система", "системы", "систем"])}</span>
      </div>
      <div class="distro-grid" id="distroGrid">
        ${list.map(distroCard).join("")}
      </div>
      <div class="panel panel--pad" style="margin-top:20px;display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap">
        <div>
          <span class="eyebrow eyebrow--accent">не нашли свой?</span>
          <p style="color:var(--muted);font-size:13px;margin-top:6px">Расскажите о любимой системе в форуме — добавим в каталог.</p>
        </div>
        <a class="btn btn--ghost btn--sm" href="#/forum?cat=distros">${icon("i-message")} Обсудить дистрибутивы</a>
      </div>
    `);
  }

  /* ============================================================
     Profile
     ============================================================ */

  function profileTabCounts(user) {
    const ids = S.savedThreadIds(user.id);
    const replies = S.threads().reduce(
      (sum, t) => sum + t.replies.filter((r) => r.authorId === user.id).length,
      0
    );
    return {
      threads: S.threads().filter((t) => t.authorId === user.id).length,
      replies,
      saved: ids.length,
      news: S.savedNewsIds(user.id).length
    };
  }

  function renderProfileContent(user) {
    const counts = profileTabCounts(user);
    if (state.profileTab === "replies") {
      const replies = [];
      S.threads().forEach((thread) => {
        thread.replies.forEach((reply) => {
          if (reply.authorId === user.id) replies.push({ thread, reply });
        });
      });
      replies.sort((a, b) => new Date(b.reply.createdAt) - new Date(a.reply.createdAt));
      if (!replies.length) return emptyProfile("Вы ещё не отвечали", "Найдите тему, где можете помочь — это лучший способ начать.");
      return `<div class="profile-list">${replies.map(({ thread, reply }) => `
        <a class="thread-row" href="#/thread/${encodeURIComponent(thread.id)}?reply=${encodeURIComponent(reply.id)}" style="grid-template-columns:minmax(0,1fr) auto">
          <span class="thread-row__main">
            <span class="thread-row__title">${esc(thread.title)}</span>
            <span class="thread-row__meta"><span>${relativeTime(reply.createdAt)}</span><span class="dot"></span><span>${esc(categoryName(thread.category))}</span></span>
            <span style="color:var(--muted);font-size:12px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:3px">${esc(reply.body.replace(/[*`#>]/g, ""))}</span>
          </span>
          <span class="thread-stat"><b>${num(reply.likedBy?.length || 0)}</b><span>лайков</span></span>
        </a>`).join("")}</div>`;
    }
    if (state.profileTab === "saved") {
      const ids = S.savedThreadIds(user.id);
      const list = S.listThreads({ savedIds: ids });
      if (!list.length) return emptyProfile("Пока пусто", "Сохраняйте темы кнопкой «Сохранить» — они появятся здесь.");
      return `<div class="profile-list">${list.map(threadRow).join("")}</div>`;
    }
    if (state.profileTab === "news") {
      const ids = S.savedNewsIds(user.id);
      const list = state.news.filter((item) => ids.includes(item.id));
      if (!list.length) return emptyProfile("Нет сохранённых новостей", "Нажмите на закладку в карточке новости, чтобы вернуться к ней позже.");
      return `<div class="profile-list">${list.map((item) => `
        <button class="thread-row" type="button" data-article="${esc(item.id)}" style="grid-template-columns:minmax(0,1fr) auto;width:100%;text-align:left">
          <span class="thread-row__main">
            <span class="thread-row__title">${esc(item.title)}</span>
            <span class="thread-row__meta"><span class="cat">${esc(item.source)}</span><span class="dot"></span><span>${shortDate(item.date)}</span><span class="dot"></span><span>${esc(newsCatName(item.category))}</span></span>
          </span>
          ${icon("i-arrow-up-right")}
        </button>`).join("")}</div>`;
    }
    const threads = S.listThreads({ authorId: user.id, sort: "new" });
    if (!threads.length) return emptyProfile("Вы ещё не создавали тем", "Создайте первую — вопрос, наблюдение или райс. Клуб ответит.");
    return `<div class="profile-list">${threads.map(threadRow).join("")}</div>`;
  }

  function emptyProfile(title, text) {
    return `<div class="empty-state">${icon("i-sparkles")}<h3>${esc(title)}</h3><p>${esc(text)}</p><button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button></div>`;
  }

  function renderProfilePage() {
    if (!state.user) {
      return pageWrap(`
        <div class="page-hero">
          <span class="eyebrow eyebrow--accent">account / local first</span>
          <h1>Твой <em>профиль</em></h1>
          <p>Аккаунт нужен, чтобы создавать темы, отвечать, сохранять и получать роль в сообществе.</p>
        </div>
        <div class="empty-state" style="margin-top:34px">
          ${icon("i-user")}
          <h3>Вы пока гость</h3>
          <p>Зарегистрируйтесь — это займёт меньше минуты. Данные аккаунта хранятся только в этом браузере.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
            <button class="btn btn--primary" type="button" data-open-auth="register">${icon("i-sparkles")} Создать аккаунт</button>
            <button class="btn btn--ghost" type="button" data-open-auth="login">Войти</button>
          </div>
        </div>
      `);
    }

    const user = state.user;
    const stats = S.userStats(user.id);
    const counts = profileTabCounts(user);
    const tabs = [
      { id: "threads", label: "Мои темы", count: counts.threads },
      { id: "replies", label: "Ответы", count: counts.replies },
      { id: "saved", label: "Сохранённое", count: counts.saved },
      { id: "news", label: "Новости", count: counts.news }
    ];
    return pageWrap(`
      <div class="profile-head">
        ${avatar(user, "avatar--xl")}
        <div>
          <div class="profile-name-row">
            <h1 class="profile-name">${esc(user.name)}</h1>
            ${roleBadge(user.role)}
          </div>
          <p class="profile-bio">${esc(user.bio || "Пока без био. Самое время рассказать о себе — хотя бы какой дистрибутив вы называете домом.")}</p>
          <div class="profile-meta">
            <span>${icon("i-disc")} ${esc(user.distro || "Linux")}</span>
            <span>${icon("i-calendar")} с ${new Date(user.joined).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</span>
            ${user.location ? `<span>${icon("i-globe")} ${esc(user.location)}</span>` : ""}
            <span>${icon("i-at")} ${esc(user.email || "")}</span>
          </div>
        </div>
        <div class="profile-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="edit-profile">${icon("i-edit")} Редактировать</button>
          <button class="btn btn--dark btn--sm" type="button" data-action="change-password">${icon("i-lock")} Пароль</button>
        </div>
      </div>

      <div class="profile-stats">
        <div class="profile-stat"><b>${num(stats.threads)}</b><span>тем создано</span></div>
        <div class="profile-stat"><b>${num(stats.replies)}</b><span>ответов</span></div>
        <div class="profile-stat"><b>${num(stats.likes)}</b><span>лайков на темах</span></div>
        <div class="profile-stat"><b>${num(stats.answers)}</b><span>решений</span></div>
      </div>

      <div class="profile-tabs" role="tablist">
        ${tabs.map((tab) => `
          <button class="profile-tab${state.profileTab === tab.id ? " active" : ""}" type="button" role="tab" data-profile-tab="${tab.id}" aria-selected="${state.profileTab === tab.id}">
            ${tab.label} <span style="color:var(--muted-2);font-family:var(--font-mono);font-size:8px">${tab.count}</span>
          </button>`).join("")}
      </div>
      <div id="profileContent">${renderProfileContent(user)}</div>
    `);
  }

  /* ============================================================
     Not found
     ============================================================ */

  function renderNotFound() {
    return pageWrap(`
      <div class="empty-state" style="margin-top:50px;padding:80px 24px">
        <span style="font-family:var(--font-display);font-size:clamp(60px,14vw,130px);line-height:1;color:transparent;-webkit-text-stroke:1px rgba(255,255,255,.22)">404</span>
        <h3>Страница ушла в /dev/null</h3>
        <p>Возможно, тема была удалена или ссылка устарела. Вернитесь на главную или поищите заново.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
          <a class="btn btn--primary btn--sm" href="#/home">${icon("i-home")} На главную</a>
          <button class="btn btn--ghost btn--sm" type="button" data-open-search>${icon("i-search")} Поиск</button>
        </div>
      </div>
    `);
  }

  /* ============================================================
     Router
     ============================================================ */

  function parseHash() {
    const raw = (location.hash || "#/home").replace(/^#\/?/, "");
    const [pathPart, queryPart] = raw.split("?");
    const parts = pathPart.split("/").filter(Boolean);
    const query = {};
    new URLSearchParams(queryPart || "").forEach((value, key) => { query[key] = value; });
    if (!parts.length) return { name: "home", query };
    if (parts[0] === "forum" && parts[1] === "new") return { name: "new", query };
    if (parts[0] === "thread" && parts[1]) return { name: "thread", id: decodeURIComponent(parts[1]), query };
    if (["home", "forum", "news", "distros", "profile"].includes(parts[0])) {
      return { name: parts[0], query };
    }
    return { name: "notfound", query };
  }

  function navigate(hash) {
    if (location.hash === hash) {
      renderRoute();
      return;
    }
    location.hash = hash;
  }

  function renderRoute(options) {
    const opts = options || {};
    const route = parseHash();
    state.route = route;
    closePalette();
    closeMenu();

    if (route.name === "forum" && route.query.cat) {
      state.forum.cat = catMap.has(route.query.cat) || route.query.cat === "all" ? route.query.cat : "all";
    }
    if (route.name === "forum" && Object.prototype.hasOwnProperty.call(route.query, "q")) {
      state.forum.q = route.query.q || "";
      if (!route.query.cat) state.forum.cat = "all";
    }
    if (route.name === "profile" && route.query.tab) {
      state.profileTab = ["threads", "replies", "saved", "news"].includes(route.query.tab) ? route.query.tab : "threads";
    }

    let html = "";
    let title = "";
    switch (route.name) {
      case "home":
        html = renderHome();
        title = "сообщество Linux";
        break;
      case "forum":
        html = renderForumPage();
        title = "Форум";
        break;
      case "thread": {
        S.markViewed(route.id);
        html = renderThreadPage(route.id);
        const thread = S.getThread(route.id);
        title = thread ? thread.title : "Тема не найдена";
        break;
      }
      case "news":
        html = renderNewsPage();
        title = "Новости Linux";
        break;
      case "distros":
        html = renderDistrosPage();
        title = "Дистрибутивы";
        break;
      case "profile":
        html = renderProfilePage();
        title = "Профиль";
        break;
      case "new":
        html = renderForumPage();
        title = "Новая тема";
        break;
      default:
        html = renderNotFound();
        title = "404";
    }

    app.innerHTML = html;
    setTitle(title);
    updateChrome();
    if (!opts.preserveScroll) window.scrollTo({ top: 0, behavior: "instant" in document.documentElement.style ? "instant" : "auto" });
    syncLock();

    if (route.name === "new") {
      if (!state.user) {
        state.pending = "composer";
        openAuth("register");
        history.replaceState(null, "", "#/forum");
      } else {
        setTimeout(openComposer, 60);
      }
    }

    if (route.name === "thread") {
      const replyId = route.query.reply;
      if (replyId) {
        setTimeout(() => {
          document.getElementById(`reply-${replyId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 120);
      }
    }
  }

  /* ============================================================
     Modal system
     ============================================================ */

  function openModal(html, options) {
    const opts = options || {};
    state.lastFocused = document.activeElement;
    modalRoot.innerHTML = `
      <div class="modal${opts.wide ? " modal--wide" : ""}${opts.article ? " modal--article" : ""}" role="dialog" aria-modal="true" aria-label="${esc(opts.label || "Окно")}">
        <button class="modal__close" type="button" data-action="close-modal" aria-label="Закрыть">${icon("i-x")}</button>
        ${html}
      </div>`;
    modalRoot.classList.add("open");
    modalRoot.setAttribute("aria-hidden", "false");
    syncLock();
    setTimeout(() => {
      const focusTarget = modalRoot.querySelector("[autofocus]") ||
        modalRoot.querySelector("input:not([type=hidden]), textarea, select") ||
        modalRoot.querySelector(".modal__close");
      focusTarget?.focus({ preventScroll: true });
    }, 70);
  }

  function closeModal() {
    modalRoot.classList.remove("open");
    modalRoot.setAttribute("aria-hidden", "true");
    document.documentElement.classList.remove("theme-picker-open");
    syncLock();
    setTimeout(() => {
      if (!modalRoot.classList.contains("open")) modalRoot.innerHTML = "";
    }, 260);
    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
      state.lastFocused.focus({ preventScroll: true });
    }
  }

  function openConfirm({ title, text, label, danger, onConfirm }) {
    state.confirmHandler = onConfirm;
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">подтверждение</span>
        <h2 style="margin-top:10px">${esc(title)}</h2>
        <p>${esc(text)}</p>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
        <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
        <button class="btn ${danger ? "btn--danger" : "btn--primary"} btn--sm" type="button" data-action="confirm-yes">${esc(label || "Подтвердить")}</button>
      </div>
    `, { label: title });
  }

  /* ============================================================
     Auth
     ============================================================ */

  function passwordScore(password) {
    let score = 0;
    if (password.length >= 8) score += 1;
    if (password.length >= 12) score += 1;
    if (/[A-ZА-Я]/.test(password) && /[a-zа-я]/.test(password)) score += 1;
    if (/\d/.test(password) && /[^A-Za-zА-Яа-я0-9]/.test(password)) score += 1;
    return Math.min(score, 4);
  }

  function openAuth(mode) {
    const tab = mode === "register" ? "register" : "login";
    const isRegister = tab === "register";
    const adminHint = isRegister && S.members().length === 0;
    openModal(`
      <div class="auth-modal">
        <div class="auth-head">
          <span class="brand-orb"><span class="brand-moon"></span></span>
          <h2>${isRegister ? "Создать аккаунт" : "С возвращением"}</h2>
          <p>${isRegister ? "Один аккаунт — доступ к темам, ответам и закладкам." : "Войдите, чтобы продолжить общение."}</p>
        </div>
        <div class="auth-tabs" role="tablist">
          <button class="auth-tab${!isRegister ? " active" : ""}" type="button" data-auth-tab="login" role="tab" aria-selected="${!isRegister}">Вход</button>
          <button class="auth-tab${isRegister ? " active" : ""}" type="button" data-auth-tab="register" role="tab" aria-selected="${isRegister}">Регистрация</button>
        </div>
        <form class="auth-form" id="authForm" data-mode="${tab}" novalidate>
          ${isRegister ? `
            <div class="form-row">
              <label class="form-label" for="authName">Ник <small>3–24 символа</small></label>
              <input class="input" id="authName" name="name" type="text" placeholder="например, tux_2026" autocomplete="username" required autofocus>
            </div>
            <div class="form-row">
              <label class="form-label" for="authEmail">Email <small>не публикуется</small></label>
              <input class="input" id="authEmail" name="email" type="email" placeholder="you@example.com" autocomplete="email" required>
            </div>` : `
            <div class="form-row">
              <label class="form-label" for="authLogin">${S.isCloud() ? "Email" : "Email или ник"}</label>
              <input class="input" id="authLogin" name="login" type="text" placeholder="${S.isCloud() ? "you@example.com" : "you@example.com или tux_2026"}" autocomplete="username" required autofocus>
            </div>`}
          <div class="form-row">
            <label class="form-label" for="authPassword">Пароль ${isRegister ? `<small>минимум 8 символов</small>` : ""}</label>
            <div class="pass-wrap">
              <input class="input" id="authPassword" name="password" type="password" placeholder="••••••••" autocomplete="${isRegister ? "new-password" : "current-password"}" required>
              <button class="pass-toggle" type="button" data-action="toggle-password" data-target="authPassword" aria-label="Показать пароль">${icon("i-eye")}</button>
            </div>
            ${isRegister ? `<div class="pass-meter" id="passMeter"><i></i><i></i><i></i><i></i></div>` : ""}
          </div>
          ${isRegister ? `
            <div class="form-row">
              <label class="form-label" for="authConfirm">Повторите пароль</label>
              <input class="input" id="authConfirm" name="confirm" type="password" placeholder="••••••••" autocomplete="new-password" required>
            </div>
            <div class="form-row">
              <label class="form-label" for="authDistro">Ваш дистрибутив <small>можно изменить позже</small></label>
              <select class="select" id="authDistro" name="distro">
                ${seed.distros.map((d) => `<option value="${esc(d.name)}">${esc(d.name)}</option>`).join("")}
                <option value="Другой Linux">Другой Linux</option>
              </select>
            </div>
            <label class="form-check">
              <input type="checkbox" name="accepted" required>
              <span>Принимаю <strong style="color:var(--ink-soft)">кодекс клуба</strong>: уважение, аргументы и никакого токсичного снобизма.</span>
            </label>` : ""}
          <div class="form-error" id="authError">${icon("i-alert")}<span></span></div>
          <button class="btn btn--primary btn--block" type="submit">${isRegister ? `${icon("i-sparkles")} Зарегистрироваться` : `${icon("i-arrow")} Войти`}</button>
          ${adminHint ? `<p class="form-hint" style="text-align:center">Первый зарегистрированный участник получает роль администратора.</p>` : ""}
        </form>
        <div class="auth-divider">или</div>
        <button class="btn btn--ghost btn--block btn--sm" type="button" data-auth-tab="${isRegister ? "login" : "register"}">
          ${isRegister ? "У меня уже есть аккаунт" : "Создать новый аккаунт"}
        </button>
        <p class="auth-foot">${isRegister ? "Регистрируясь, вы соглашаетесь с правилами клуба." : "Нет аккаунта? Это быстро."}</p>
        <div class="auth-local-note">${icon("i-shield")} <span>${S.isCloud()
          ? "Аккаунт хранится в Supabase и синхронизируется между устройствами. Пароль защищён, сессия — JWT. Если включено подтверждение email, проверьте почту после регистрации."
          : "Данные аккаунта хранятся локально в вашем браузере и не отправляются на сервер. Пароль защищён PBKDF2. Для общего форума заполните Supabase в config.js."}</span></div>
      </div>
    `, { label: isRegister ? "Регистрация" : "Вход", wide: false });
  }

  function showAuthError(message) {
    const box = $("#authError");
    if (!box) { toast(message, "error"); return; }
    box.classList.remove("info");
    box.querySelector("span").textContent = message;
    box.classList.add("show");
  }

  function showAuthNotice(message) {
    const box = $("#authError");
    if (!box) { toast(message, "info"); return; }
    box.classList.add("info", "show");
    box.querySelector("span").textContent = message;
  }

  /* ============================================================
     Composer / edit / password
     ============================================================ */

  function addComposerTag(value) {
    const tag = String(value || "").trim().replace(/^#/, "").slice(0, 24);
    if (!tag) return;
    if (state.composerTags.includes(tag)) return;
    if (state.composerTags.length >= 4) {
      toast("Можно добавить не больше 4 тегов", "info");
      return;
    }
    state.composerTags.push(tag);
    renderComposerTags();
  }

  function renderComposerTags() {
    const box = $("#composerTags");
    if (!box) return;
    box.innerHTML = state.composerTags.map((tag, index) => `
      <span class="tag-chip">#${esc(tag)} <button type="button" data-action="remove-tag" data-index="${index}" aria-label="Удалить тег">${icon("i-x")}</button></span>`).join("");
    const input = $("#tagInput");
    if (input) input.value = "";
  }

  function openComposer() {
    if (!state.user) {
      state.pending = "composer";
      openAuth("register");
      toast("Сначала создайте аккаунт — после этого откроется редактор темы.", "info");
      return;
    }
    state.composerTags = [];
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">new thread</span>
        <h2 style="margin-top:10px">Создать тему</h2>
        <p>Опишите вопрос или мысль так, чтобы другим было понятно, с чего начать.</p>
      </div>
      <form class="composer-form" id="topicForm">
        <div class="form-row">
          <label class="form-label" for="topicTitle">Заголовок <small>до 160 символов</small></label>
          <input class="input" id="topicTitle" name="title" type="text" maxlength="160" placeholder="Например: после обновления не грузится Wayland" required autofocus>
        </div>
        <div class="form-row form-row--split">
          <div class="form-row">
            <label class="form-label" for="topicCategory">Раздел</label>
            <select class="select" id="topicCategory" name="category" required>
              ${seed.categories.map((cat) => `<option value="${cat.id}">${esc(cat.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row">
            <label class="form-label" for="tagInput">Теги <small>Enter, до 4</small></label>
            <div class="tag-input-wrap" id="composerTagsWrap">
              <div id="composerTags" style="display:flex;gap:5px;flex-wrap:wrap"></div>
              <input id="tagInput" type="text" placeholder="Arch, ядро…" maxlength="24" autocomplete="off">
            </div>
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="topicBody">Текст <small><span id="bodyCount">0</span> / 12000</small></label>
          <textarea class="textarea" id="topicBody" name="body" maxlength="12000" placeholder="Что случилось? Какая система, ядро, видео? Что уже пробовали?&#10;&#10;Markdown: **жирный**, &#96;код&#96;, &#96;&#96;&#96;блок кода&#96;&#96;&#96;." required></textarea>
        </div>
        <div class="form-error" id="topicError">${icon("i-alert")}<span></span></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">${icon("i-send")} Опубликовать</button>
        </div>
      </form>
    `, { label: "Новая тема", wide: true });
  }

  function openEditProfile() {
    if (!requireAuth("Войдите, чтобы редактировать профиль.")) return;
    const user = state.user;
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">profile settings</span>
        <h2 style="margin-top:10px">Редактировать профиль</h2>
        <p>Это увидят другие участники. Email остаётся скрытым.</p>
      </div>
      <form class="composer-form" id="profileForm">
        <div class="form-row form-row--split">
          <div class="form-row">
            <label class="form-label" for="profileName">Ник</label>
            <input class="input" id="profileName" name="name" type="text" maxlength="24" value="${esc(user.name)}" required autofocus>
          </div>
          <div class="form-row">
            <label class="form-label" for="profileDistro">Дистрибутив</label>
            <input class="input" id="profileDistro" name="distro" type="text" maxlength="48" value="${esc(user.distro || "")}" placeholder="Arch Linux">
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="profileLocation">Город <small>необязательно</small></label>
          <input class="input" id="profileLocation" name="location" type="text" maxlength="48" value="${esc(user.location || "")}" placeholder="Москва">
        </div>
        <div class="form-row">
          <label class="form-label" for="profileBio">О себе <small>до 240 символов</small></label>
          <textarea class="textarea" id="profileBio" name="bio" maxlength="240" style="min-height:100px" placeholder="Что вы любите в Linux?">${esc(user.bio || "")}</textarea>
        </div>
        <div class="form-error" id="profileError">${icon("i-alert")}<span></span></div>
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <button class="btn btn--ghost btn--sm" type="button" data-action="change-password">${icon("i-lock")} Сменить пароль</button>
          <div style="display:flex;gap:8px">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
            <button class="btn btn--primary btn--sm" type="submit">${icon("i-check")} Сохранить</button>
          </div>
        </div>
      </form>
    `, { label: "Редактировать профиль" });
  }

  function openChangePassword() {
    if (!requireAuth("Войдите, чтобы сменить пароль.")) return;
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">security</span>
        <h2 style="margin-top:10px">Сменить пароль</h2>
        <p>Пароль хранится только как PBKDF2-хеш. После смены текущая сессия останется активной.</p>
      </div>
      <form class="composer-form" id="passwordForm">
        <div class="form-row">
          <label class="form-label" for="oldPassword">Текущий пароль</label>
          <input class="input" id="oldPassword" name="oldPassword" type="password" autocomplete="current-password" required autofocus>
        </div>
        <div class="form-row">
          <label class="form-label" for="newPassword">Новый пароль <small>минимум 8 символов</small></label>
          <input class="input" id="newPassword" name="newPassword" type="password" autocomplete="new-password" required>
        </div>
        <div class="form-row">
          <label class="form-label" for="newPasswordConfirm">Повторите новый пароль</label>
          <input class="input" id="newPasswordConfirm" name="confirm" type="password" autocomplete="new-password" required>
        </div>
        <div class="form-error" id="passwordError">${icon("i-alert")}<span></span></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">${icon("i-check")} Обновить</button>
        </div>
      </form>
    `, { label: "Смена пароля" });
  }

  /* ============================================================
     News / distro modals
     ============================================================ */

  function openArticle(id) {
    const item = state.news.find((n) => n.id === id);
    if (!item) return;
    const saved = S.isNewsBookmarked(item.id, state.user?.id);
    openModal(`
      <div class="article-hero">
        <div class="article-hero__meta">
          <span class="news-source">${esc(item.source)}</span>
          <span class="dot"></span>
          <span>${fullDate(item.date)}</span>
          <span class="dot"></span>
          <span>${esc(readingTime(item.readTime))}</span>
          <span class="dot"></span>
          <span>${esc(newsCatName(item.category))}</span>
        </div>
        <h2>${esc(item.title)}</h2>
      </div>
      <div class="article-body">
        <p class="article-lede">${esc(item.lede || item.excerpt)}</p>
        ${item.points && item.points.length ? `
          <ul class="article-points">
            ${item.points.map((point) => `<li>${esc(point)}</li>`).join("")}
          </ul>` : ""}
        <div class="article-source">
          <p>Материал собран из открытого источника. Полная версия и детали — по ссылке.</p>
          <div class="article-actions">
            <button class="btn btn--ghost btn--sm${saved ? " saved" : ""}" type="button" data-action="save-news" data-id="${esc(item.id)}">${icon("i-bookmark")} <span class="js-save-label">${saved ? "Сохранено" : "Сохранить"}</span></button>
            ${external(item.url, `<span>Читать источник</span>`, "btn btn--primary btn--sm")}
          </div>
        </div>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <span class="eyebrow eyebrow--plain" style="font-size:8px">${item.tags.map((tag) => `#${esc(tag)}`).join(" · ")}</span>
          <button class="btn btn--dark btn--sm" type="button" data-action="discuss-news" data-id="${esc(item.id)}">${icon("i-message")} Обсудить</button>
        </div>
      </div>
    `, { article: true, label: item.title });
  }

  function openDistro(id) {
    const distro = distroMap.get(id);
    if (!distro) return;
    const dots = Array.from({ length: 5 }, (_, index) => `<i class="${index < distro.difficulty ? "on" : ""}"></i>`).join("");
    openModal(`
      <div style="display:flex;align-items:flex-start;gap:18px;margin-bottom:20px">
        <span class="distro-logo" style="--dh:${distro.hue};width:76px;height:76px;border-radius:21px;font-size:31px;flex:0 0 auto">${esc(distro.logo)}</span>
        <div>
          <span class="eyebrow eyebrow--accent">${esc(distro.model)} · ${esc(distro.pkg)}</span>
          <h2 style="font-family:var(--font-display);font-size:clamp(24px,4vw,34px);font-weight:500;letter-spacing:-.045em;margin-top:8px">${esc(distro.name)}</h2>
          <p style="color:var(--muted);font-size:13px;margin-top:5px">${esc(distro.tagline)}</p>
        </div>
      </div>
      <p class="article-lede" style="font-size:14px">${esc(distro.description)}</p>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:20px">
        <div class="profile-stat" style="padding:12px"><b style="font-size:13px">${esc(distro.model)}</b><span>модель</span></div>
        <div class="profile-stat" style="padding:12px"><b style="font-size:13px">${esc(distro.pkg)}</b><span>пакеты</span></div>
        <div class="profile-stat" style="padding:12px"><b style="font-size:13px;display:flex;gap:3px">${dots}</b><span>сложность</span></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px">
        <div>
          <h3 style="font-family:var(--font-display);font-size:13px;font-weight:500;margin-bottom:8px;color:var(--accent)">Плюсы</h3>
          <ul class="article-points" style="margin-top:0">
            ${distro.pros.map((p) => `<li>${esc(p)}</li>`).join("")}
          </ul>
        </div>
        <div>
          <h3 style="font-family:var(--font-display);font-size:13px;font-weight:500;margin-bottom:8px;color:var(--text-muted, var(--muted))">Минусы</h3>
          <ul class="article-points" style="margin-top:0">
            ${distro.cons.map((c) => `<li style="color:var(--muted-2)">${esc(c)}</li>`).join("")}
          </ul>
        </div>
      </div>
      <div class="article-source" style="margin-top:18px">
        <p>Для кого: ${esc(distro.bestFor)}.</p>
        <div class="article-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="discuss-distro" data-name="${esc(distro.name)}">${icon("i-message")} Обсудить</button>
          ${external(distro.url, `<span>Сайт</span>`, "btn btn--primary btn--sm")}
        </div>
      </div>
    `, { label: distro.name });
  }

  /* ============================================================
     Info modals
     ============================================================ */

  /* ============================================================
     Theme picker
     ============================================================ */

  function setTheme(id) {
    const theme = THEMES.find((item) => item.id === id) || THEMES[0];
    document.documentElement.dataset.theme = theme.id;
    try { localStorage.setItem("moon.theme", theme.id); } catch (error) { /* noop */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme.id === "noir" ? "#030405" : "#030405");
    const label = $(".theme-trigger");
    if (label) label.setAttribute("title", `Тема: ${theme.name}`);
  }

  function openTheme() {
    const active = document.documentElement.dataset.theme || "noir";
    document.documentElement.classList.add("theme-picker-open");
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">appearance</span>
        <h2 style="margin-top:10px">Тема оформления</h2>
        <p>Выберите настроение интерфейса. Тема сохранится в этом браузере.</p>
      </div>
      <div class="theme-grid">
        ${THEMES.map((theme) => `
          <button class="theme-card${active === theme.id ? " active" : ""}" type="button" data-theme-choice="${theme.id}">
            <span class="theme-preview" style="--ta:${theme.swatches[0]};--tb:${theme.swatches[1]};--tc:${theme.swatches[2]}">
              <span class="theme-preview__orb"></span>
              <span class="theme-preview__line"></span>
              <span class="theme-preview__line theme-preview__line--short"></span>
            </span>
            <span class="theme-card__meta">
              <b>${esc(theme.name)}</b>
              <small>${esc(theme.desc)}</small>
            </span>
            <span class="theme-card__check">${icon("i-check")}</span>
          </button>`).join("")}
      </div>
      <p class="form-hint" style="margin-top:16px">Noir — строгая чёрно-белая тема. Liquid — оригинальный кисло-ледяной стиль. Ice и Ember — цветовые сдвиги той же системы.</p>
    `, { label: "Тема оформления", wide: true });
  }

  function openRules() {
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">codex</span>
        <h2 style="margin-top:10px">Кодекс клуба</h2>
        <p>Пять правил, которые делают общение нормальным.</p>
      </div>
      <div class="prose">
        <h3>1. Уважайте выбор дистрибутива</h3>
        <p>Arch не делает умнее, Ubuntu не делает глупее. Критикуйте аргументы и решения, а не человека и его систему.</p>
        <h3>2. Помогайте по делу</h3>
        <p>Если отвечаете — уточните версию, ядро, окружение. «Переустанови» не является диагнозом. Прикладывайте логи, но убирайте персональные данные.</p>
        <h3>3. Не публикуйте вредоносный код</h3>
        <p>Никаких <code>rm -rf /</code>, обфусцированных скриптов и «шуток», которые ломают систему. За такое — бан без предупреждения.</p>
        <h3>4. Один аккаунт — один голос</h3>
        <p>Без накрутки лайков, фейковых аккаунтов и рекламы под видом советов. Ссылки на свой проект — только по теме.</p>
        <h3>5. Берегите новичков</h3>
        <p>Все когда-то впервые видели <code>fstab</code>. Если можете объяснить проще — объясните. Это и есть сообщество.</p>
        <p style="margin-top:18px;color:var(--muted-2);font-size:11px">Нарушения модерируются: предупреждение → ограничение → бан. Апелляция — через модератора.</p>
      </div>
    `, { label: "Кодекс клуба", wide: true });
  }

  function openAbout() {
    const stats = S.stats();
    openModal(`
      <div class="modal-head">
        <span class="eyebrow eyebrow--accent">about</span>
        <h2 style="margin-top:10px">О moon</h2>
        <p>Независимое сообщество людей, которым интересен Linux.</p>
      </div>
      <div class="prose">
        <p>Мы собрали форум, новостную ленту и каталог дистрибутивов в одном месте — с тёмным интерфейсом, жидким стеклом и без рекламы.</p>
        <h3>Что внутри</h3>
        <ul>
          <li>Форум с разделами, тегами, лайками и отметкой решений;</li>
          <li>новости из открытых RSS: Phoronix, KDE, Fedora, Ubuntu, NixOS, Debian и других;</li>
          <li>каталог из 9 дистрибутивов с честными плюсами и минусами;</li>
          <li>аккаунты, профили, закладки и локальное хранение данных.</li>
        </ul>
        <h3>Как обновляются новости</h3>
        <p>Скрипт <code>scripts/update-news.mjs</code> запускается в GitHub Actions по расписанию, собирает RSS и коммитит <code>data/news.json</code>. Сайт остаётся статическим — сервер не нужен.</p>
        <h3>Технологии</h3>
        <p>Чистый HTML, CSS и JavaScript. Без фреймворков, сборщиков и трекеров. Хостинг — GitHub Pages.</p>
        <h3>Цифры</h3>
        <p>${num(stats.members)} участников · ${num(stats.threads)} тем · ${num(stats.replies)} ответов · ${num(state.news.length)} новостей в ленте.</p>
        <p style="margin-top:16px;color:var(--muted-2);font-size:11px">Это независимый проект. Linux® — зарегистрированная торговая марка Linus Torvalds. Названия дистрибутивов принадлежат их авторам.</p>
      </div>
    `, { label: "О проекте", wide: true });
  }

  /* ============================================================
     Search palette
     ============================================================ */

  const staticPages = [
    { type: "page", title: "Главная", sub: "старт", hash: "#/home", icon: "i-home" },
    { type: "page", title: "Форум", sub: "все темы", hash: "#/forum", icon: "i-message" },
    { type: "page", title: "Новости Linux", sub: "лента обновлений", hash: "#/news", icon: "i-newspaper" },
    { type: "page", title: "Дистрибутивы", sub: "каталог", hash: "#/distros", icon: "i-disc" },
    { type: "page", title: "Мой профиль", sub: "аккаунт", hash: "#/profile", icon: "i-user" }
  ];

  function buildPaletteItems(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) {
      const items = staticPages.slice(0, 4).map((page) => ({ ...page }));
      S.listThreads({ sort: "popular" }).slice(0, 4).forEach((thread) => {
        items.push({ type: "thread", title: thread.title, sub: "популярная тема", id: thread.id, icon: "i-message" });
      });
      seed.distros.slice(0, 3).forEach((distro) => {
        items.push({ type: "distro", title: distro.name, sub: distro.tagline, id: distro.id, icon: "i-disc" });
      });
      return items;
    }
    const items = [];
    staticPages.forEach((page) => {
      if (`${page.title} ${page.sub}`.toLowerCase().includes(q)) items.push(page);
    });
    S.listThreads({ search: q }).slice(0, 7).forEach((thread) => {
      items.push({ type: "thread", title: thread.title, sub: `${categoryName(thread.category)} · ${relativeTime(thread.createdAt)}`, id: thread.id, icon: "i-message" });
    });
    state.news.forEach((item) => {
      if (`${item.title} ${item.excerpt} ${item.tags.join(" ")}`.toLowerCase().includes(q)) {
        items.push({ type: "news", title: item.title, sub: `${item.source} · ${shortDate(item.date)}`, id: item.id, icon: "i-newspaper" });
      }
    });
    seed.distros.forEach((distro) => {
      if (`${distro.name} ${distro.tagline} ${distro.description}`.toLowerCase().includes(q)) {
        items.push({ type: "distro", title: distro.name, sub: distro.tagline, id: distro.id, icon: "i-disc" });
      }
    });
    return items.slice(0, 18);
  }

  function renderPalette(query) {
    const items = buildPaletteItems(query);
    state.paletteItems = items;
    state.paletteIndex = 0;
    if (!items.length) {
      paletteResults.innerHTML = `<div class="palette__empty">По запросу «${esc(query)}» ничего не найдено.<br>Попробуйте «ядро», «NixOS» или «Wayland».</div>`;
      return;
    }
    const groups = {
      page: "Страницы",
      thread: "Темы форума",
      news: "Новости",
      distro: "Дистрибутивы"
    };
    let lastType = null;
    let html = "";
    items.forEach((item, index) => {
      if (item.type !== lastType) {
        html += `<div class="palette-group-label">${groups[item.type] || ""}</div>`;
        lastType = item.type;
      }
      html += `
        <button class="palette-item${index === 0 ? " active" : ""}" type="button" data-palette-index="${index}">
          <span class="palette-item__icon">${icon(item.icon || "i-search")}</span>
          <span class="palette-item__main">
            <span class="palette-item__title">${esc(item.title)}</span>
            <span class="palette-item__sub">${esc(item.sub || "")}</span>
          </span>
          <span class="palette-item__type">${item.type === "thread" ? "тема" : item.type === "news" ? "новость" : item.type === "distro" ? "distro" : "стр."}</span>
        </button>`;
    });
    paletteResults.innerHTML = html;
  }

  function openPalette() {
    palette.classList.add("open");
    palette.setAttribute("aria-hidden", "false");
    syncLock();
    paletteInput.value = "";
    renderPalette("");
    setTimeout(() => paletteInput.focus({ preventScroll: true }), 40);
  }

  function closePalette() {
    palette.classList.remove("open");
    palette.setAttribute("aria-hidden", "true");
    syncLock();
  }

  function activatePaletteItem(index) {
    const item = state.paletteItems[index];
    if (!item) return;
    closePalette();
    if (item.type === "page") navigate(item.hash);
    else if (item.type === "thread") navigate(`#/thread/${encodeURIComponent(item.id)}`);
    else if (item.type === "news") openArticle(item.id);
    else if (item.type === "distro") openDistro(item.id);
  }

  function movePalette(delta) {
    if (!state.paletteItems.length) return;
    state.paletteIndex = (state.paletteIndex + delta + state.paletteItems.length) % state.paletteItems.length;
    $$(".palette-item", paletteResults).forEach((el, index) => {
      el.classList.toggle("active", index === state.paletteIndex);
      if (index === state.paletteIndex) el.scrollIntoView({ block: "nearest" });
    });
  }

  /* ============================================================
     Menu
     ============================================================ */

  function openMenu() {
    mobileMenu.classList.add("open");
    mobileMenu.setAttribute("aria-hidden", "false");
    $("#menuTrigger")?.setAttribute("aria-expanded", "true");
    syncLock();
  }

  function closeMenu() {
    mobileMenu.classList.remove("open");
    mobileMenu.setAttribute("aria-hidden", "true");
    $("#menuTrigger")?.setAttribute("aria-expanded", "false");
    syncLock();
  }

  /* ============================================================
     Actions
     ============================================================ */

  function refreshNewsSaveButtons(id) {
    $$(`[data-action="save-news"][data-id="${CSS.escape(id)}"]`).forEach((btn) => {
      const saved = S.isNewsBookmarked(id, state.user?.id);
      btn.classList.toggle("saved", saved);
      btn.setAttribute("aria-pressed", String(saved));
      const text = btn.querySelector(".js-save-label, span");
      if (text) text.textContent = saved ? "Сохранено" : "Сохранить";
    });
  }

  async function handleAction(action, el) {
    switch (action) {
      case "close-modal":
        closeModal();
        break;
      case "confirm-yes": {
        const fn = state.confirmHandler;
        state.confirmHandler = null;
        closeModal();
        if (typeof fn === "function") await fn();
        break;
      }
      case "logout":
        await S.logout();
        state.user = null;
        toast("Вы вышли из аккаунта");
        if (state.route.name === "profile") navigate("#/home");
        else renderRoute({ preserveScroll: true });
        updateChrome();
        break;
      case "open-composer":
        openComposer();
        break;
      case "open-theme":
        openTheme();
        break;
      case "edit-profile":
        openEditProfile();
        break;
      case "change-password":
        openChangePassword();
        break;
      case "like-thread": {
        if (!requireAuth("Войдите, чтобы оценивать темы.")) break;
        const id = el.dataset.id;
        const liked = await S.toggleLike(id);
        const thread = S.getThread(id);
        el.classList.toggle("liked", liked);
        el.setAttribute("aria-pressed", String(liked));
        const count = el.querySelector(".js-like-count");
        if (count && thread) count.textContent = num(thread.likedBy.length);
        break;
      }
      case "like-reply": {
        if (!requireAuth("Войдите, чтобы оценивать ответы.")) break;
        const tid = el.dataset.thread;
        const rid = el.dataset.reply;
        const liked = await S.toggleReplyLike(tid, rid);
        el.classList.toggle("liked", liked);
        el.setAttribute("aria-pressed", String(liked));
        const reply = S.getThread(tid)?.replies.find((r) => r.id === rid);
        const count = el.querySelector(".js-reply-like");
        if (count && reply) count.textContent = num(reply.likedBy.length);
        break;
      }
      case "solve-reply": {
        if (!requireAuth("Войдите, чтобы отметить решение.")) break;
        try {
          const solved = await S.markSolved(el.dataset.thread, el.dataset.reply);
          renderRoute({ preserveScroll: true });
          toast(solved ? "Отмечено как решение" : "Отметка решения снята");
        } catch (error) {
          toast(error.message, "error");
        }
        break;
      }
      case "save-thread": {
        if (!requireAuth("Войдите, чтобы сохранять темы.")) break;
        try {
          const saved = await S.toggleBookmark(el.dataset.id);
          toast(saved ? "Тема в избранном" : "Тема убрана из избранного");
          renderRoute({ preserveScroll: true });
        } catch (error) { toast(error.message, "error"); }
        break;
      }
      case "save-news": {
        if (!requireAuth("Войдите, чтобы сохранять новости.")) break;
        try {
          const id = el.dataset.id;
          const saved = await S.toggleNewsBookmark(id);
          toast(saved ? "Новость сохранена" : "Новость убрана из сохранённых");
          refreshNewsSaveButtons(id);
          if (state.route.name === "profile" && state.profileTab === "news") {
            S.listThreads({}); // no-op to keep sequence predictable
            const content = $("#profileContent");
            if (content) content.innerHTML = renderProfileContent(state.user);
          }
        } catch (error) { toast(error.message, "error"); }
        break;
      }
      case "copy-link":
        try {
          await copyText(location.href);
          toast("Ссылка скопирована");
        } catch (error) {
          toast("Не удалось скопировать ссылку", "error");
        }
        break;
      case "pin-thread":
        try {
          const pinned = await S.togglePin(el.dataset.id);
          toast(pinned ? "Тема закреплена" : "Тема откреплена");
          renderRoute({ preserveScroll: true });
        } catch (error) { toast(error.message, "error"); }
        break;
      case "lock-thread":
        try {
          const locked = await S.toggleLock(el.dataset.id);
          toast(locked ? "Тема закрыта" : "Тема открыта");
          renderRoute({ preserveScroll: true });
        } catch (error) { toast(error.message, "error"); }
        break;
      case "delete-thread":
        openConfirm({
          title: "Удалить тему?",
          text: "Тема и все ответы исчезнут без возможности восстановления.",
          label: "Удалить",
          danger: true,
          onConfirm: async () => {
            try {
              await S.deleteThread(el.dataset.id);
              toast("Тема удалена");
              navigate("#/forum");
            } catch (error) { toast(error.message, "error"); }
          }
        });
        break;
      case "refresh-news":
        loadNews({ manual: true, noHomeRefresh: true });
        break;
      case "toggle-password": {
        const input = document.getElementById(el.dataset.target);
        if (!input) break;
        input.type = input.type === "password" ? "text" : "password";
        el.innerHTML = icon(input.type === "password" ? "i-eye" : "i-lock");
        break;
      }
      case "remove-tag": {
        const index = Number(el.dataset.index);
        state.composerTags.splice(index, 1);
        renderComposerTags();
        break;
      }
      case "reset-news-filter":
        state.newsFilter = { cat: "all", q: "", sort: "new" };
        $("#newsSearch").value = "";
        renderNewsResults();
        break;
      case "discuss-news": {
        const item = state.news.find((n) => n.id === el.dataset.id);
        closeModal();
        const tag = item?.tags?.[0] || item?.source || "";
        navigate(`#/forum?cat=news&q=${encodeURIComponent(tag)}`);
        break;
      }
      case "discuss-distro": {
        closeModal();
        navigate("#/forum?cat=distros");
        toast(`Обсуждение ${el.dataset.name} — в разделе «Дистрибутивы»`, "info");
        break;
      }
      default:
        break;
    }
  }

  /* ============================================================
     Events
     ============================================================ */

  document.addEventListener("click", (event) => {
    const authTrigger = event.target.closest("[data-open-auth]");
    if (authTrigger) {
      event.preventDefault();
      closeMenu();
      openAuth(authTrigger.dataset.openAuth);
      return;
    }

    if (event.target.closest("[data-open-search]")) {
      event.preventDefault();
      closeMenu();
      openPalette();
      return;
    }

    if (event.target.closest("[data-open-rules]")) {
      event.preventDefault();
      openRules();
      return;
    }

    if (event.target.closest("[data-open-about]")) {
      event.preventDefault();
      openAbout();
      return;
    }

    if (event.target.closest("[data-close-palette]")) {
      closePalette();
      return;
    }

    const authTab = event.target.closest("[data-auth-tab]");
    if (authTab) {
      openAuth(authTab.dataset.authTab);
      return;
    }

    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      event.preventDefault();
      handleAction(actionEl.dataset.action, actionEl).catch((error) => {
        toast(error.message || "Не получилось выполнить действие", "error");
      });
      return;
    }

    const paletteItem = event.target.closest("[data-palette-index]");
    if (paletteItem) {
      activatePaletteItem(Number(paletteItem.dataset.paletteIndex));
      return;
    }

    const newsCat = event.target.closest("[data-news-cat]");
    if (newsCat) {
      state.newsFilter.cat = newsCat.dataset.newsCat;
      renderNewsResults();
      return;
    }

    const forumCat = event.target.closest("[data-forum-cat]");
    if (forumCat) {
      state.forum.cat = forumCat.dataset.forumCat;
      renderForumResults();
      return;
    }

    const distroFilter = event.target.closest("[data-distro-filter]");
    if (distroFilter) {
      state.distroFilter = distroFilter.dataset.distroFilter;
      const grid = $("#distroGrid");
      const list = filteredDistros();
      if (grid) grid.innerHTML = list.map(distroCard).join("");
      $$("[data-distro-filter]").forEach((chip) => chip.classList.toggle("active", chip.dataset.distroFilter === state.distroFilter));
      const count = $(".distro-toolbar .distro-count");
      if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["система", "системы", "систем"])}`;
      return;
    }

    const themeChoice = event.target.closest("[data-theme-choice]");
    if (themeChoice) {
      setTheme(themeChoice.dataset.themeChoice);
      closeModal();
      toast(`Тема: ${themeName(themeChoice.dataset.themeChoice)}`);
      updateChrome();
      return;
    }

    const profileTab = event.target.closest("[data-profile-tab]");
    if (profileTab) {
      state.profileTab = profileTab.dataset.profileTab;
      $$("[data-profile-tab]").forEach((tab) => {
        const active = tab.dataset.profileTab === state.profileTab;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      const content = $("#profileContent");
      if (content && state.user) content.innerHTML = renderProfileContent(state.user);
      return;
    }

    const article = event.target.closest("[data-article]");
    if (article) {
      openArticle(article.dataset.article);
      return;
    }

    const distro = event.target.closest("[data-distro]");
    if (distro) {
      openDistro(distro.dataset.distro);
      return;
    }

    if (event.target.closest("[data-close-menu]")) {
      closeMenu();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      const target = event.target;
      if (target.matches?.("[data-article]")) {
        event.preventDefault();
        openArticle(target.dataset.article);
        return;
      }
      if (target.matches?.("[data-distro]")) {
        event.preventDefault();
        openDistro(target.dataset.distro);
        return;
      }
    }
    if (event.key === "Escape") {
      if (palette.classList.contains("open")) { closePalette(); return; }
      if (modalRoot.classList.contains("open")) { closeModal(); return; }
      if (mobileMenu.classList.contains("open")) { closeMenu(); return; }
    }

    if (palette.classList.contains("open")) {
      if (event.key === "ArrowDown") { event.preventDefault(); movePalette(1); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); movePalette(-1); return; }
      if (event.key === "Enter") {
        event.preventDefault();
        activatePaletteItem(state.paletteIndex);
        return;
      }
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (palette.classList.contains("open")) closePalette();
      else openPalette();
      return;
    }

    if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      openPalette();
      return;
    }

    if (event.key === "Tab" && modalRoot.classList.contains("open")) {
      const focusables = $$("a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])", modalRoot)
        .filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (event.target === modalRoot) closeModal();
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.id === "authForm") {
      event.preventDefault();
      const mode = form.dataset.mode;
      const data = new FormData(form);
      const button = form.querySelector('button[type="submit"]');
      const errorBox = $("#authError");
      errorBox?.classList.remove("show", "info");
      if (button) button.disabled = true;
      try {
        if (mode === "register") {
          const password = String(data.get("password") || "");
          const confirm = String(data.get("confirm") || "");
          if (password !== confirm) throw new Error("Пароли не совпадают.");
          const accepted = data.get("accepted") === "on";
          const user = await S.register({
            name: String(data.get("name") || ""),
            email: String(data.get("email") || ""),
            password,
            distro: String(data.get("distro") || "Linux"),
            accepted
          });
          if (user?.needsConfirmation) {
            showAuthNotice(`Аккаунт создан. Подтвердите email ${user.email} по письму от Supabase, затем войдите.`);
            toast("Проверьте почту и подтвердите аккаунт", "info");
            return;
          }
          state.user = user;
          closeModal();
          updateChrome();
          toast(`Добро пожаловать, ${user.name}!`);
          if (user.role === "admin") toast("Вы первый участник — вам выдана роль администратора.", "info");
        } else {
          const user = await S.login(String(data.get("login") || ""), String(data.get("password") || ""));
          state.user = user;
          closeModal();
          updateChrome();
          toast(`С возвращением, ${user.name}!`);
        }
        if (state.pending === "composer") {
          state.pending = null;
          setTimeout(openComposer, 180);
        } else if (state.route.name === "new") {
          navigate("#/forum");
        } else {
          renderRoute({ preserveScroll: true });
        }
      } catch (error) {
        showAuthError(error.message || "Не получилось. Попробуйте ещё раз.");
      } finally {
        if (button) button.disabled = false;
      }
      return;
    }

    if (form.id === "topicForm") {
      event.preventDefault();
      const data = new FormData(form);
      const errorBox = $("#topicError");
      errorBox?.classList.remove("show");
      try {
        const thread = await S.createThread({
          title: String(data.get("title") || ""),
          category: String(data.get("category") || ""),
          body: String(data.get("body") || ""),
          tags: state.composerTags
        });
        state.composerTags = [];
        closeModal();
        toast("Тема опубликована");
        navigate(`#/thread/${encodeURIComponent(thread.id)}`);
      } catch (error) {
        if (errorBox) {
          errorBox.querySelector("span").textContent = error.message;
          errorBox.classList.add("show");
        } else toast(error.message, "error");
      }
      return;
    }

    if (form.id === "replyForm") {
      event.preventDefault();
      const threadId = form.dataset.thread;
      const body = String(new FormData(form).get("body") || "");
      try {
        await S.addReply(threadId, body);
        toast("Ответ опубликован");
        renderRoute({ preserveScroll: true });
        setTimeout(() => document.getElementById("replies")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      } catch (error) {
        toast(error.message, "error");
      }
      return;
    }

    if (form.id === "profileForm") {
      event.preventDefault();
      const data = new FormData(form);
      const errorBox = $("#profileError");
      errorBox?.classList.remove("show");
      try {
        state.user = await S.updateProfile({
          name: String(data.get("name") || ""),
          distro: String(data.get("distro") || ""),
          location: String(data.get("location") || ""),
          bio: String(data.get("bio") || "")
        });
        closeModal();
        toast("Профиль обновлён");
        updateChrome();
        renderRoute({ preserveScroll: true });
      } catch (error) {
        if (errorBox) {
          errorBox.querySelector("span").textContent = error.message;
          errorBox.classList.add("show");
        } else toast(error.message, "error");
      }
      return;
    }

    if (form.id === "passwordForm") {
      event.preventDefault();
      const data = new FormData(form);
      const errorBox = $("#passwordError");
      errorBox?.classList.remove("show");
      try {
        if (String(data.get("newPassword")) !== String(data.get("confirm"))) {
          throw new Error("Новые пароли не совпадают.");
        }
        await S.changePassword(String(data.get("oldPassword") || ""), String(data.get("newPassword") || ""));
        closeModal();
        toast("Пароль обновлён");
      } catch (error) {
        if (errorBox) {
          errorBox.querySelector("span").textContent = error.message;
          errorBox.classList.add("show");
        } else toast(error.message, "error");
      }
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "forumSearch") {
      state.forum.q = event.target.value;
      renderForumResults();
    }
    if (event.target.id === "newsSearch") {
      state.newsFilter.q = event.target.value;
      renderNewsResults();
    }
    if (event.target.id === "paletteInput") {
      renderPalette(event.target.value);
    }
    if (event.target.id === "authPassword") {
      const score = passwordScore(event.target.value);
      $$("#passMeter i").forEach((bar, index) => {
        bar.className = "";
        if (index < score) bar.classList.add(`on${score}`);
      });
    }
    if (event.target.id === "topicBody") {
      const count = $("#bodyCount");
      if (count) count.textContent = String(event.target.value.length);
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target.id === "forumSort") {
      state.forum.sort = event.target.value;
      renderForumResults();
    }
    if (event.target.id === "newsSort") {
      state.newsFilter.sort = event.target.value;
      renderNewsResults();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.target.id === "tagInput" && (event.key === "Enter" || event.key === ",")) {
      event.preventDefault();
      addComposerTag(event.target.value);
    }
    if (event.target.id === "tagInput" && event.key === "Backspace" && !event.target.value && state.composerTags.length) {
      state.composerTags.pop();
      renderComposerTags();
    }
    if (event.target.id === "replyBody" && (event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      event.target.closest("form")?.requestSubmit();
    }
  });

  window.addEventListener("hashchange", () => {
    closeModal();
    renderRoute();
  });

  window.addEventListener("scroll", () => {
    const header = $("#siteHeader");
    if (header) header.classList.toggle("scrolled", window.scrollY > 18);
    const progress = $("#scrollProgress");
    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.width = `${max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0}%`;
    }
  }, { passive: true });

  window.addEventListener("storage", (event) => {
    if (event.key === "moon.db.v1") {
      toast("Данные обновлены в другой вкладке", "info");
      state.user = S.currentUser();
      updateChrome();
      if (!modalRoot.classList.contains("open")) renderRoute({ preserveScroll: true });
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 1020) closeMenu();
  });

  // Mouse spotlight / liquid glow
  let pointerFrame = null;
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    document.body.classList.add("has-pointer");
    const glow = $("#cursorGlow");
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = requestAnimationFrame(() => {
      if (glow) glow.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
      const card = event.target.closest(".spotlight");
      if (card) {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
        card.style.setProperty("--my", `${event.clientY - rect.top}px`);
      }
      const stage = $("#heroStage");
      if (stage && window.innerWidth > 1020 && window.scrollY < window.innerHeight) {
        const x = (event.clientX / window.innerWidth - 0.5) * 2;
        const y = (event.clientY / window.innerHeight - 0.5) * 2;
        stage.style.transform = `rotateX(${-y * 1.4}deg) rotateY(${x * 1.8}deg)`;
      }
    });
  }, { passive: true });

  $("#menuTrigger")?.addEventListener("click", openMenu);
  $("#menuClose")?.addEventListener("click", closeMenu);
  document.addEventListener("click", (event) => {
    if (event.target.classList?.contains("mobile-menu")) closeMenu();
  });

  // Header GitHub links from config
  $$('a[href="https://github.com"]').forEach((link) => {
    if (cfg.githubUrl) link.href = cfg.githubUrl;
  });

  /* ============================================================
     Boot
     ============================================================ */

  let cloudTimer = null;

  function startCloudPolling() {
    if (cloudTimer) return;
    cloudTimer = setInterval(async () => {
      if (document.hidden || !S.isCloud()) return;
      if (modalRoot.classList.contains("open") || palette.classList.contains("open") || mobileMenu.classList.contains("open")) return;
      const active = document.activeElement;
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
      const draft = document.getElementById("replyBody");
      if (draft && draft.value.trim()) return;
      const ok = await S.refreshCloud();
      if (!ok) return;
      state.user = S.currentUser();
      updateChrome();
      if (["home", "forum", "thread"].includes(state.route.name)) {
        renderRoute({ preserveScroll: true });
      }
    }, 30000);
  }

  async function init() {
    let cloudState = { mode: "local" };
    try {
      cloudState = await S.initCloud();
    } catch (error) {
      cloudState = { mode: "local", error };
    }
    state.user = S.currentUser();
    if (!location.hash) history.replaceState(null, "", "#/home");
    renderRoute();
    updateChrome();
    loadNews({ noHomeRefresh: false });

    if (cloudState.mode === "cloud") {
      startCloudPolling();
      if (cloudState.redirected) toast(`С возвращением, ${state.user?.name || "участник"}!`);
    } else if (cloudState.error) {
      toast("Supabase не ответил. Проверьте, что SQL-схема выполнена, и обновите страницу.", "error");
    } else if (cloudState.configured) {
      toast("Supabase настроен, но общий форум ещё не подключён. Выполните SQL-схему.", "info");
    }

    setTimeout(() => boot?.classList.add("done"), 220);
    setTimeout(() => boot?.remove(), 1200);
  }

  init();
})();
