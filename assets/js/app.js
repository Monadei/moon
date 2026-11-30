/* ============================================================
   moon — живой форум обо всём.
   Форум обо всём: разделы, темы, ответы и сообщество.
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
  const toasts = $("#toasts");

  const catMap = new Map(seed.categories.map((item) => [item.id, item]));
  const newsCatMap = new Map(seed.newsCategories.map((item) => [item.id, item]));
  const distroMap = new Map(seed.distros.map((item) => [item.id, item]));

  const state = {
    route: { name: "forum", query: {} },
    user: null,
    ready: false,
    news: seed.news.slice(),
    newsUpdatedAt: null,
    newsLive: false,
    newsLoading: false,
    forum: { cat: "all", q: "", sort: "new", tag: "" },
    newsFilter: { cat: "all", q: "", sort: "new" },
    distroFilter: "all",
    profileTab: "threads",
    composerTags: [],
    pending: null,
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
      day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
    }).format(date);
  };

  const shortDate = (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
  };

  const profileOf = (id) => S.getProfile(id);

  const avatar = (profile, size) => {
    const p = profile || { name: "?" };
    const initial = String(p.name || "?").trim().charAt(0).toUpperCase();
    return `<span class="avatar${size ? ` ${size}` : ""}" aria-hidden="true">${esc(initial)}</span>`;
  };

  const roleLabel = (role) => ({ admin: "админ", moderator: "модератор", member: "участник" })[role] || "участник";
  const roleBadge = (role) => {
    if (role === "admin") return `<span class="badge badge--admin">admin</span>`;
    if (role === "moderator") return `<span class="badge">mod</span>`;
    return "";
  };

  const categoryName = (id) => catMap.get(id)?.name || id;
  const newsCatName = (id) => newsCatMap.get(id)?.name || "Новости";

  const safeUrl = (url) => {
    try {
      const parsed = new URL(url, location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (error) { /* noop */ }
    return "#";
  };

  const external = (url, label, cls) =>
    `<a class="${cls || ""}" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label} ${icon("i-external")}</a>`;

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

    return escaped.split(/\n{2,}/).map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      if (/^@@CODEBLOCK\d+@@$/.test(trimmed)) return trimmed;
      if (/^###\s+/.test(trimmed)) return `<h3>${inline(trimmed.replace(/^###\s+/, ""))}</h3>`;
      if (/^&gt;\s+/.test(trimmed)) return `<blockquote>${inline(trimmed.replace(/^&gt;\s+/gm, ""))}</blockquote>`;
      const lines = trimmed.split("\n");
      const listLines = lines.filter((line) => /^([-*]|\d+\.)\s+/.test(line));
      if (listLines.length === lines.length && lines.length) {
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
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function requireAuth(message) {
    if (state.user) return true;
    openAuth("login");
    if (message) toast(message, "info");
    return false;
  }

  function syncLock() {
    document.body.classList.toggle("is-locked", modalRoot.classList.contains("open"));
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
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

  const emptyState = (title, text, action, iconName) => `
    <div class="empty-state">
      ${icon(iconName || "i-message")}
      <h2>${esc(title)}</h2>
      <p>${esc(text)}</p>
      ${action || ""}
    </div>`;

  const plainText = (value) => String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  /* ============================================================
     Data / news
     ============================================================ */

  function normalizeNewsItem(item, index) {
    const category = newsCatMap.has(item.category) ? item.category : "distro";
    return {
      id: String(item.id || `news-${index}`),
      title: plainText(item.title || "Без заголовка").slice(0, 240),
      excerpt: plainText(item.excerpt || item.summary || "").slice(0, 400),
      lede: plainText(item.lede || item.summary || item.excerpt || "").slice(0, 1200),
      points: Array.isArray(item.points) ? item.points.filter(Boolean).slice(0, 6) : [],
      category,
      source: String(item.source || "Linux"),
      sourceUrl: safeUrl(item.sourceUrl || item.url || "#"),
      url: safeUrl(item.url || item.sourceUrl || "#"),
      date: item.date && !Number.isNaN(new Date(item.date).getTime()) ? new Date(item.date).toISOString() : new Date().toISOString(),
      readTime: Number(item.readTime) || 3,
      tags: Array.isArray(item.tags) ? item.tags.filter(Boolean).slice(0, 5) : [],
      curated: Boolean(item.curated)
    };
  }

  async function loadNews(options) {
    const opts = options || {};
    if (state.newsLoading) return;
    state.newsLoading = true;
    const btn = $('[data-action="refresh-news"]');
    if (opts.manual && btn) btn.classList.add("is-loading");
    try {
      const response = await fetch(`${cfg.newsUrl || "data/news.json"}?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("news fetch failed");
      const payload = await response.json();
      const items = Array.isArray(payload) ? payload : payload.items;
      if (!Array.isArray(items) || !items.length) throw new Error("empty news");
      state.news = items.map(normalizeNewsItem).sort((a, b) => new Date(b.date) - new Date(a.date));
      state.newsUpdatedAt = payload.updatedAt || state.news[0].date;
      state.newsLive = true;
      if (opts.manual) toast("Новости обновлены");
    } catch (error) {
      state.newsLive = false;
      if (opts.manual) toast("Не удалось обновить ленту", "error");
    } finally {
      state.newsLoading = false;
      if (opts.manual && btn) btn.classList.remove("is-loading");
      if (state.route.name === "forum") {
        refreshCommunitySidebar();
        refreshWorldStrip();
        const newsStat = $('[data-stat="news"]');
        if (newsStat) newsStat.textContent = num(state.news.length);
      }
      if (state.route.name === "news") {
        renderNewsResults();
        updateNewsMeta();
      }
    }
  }

  function filteredNews() {
    const filter = state.newsFilter;
    let list = state.news.slice();
    if (filter.cat !== "all") list = list.filter((item) => item.category === filter.cat);
    if (filter.q.trim()) {
      const q = filter.q.trim().toLowerCase();
      list = list.filter((item) => `${item.title} ${item.excerpt} ${item.source} ${item.tags.join(" ")}`.toLowerCase().includes(q));
    }
    if (filter.sort === "old") list.sort((a, b) => new Date(a.date) - new Date(b.date));
    else list.sort((a, b) => new Date(b.date) - new Date(a.date));
    return list;
  }

  /* ============================================================
     Chrome
     ============================================================ */

  function renderAuthArea() {
    const area = $("#authArea");
    if (!area) return;
    if (!state.ready) {
      area.innerHTML = `<span class="auth-loading" aria-hidden="true">…</span>`;
      return;
    }
    if (state.user) {
      area.innerHTML = `
        <a class="user-chip" href="#/profile" title="Профиль">
          ${avatar(state.user, "avatar--sm")}
          <span class="user-chip__name">${esc(state.user.name)}</span>
        </a>
        <button class="icon-btn user-logout" type="button" data-action="logout" aria-label="Выйти" title="Выйти">${icon("i-log-out")}</button>`;
    } else {
      area.innerHTML = `
        <button class="btn btn--ghost btn--sm auth-login" type="button" data-open-auth="login">Войти</button>
        <button class="btn btn--primary btn--sm auth-register" type="button" data-open-auth="register">Регистрация</button>`;
    }
  }

  function notificationsFor(user) {
    if (!user) return [];
    let seen = 0;
    try { seen = Number(localStorage.getItem(`moon.seen.${user.id}`)) || 0; } catch (error) { /* noop */ }
    const items = [];
    S.threads().forEach((thread) => {
      if (thread.authorId !== user.id) return;
      thread.replies.forEach((reply) => {
        if (reply.authorId === user.id) return;
        if (new Date(reply.createdAt).getTime() <= seen) return;
        items.push({ thread, reply });
      });
    });
    return items.sort((a, b) => new Date(b.reply.createdAt) - new Date(a.reply.createdAt));
  }

  function updateNotifyButton() {
    const btn = $("#notifyBtn");
    const badge = $("#notifyCount");
    if (!btn || !badge) return;
    if (!state.user) {
      btn.hidden = true;
      badge.textContent = "";
      return;
    }
    const count = notificationsFor(state.user).length;
    btn.hidden = false;
    badge.textContent = count ? String(count) : "";
    badge.classList.toggle("show", count > 0);
    btn.setAttribute("aria-label", count ? `Уведомления: ${count}` : "Уведомления");
  }

  function updateChrome() {
    renderAuthArea();
    updateNotifyButton();
    const active = state.route.name === "thread" ? "forum" : state.route.name === "user" ? "members" : state.route.name;
    $$("[data-nav]").forEach((link) => link.classList.toggle("active", link.dataset.nav === active));
    const pill = $("#memberPill");
    if (pill && state.ready) {
      const members = S.stats().members;
      pill.textContent = `${num(members)} ${plural(members, ["участник", "участника", "участников"])}`;
    }
  }

  function setTitle(title) {
    document.title = title ? `${title} — moon` : "moon — форум обо всём";
  }

  function pageWrap(inner) {
    return `<div class="page">${inner}</div>`;
  }

  function pageHead(title, text, action) {
    return `
      <header class="page-head">
        <div>
          <h1>${esc(title)}</h1>
          ${text ? `<p>${esc(text)}</p>` : ""}
        </div>
        ${action || ""}
      </header>`;
  }

  /* ============================================================
     Forum
     ============================================================ */

  const forumQuery = () => ({ category: state.forum.cat, search: state.forum.q, tag: state.forum.tag, sort: state.forum.sort });

  function forumCounts() {
    const counts = { all: S.threads().length };
    S.threads().forEach((thread) => { counts[thread.category] = (counts[thread.category] || 0) + 1; });
    return counts;
  }

  function threadRow(thread) {
    const author = profileOf(thread.authorId);
    const cat = catMap.get(thread.category) || { name: thread.category };
    const solved = thread.solved ? `<span class="solved">${icon("i-check-circle")} решено</span>` : "";
    const last = thread.replies[thread.replies.length - 1];
    const lastAuthor = last ? profileOf(last.authorId) : null;
    return `
      <a class="thread-row" style="--cat-hue:${Number(cat.hue) || 90}" href="#/thread/${encodeURIComponent(thread.id)}">
        <span class="thread-row__avatar">${avatar(author, "avatar--sm")}</span>
        <span class="thread-row__main">
          <span class="thread-row__title">
            ${thread.pinned ? icon("i-pin", "thread-icon") : ""}
            ${thread.locked ? icon("i-lock", "thread-icon") : ""}
            ${esc(thread.title)}
            ${solved}
          </span>
          <span class="thread-row__preview">${esc(thread.excerpt || "")}</span>
          <span class="thread-row__meta">
            <span>${esc(cat.name)}</span>
            <span>${esc(author?.name || "участник")}</span>
            <span>${relativeTime(thread.createdAt)}</span>
            ${thread.tags.length ? `<span class="thread-row__tags">${thread.tags.slice(0, 3).map((tag) => `#${esc(tag)}`).join(" ")}</span>` : ""}
          </span>
        </span>
        <span class="thread-row__side">
          <span class="thread-row__count">
            <b>${num(thread.replies.length)}</b>
            <span>${plural(thread.replies.length, ["ответ", "ответа", "ответов"])}</span>
          </span>
          <span class="thread-row__views">${icon("i-eye")} ${num(thread.views)}</span>
          ${last ? `<span class="thread-row__last">${esc(lastAuthor?.name || "участник")} · ${relativeTime(last.createdAt)}</span>` : ""}
        </span>
      </a>`;
  }

  function renderForumResults() {
    const container = $("#forumResults");
    if (!container) return;
    const list = S.listThreads(forumQuery());
    container.innerHTML = list.length
      ? list.map(threadRow).join("")
      : emptyState(
        state.forum.tag ? `Нет тем с #${state.forum.tag}` : "Пока нет тем",
        state.forum.tag
          ? "Создайте тему с этим тегом — или выберите другой интерес."
          : "Форум только открылся. Создайте первую тему — вопрос, наблюдение или рассказ о своей системе.",
        `<button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button>`
      );
    const count = $("#forumCount");
    if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["тема", "темы", "тем"])}`;
    const mode = $("#forumMode");
    if (mode) mode.textContent = state.forum.tag ? `#${state.forum.tag}` : state.forum.q ? "поиск" : "лента";
    $$("[data-forum-cat]").forEach((chip) => chip.classList.toggle("active", !state.forum.tag && chip.dataset.forumCat === state.forum.cat));
    $$("[data-forum-tag]").forEach((chip) => chip.classList.toggle("active", chip.dataset.forumTag === state.forum.tag));
  }

  function communitySidebar() {
    const stats = S.stats();
    const members = S.members().slice(0, 5);
    const broad = state.news.filter((item) => ["gaming", "cinema", "music", "tech", "general"].includes(item.category));
    const news = (broad.length >= 3 ? broad : state.news).slice(0, 3);
    const shareUrl = encodeURIComponent(`${location.origin}${location.pathname}#/forum`);
    const shareText = encodeURIComponent("moon — форум обо всём");
    return `
      <aside class="side" aria-label="О сообществе">
        <section class="side-card">
          <h2>Сообщество</h2>
          <div class="side-big">${num(stats.members)}<span>зарегистрировано</span></div>
          <div class="side-stats">
            <span><b>${num(stats.threads)}</b> ${plural(stats.threads, ["тема", "темы", "тем"])}</span>
            <span><b>${num(stats.replies)}</b> ${plural(stats.replies, ["ответ", "ответа", "ответов"])}</span>
            <span><b>${num(state.news.length)}</b> ${plural(state.news.length, ["новость", "новости", "новостей"])}</span>
          </div>
        </section>

        <section class="side-card">
          <h2>Участники</h2>
          ${members.length ? members.map((member) => `
            <a class="side-member" href="#/user/${encodeURIComponent(member.id)}">
              ${avatar(member, "avatar--sm")}
              <span><b>${esc(member.name)}</b><small>${esc(member.distro || "Linux")}</small></span>
              ${member.role !== "member" ? `<em>${roleLabel(member.role)}</em>` : ""}
            </a>`).join("") : `<p class="side-empty">Пока никого. Станьте первым.</p>`}
        </section>

        <section class="side-card">
          <h2>Новости</h2>
          ${news.map((item) => `
            <button class="side-news" type="button" data-article="${esc(item.id)}">
              <span>${esc(item.source)}</span>
              <b>${esc(item.title)}</b>
            </button>`).join("")}
        </section>

        <section class="side-card">
          <h2>Сети</h2>
          <div class="social-links">
            <a class="social-link" href="https://t.me/share/url?url=${shareUrl}&text=${shareText}" target="_blank" rel="noopener">Telegram</a>
            <a class="social-link" href="https://vk.com/share.php?url=${shareUrl}&title=${shareText}" target="_blank" rel="noopener">VK</a>
            <a class="social-link" href="https://twitter.com/intent/tweet?url=${shareUrl}&text=${shareText}" target="_blank" rel="noopener">X</a>
            <a class="social-link" href="https://wa.me/?text=${shareText}%20${shareUrl}" target="_blank" rel="noopener">WhatsApp</a>
            <a class="social-link" href="${esc(cfg.githubUrl || "https://github.com/Monadei/moon")}" target="_blank" rel="noopener">GitHub</a>
            <button class="social-link" type="button" data-action="copy-site-link">Скопировать</button>
          </div>
        </section>
      </aside>`;
  }

  function refreshCommunitySidebar() {
    const side = $(".side");
    if (side) side.outerHTML = communitySidebar();
  }

  function forumRail(counts) {
    const tagCounts = {};
    S.threads().forEach((thread) => thread.tags.forEach((tag) => {
      const key = String(tag).toLowerCase();
      tagCounts[key] = (tagCounts[key] || 0) + 1;
    }));
    const interests = ["Игры", "Кино", "Музыка", "Технологии", "Жизнь", "Железо"];
    return `
      <aside class="forum-rail" aria-label="Разделы форума">
        <h2>Разделы</h2>
        <button class="rail-item${!state.forum.tag && state.forum.cat === "all" ? " active" : ""}" type="button" data-forum-cat="all">
          ${icon("i-grid")} <span>Все темы</span> <b>${counts.all || 0}</b>
        </button>
        ${seed.categories.map((cat) => `
          <button class="rail-item${!state.forum.tag && state.forum.cat === cat.id ? " active" : ""}" type="button" data-forum-cat="${cat.id}" title="${esc(cat.desc)}" style="--cat-hue:${Number(cat.hue) || 90}">
            ${icon(cat.icon)} <span>${esc(cat.name)}</span> <b>${counts[cat.id] || 0}</b>
          </button>`).join("")}
        <div class="rail-sep"></div>
        <h2>Интересы</h2>
        ${interests.map((tag) => `
          <button class="rail-item${state.forum.tag === tag ? " active" : ""}" type="button" data-forum-tag="${esc(tag)}">
            ${icon("i-tag")} <span>${esc(tag)}</span> ${tagCounts[tag.toLowerCase()] ? `<b>${tagCounts[tag.toLowerCase()]}</b>` : ""}
          </button>`).join("")}
        <div class="rail-sep"></div>
        <a class="rail-item" href="#/members">${icon("i-users")} <span>Участники</span> <b>${num(S.stats().members)}</b></a>
        <button class="rail-item" type="button" data-open-rules>${icon("i-shield")} <span>Правила</span></button>
      </aside>`;
  }

  function worldNews() {
    const broad = state.news.filter((item) => ["gaming", "cinema", "music", "tech", "general"].includes(item.category));
    return (broad.length ? broad : state.news).slice(0, 3);
  }

  function worldStrip() {
    return `
      <section class="world-strip">
        <div class="world-strip__head">
          <h2>Свежее обо всём</h2>
          <a href="#/news">Все новости ${icon("i-chevron-right")}</a>
        </div>
        <div class="world-grid">
          ${worldNews().map((item) => `
            <button class="world-card" type="button" data-article="${esc(item.id)}">
              <span class="world-card__cat" data-cat="${esc(item.category)}">${esc(newsCatName(item.category))}</span>
              <b>${esc(item.title)}</b>
              <span class="world-card__meta">${esc(item.source)} · ${shortDate(item.date)}</span>
            </button>`).join("")}
        </div>
      </section>`;
  }

  function refreshWorldStrip() {
    const strip = $(".world-strip");
    if (strip) strip.outerHTML = worldStrip();
  }

  function renderForumPage() {
    const counts = forumCounts();
    const list = S.listThreads(forumQuery());
    const stats = S.stats();
    return pageWrap(`
      <section class="forum-hero">
        <div class="forum-hero__copy">
          <span class="eyebrow">moon / community</span>
          <h1>Форум</h1>
          <p>Живое сообщество обо всём: Linux, игры, кино, техника и жизнь. Без фейковых аккаунтов.</p>
          <p class="forum-hero__note">${state.user ? `Вы вошли как ${esc(state.user.name)} — пишите в любой раздел.` : "Регистрация бесплатная: после неё можно писать в любой раздел."}</p>
          <div class="forum-hero__stats">
            <div><b>${num(stats.members)}</b><span>${plural(stats.members, ["участник", "участника", "участников"])}</span></div>
            <div><b>${num(stats.threads)}</b><span>${plural(stats.threads, ["тема", "темы", "тем"])}</span></div>
            <div><b>${num(stats.replies)}</b><span>${plural(stats.replies, ["ответ", "ответа", "ответов"])}</span></div>
            <div><b data-stat="news">${num(state.news.length)}</b><span>${plural(state.news.length, ["новость", "новости", "новостей"])}</span></div>
          </div>
        </div>
        <div class="forum-hero__actions">
          <button class="btn btn--primary" type="button" data-action="open-composer">${icon("i-plus")} Новая тема</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="copy-site-link">${icon("i-copy")} Пригласить</button>
        </div>
      </section>

      <div class="forum-layout forum-layout--three">
        ${forumRail(counts)}
        <div class="forum-main">
          <div class="forum-controls">
            <div class="chip-row forum-mobile-cats" role="group" aria-label="Разделы">
              <button class="chip${state.forum.cat === "all" ? " active" : ""}" type="button" data-forum-cat="all">Все <span>${counts.all || 0}</span></button>
              ${seed.categories.map((cat) => `
                <button class="chip${state.forum.cat === cat.id ? " active" : ""}" type="button" data-forum-cat="${cat.id}">
                  ${esc(cat.name)} <span>${counts[cat.id] || 0}</span>
                </button>`).join("")}
            </div>
            <div class="chip-row forum-tag-row" role="group" aria-label="Интересы">
              ${["Игры", "Кино", "Музыка", "Технологии", "Жизнь", "Железо"].map((tag) => `
                <button class="chip chip--tag${state.forum.tag === tag ? " active" : ""}" type="button" data-forum-tag="${esc(tag)}">#${esc(tag)}</button>`).join("")}
            </div>
            <div class="forum-tools">
              <label class="search-field">
                ${icon("i-search")}
                <input id="forumSearch" type="search" placeholder="Найти тему" value="${esc(state.forum.q)}" autocomplete="off">
              </label>
              <span class="select-wrap">
                <select id="forumSort" aria-label="Сортировка">
                  <option value="new"${state.forum.sort === "new" ? " selected" : ""}>Новые</option>
                  <option value="popular"${state.forum.sort === "popular" ? " selected" : ""}>Популярные</option>
                  <option value="discussed"${state.forum.sort === "discussed" ? " selected" : ""}>Обсуждаемые</option>
                </select>
                ${icon("i-chevron-down")}
              </span>
            </div>
          </div>
          <div class="list-meta">
            <span id="forumCount">${num(list.length)} ${plural(list.length, ["тема", "темы", "тем"])}</span>
            <span id="forumMode">${state.forum.tag ? `#${esc(state.forum.tag)}` : state.forum.q ? "поиск" : "лента"}</span>
          </div>
          <div class="thread-list" id="forumResults">
            ${list.length ? list.map(threadRow).join("") : emptyState(
              "Пока нет тем",
              "Форум только открылся. Создайте первую тему — вопрос, наблюдение или рассказ о своей системе.",
              `<button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button>`
            )}
          </div>
          ${stats.threads < 3 ? `
            <div class="forum-start">
              <div>
                <h2>Форум только открывается</h2>
                <p>Здесь пока ${num(stats.threads)} ${plural(stats.threads, ["тема", "темы", "тем"])}. Создайте свою или пригласите друга — так сообщество и начинается.</p>
              </div>
              <div class="forum-start__actions">
                <button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Новая тема</button>
                <button class="btn btn--ghost btn--sm" type="button" data-action="copy-site-link">${icon("i-copy")} Пригласить</button>
              </div>
            </div>` : ""}
        </div>
        ${communitySidebar()}
      </div>
      ${worldStrip()}
    `);
  }

  /* ============================================================
     Thread
     ============================================================ */

  function threadSidebar(thread) {
    const author = profileOf(thread.authorId);
    const stats = S.userStats(thread.authorId);
    const related = S.threads()
      .filter((item) => item.id !== thread.id && item.category === thread.category)
      .slice(0, 4);
    return `
      <aside class="thread-side" aria-label="О теме">
        <section class="side-card">
          <h2>Автор</h2>
          <a class="thread-author" href="#/user/${encodeURIComponent(thread.authorId)}">
            ${avatar(author, "avatar--lg")}
            <span><b>${esc(author?.name || "участник")}</b><small>${esc(author?.distro || "Linux")} ${roleBadge(author?.role)}</small></span>
          </a>
          <p class="thread-author__bio">${esc(author?.bio || "Пока без био.")}</p>
          <div class="side-stats">
            <span><b>${num(stats.threads)}</b> ${plural(stats.threads, ["тема", "темы", "тем"])}</span>
            <span><b>${num(stats.replies)}</b> ${plural(stats.replies, ["ответ", "ответа", "ответов"])}</span>
          </div>
        </section>
        <section class="side-card">
          <h2>О теме</h2>
          <div class="thread-facts">
            <span><b>${num(thread.replies.length)}</b> ответов</span>
            <span><b>${num(thread.views)}</b> просмотров</span>
            <span><b>${shortDate(thread.createdAt)}</b> создана</span>
            <span><b>${esc(categoryName(thread.category))}</b> раздел</span>
          </div>
        </section>
        <section class="side-card">
          <h2>Похожие темы</h2>
          ${related.length ? related.map((item) => `<a class="side-news" href="#/thread/${encodeURIComponent(item.id)}"><span>${esc(categoryName(item.category))}</span><b>${esc(item.title)}</b></a>`).join("") : `<p class="side-empty">В этом разделе пока нет других тем.</p>`}
        </section>
        <section class="side-card">
          <h2>Правила</h2>
          <p class="side-empty">Уважайте выбор дистрибутива и помогайте по делу.</p>
          <button class="text-btn" type="button" data-open-rules style="padding-left:0">${icon("i-shield")} Кодекс клуба</button>
        </section>
      </aside>`;
  }

  function renderThreadPage(threadId) {
    const thread = S.getThread(threadId);
    if (!thread) return renderNotFound();
    const author = profileOf(thread.authorId);
    const cat = catMap.get(thread.category) || { name: thread.category };
    const user = state.user;
    const liked = Boolean(user && thread.likedBy.includes(user.id));
    const saved = Boolean(user && S.isBookmarked(thread.id, user.id));
    const canSolve = Boolean(user && (user.id === thread.authorId || S.canModerate(user)));
    const isMod = S.canModerate(user);
    const canEdit = Boolean(user && (user.id === thread.authorId || isMod));

    return pageWrap(`
      <div class="thread-layout">
        <div class="thread-main">
          <div class="breadcrumbs">
            <a href="#/forum">Форум</a>
            ${icon("i-chevron-right")}
            <a href="#/forum?cat=${esc(thread.category)}">${esc(cat.name)}</a>
          </div>

          <article class="thread-view">
            <div class="thread-kicker">
              <span class="badge" style="--cat-hue:${Number(cat.hue) || 90}">${esc(cat.name)}</span>
              ${thread.pinned ? `<span class="badge">${icon("i-pin")} закреплено</span>` : ""}
              ${thread.locked ? `<span class="badge">${icon("i-lock")} закрыто</span>` : ""}
              ${thread.solved ? `<span class="badge badge--solved">${icon("i-check-circle")} решено</span>` : ""}
            </div>
            <h1>${esc(thread.title)}</h1>
            <div class="thread-byline">
              ${avatar(author, "avatar--sm")}
              <a href="#/user/${encodeURIComponent(thread.authorId)}">${esc(author?.name || "участник")}</a>
              ${roleBadge(author?.role)}
              <span class="dot">·</span>
              <span>${fullDate(thread.createdAt)}</span>
              <span class="dot">·</span>
              <span>${icon("i-eye")} ${num(thread.views)}</span>
            </div>

            <div class="thread-content">${renderMarkdown(thread.body)}</div>

            <div class="thread-tags">
              ${thread.tags.map((tag) => `<a class="tag" href="#/forum?q=${encodeURIComponent(tag)}">#${esc(tag)}</a>`).join("")}
            </div>

            <div class="thread-actions">
              <button class="text-btn${liked ? " active" : ""}" type="button" data-action="like-thread" data-id="${esc(thread.id)}">
                ${icon("i-heart")} <span class="js-like-count">${num(thread.likedBy.length)}</span>
              </button>
              <button class="text-btn${saved ? " active" : ""}" type="button" data-action="save-thread" data-id="${esc(thread.id)}">
                ${icon("i-bookmark")} <span class="js-save-label">${saved ? "Сохранено" : "Сохранить"}</span>
              </button>
              <button class="text-btn" type="button" data-action="copy-link" data-id="${esc(thread.id)}">
                ${icon("i-copy")} Поделиться
              </button>
              ${canEdit ? `<button class="text-btn" type="button" data-action="edit-thread" data-id="${esc(thread.id)}">${icon("i-edit")} Изменить</button>` : ""}
              ${isMod ? `
                <span class="thread-actions__spacer"></span>
                <button class="text-btn" type="button" data-action="pin-thread" data-id="${esc(thread.id)}">${icon("i-pin")} ${thread.pinned ? "Открепить" : "Закрепить"}</button>
                <button class="text-btn" type="button" data-action="lock-thread" data-id="${esc(thread.id)}">${icon("i-lock")} ${thread.locked ? "Открыть" : "Закрыть"}</button>` : ""}
              ${canEdit ? `<button class="text-btn text-btn--danger" type="button" data-action="delete-thread" data-id="${esc(thread.id)}">${icon("i-trash")}</button>` : ""}
            </div>
          </article>

          <section class="replies" id="replies">
            <div class="replies-head">
              <h2>Ответы <span>${num(thread.replies.length)}</span></h2>
              ${thread.locked ? `<span class="muted">тема закрыта</span>` : ""}
            </div>
            ${thread.replies.length ? thread.replies.map((reply) => renderReply(thread, reply, canSolve)).join("") : `
              <div class="empty-replies">Пока никто не ответил. Будьте первым.</div>`}
          </section>

          ${renderReplyComposer(thread)}
        </div>
        ${threadSidebar(thread)}
      </div>
    `);
  }

  function renderReply(thread, reply, canSolve) {
    const author = profileOf(reply.authorId);
    const liked = Boolean(state.user && reply.likedBy?.includes(state.user.id));
    const canEdit = Boolean(state.user && (state.user.id === reply.authorId || S.canModerate(state.user)));
    return `
      <article class="reply" id="reply-${esc(reply.id)}">
        ${avatar(author, "avatar--sm")}
        <div class="reply__body">
          <div class="reply__head">
            <a href="#/user/${encodeURIComponent(reply.authorId)}"><b>${esc(author?.name || "участник")}</b></a>
            ${roleBadge(author?.role)}
            <span>${relativeTime(reply.createdAt)}</span>
            ${reply.editedAt ? `<span>изменено</span>` : ""}
            ${reply.solution ? `<span class="solved">${icon("i-check-circle")} решение</span>` : ""}
          </div>
          <div class="reply__text">${renderMarkdown(reply.body)}</div>
          <div class="reply__actions">
            <button class="text-btn${liked ? " active" : ""}" type="button" data-action="like-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">
              ${icon("i-heart")} <span class="js-reply-like">${num(reply.likedBy?.length || 0)}</span>
            </button>
            ${state.user ? `<button class="text-btn" type="button" data-action="quote-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">${icon("i-quote")} Цитировать</button>` : ""}
            ${canSolve ? `<button class="text-btn" type="button" data-action="solve-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">${icon("i-check-circle")} ${reply.solution ? "снять решение" : "решение"}</button>` : ""}
            ${canEdit ? `<button class="text-btn" type="button" data-action="edit-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">${icon("i-edit")} Изменить</button>` : ""}
            ${canEdit ? `<button class="text-btn text-btn--danger" type="button" data-action="delete-reply" data-thread="${esc(thread.id)}" data-reply="${esc(reply.id)}">${icon("i-trash")}</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  function renderReplyComposer(thread) {
    if (!state.user) {
      return `
        <div class="composer-cta">
          <p>Войдите, чтобы ответить в теме.</p>
          <div>
            <button class="btn btn--primary btn--sm" type="button" data-open-auth="login">Войти</button>
            <button class="btn btn--ghost btn--sm" type="button" data-open-auth="register">Регистрация</button>
          </div>
        </div>`;
    }
    if (thread.locked) {
      return `<div class="composer-cta"><p>Тема закрыта. Новые ответы не принимаются.</p></div>`;
    }
    return `
      <form class="composer" id="replyForm" data-thread="${esc(thread.id)}">
        <div class="composer__label">Ответить как <b>${esc(state.user.name)}</b></div>
        <textarea name="body" id="replyBody" placeholder="Напишите ответ…" aria-label="Ответ" required></textarea>
        <div class="composer__actions">
          <span class="hint">Ctrl+Enter — отправить</span>
          <button class="btn btn--primary btn--sm" type="submit">${icon("i-send")} Ответить</button>
        </div>
      </form>`;
  }

  /* ============================================================
     News
     ============================================================ */

  function newsRow(item) {
    const saved = S.isNewsBookmarked(item.id, state.user?.id);
    return `
      <article class="news-row" data-article="${esc(item.id)}" tabindex="0" role="link" aria-label="${esc(item.title)}">
        <time class="news-row__date">${esc(shortDate(item.date))}</time>
        <div class="news-row__main">
          <div class="news-row__meta" data-cat="${esc(item.category)}">${esc(item.source)} · ${esc(newsCatName(item.category))}</div>
          <h3>${esc(item.title)}</h3>
          ${item.excerpt ? `<p>${esc(item.excerpt)}</p>` : ""}
        </div>
        <button class="icon-btn news-row__save${saved ? " active" : ""}" type="button" data-action="save-news" data-id="${esc(item.id)}" aria-label="Сохранить новость">
          ${icon("i-bookmark")}
        </button>
      </article>`;
  }

  function renderNewsResults() {
    const container = $("#newsResults");
    if (!container) return;
    const list = filteredNews();
    const counts = { all: state.news.length };
    state.news.forEach((item) => { counts[item.category] = (counts[item.category] || 0) + 1; });
    container.innerHTML = list.length
      ? list.map(newsRow).join("")
      : emptyState("Ничего не нашлось", "Попробуйте другой запрос или сбросьте фильтр.", `<button class="btn btn--ghost btn--sm" type="button" data-action="reset-news-filter">Сбросить</button>`, "i-search");
    const count = $("#newsCount");
    if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["материал", "материала", "материалов"])}`;
    $$("[data-news-cat]").forEach((chip) => {
      const badge = chip.querySelector("span");
      if (badge) badge.textContent = String(counts[chip.dataset.newsCat] || 0);
      chip.classList.toggle("active", chip.dataset.newsCat === state.newsFilter.cat);
    });
  }

  function updateNewsMeta() {
    const el = $("#newsUpdated");
    if (!el) return;
    const stamp = state.newsUpdatedAt ? relativeTime(state.newsUpdatedAt) : "недавно";
    el.textContent = state.newsLive ? `обновлено ${stamp}` : "сохранённая лента";
  }

  function renderNewsPage() {
    const counts = { all: state.news.length };
    state.news.forEach((item) => { counts[item.category] = (counts[item.category] || 0) + 1; });
    return pageWrap(`
      ${pageHead(
        "Новости",
        "Linux, игры, кино, музыка, техника и всё остальное. Кураторская подборка и автоматическая RSS-лента.",
        `<button class="btn btn--ghost btn--sm" type="button" data-action="refresh-news">${icon("i-refresh")} Обновить</button>`
      )}
      <div class="forum-controls">
        <div class="chip-row" role="group" aria-label="Категории новостей">
          ${seed.newsCategories.map((cat) => `
            <button class="chip${state.newsFilter.cat === cat.id ? " active" : ""}" type="button" data-news-cat="${cat.id}">
              ${esc(cat.name)} <span>${counts[cat.id] || 0}</span>
            </button>`).join("")}
        </div>
        <div class="forum-tools">
          <label class="search-field">
            ${icon("i-search")}
            <input id="newsSearch" type="search" placeholder="Поиск новостей" value="${esc(state.newsFilter.q)}" autocomplete="off">
          </label>
          <span class="select-wrap">
            <select id="newsSort" aria-label="Сортировка новостей">
              <option value="new"${state.newsFilter.sort === "new" ? " selected" : ""}>Новые</option>
              <option value="old"${state.newsFilter.sort === "old" ? " selected" : ""}>Старые</option>
            </select>
            ${icon("i-chevron-down")}
          </span>
        </div>
      </div>
      <div class="list-meta">
        <span id="newsCount">${num(filteredNews().length)} ${plural(filteredNews().length, ["материал", "материала", "материалов"])}</span>
        <span id="newsUpdated">${state.newsLive ? `обновлено ${relativeTime(state.newsUpdatedAt)}` : "сохранённая лента"}</span>
      </div>
      <div class="news-list" id="newsResults">
        ${filteredNews().map(newsRow).join("")}
      </div>
    `);
  }

  /* ============================================================
     Distros
     ============================================================ */

  const distroFilters = [
    { id: "all", name: "Все" },
    { id: "beginner", name: "Новичкам" },
    { id: "balanced", name: "Баланс" },
    { id: "hard", name: "Хардкор" },
    { id: "rolling", name: "Rolling" },
    { id: "stable", name: "Стабильные" }
  ];

  function filteredDistros() {
    const all = seed.distros.slice();
    switch (state.distroFilter) {
      case "beginner": return all.filter((item) => item.difficulty <= 2);
      case "balanced": return all.filter((item) => item.difficulty === 3);
      case "hard": return all.filter((item) => item.difficulty >= 4);
      case "rolling": return all.filter((item) => item.model.toLowerCase().includes("rolling"));
      case "stable": return all.filter((item) => !item.model.toLowerCase().includes("rolling"));
      default: return all;
    }
  }

  function distroRow(distro) {
    const dots = Array.from({ length: 5 }, (_, index) => `<i class="${index < distro.difficulty ? "on" : ""}"></i>`).join("");
    return `
      <article class="distro-row" data-distro="${esc(distro.id)}" tabindex="0" role="button" aria-label="${esc(distro.name)}">
        <span class="distro-row__logo">${esc(distro.logo)}</span>
        <div class="distro-row__main">
          <h3>${esc(distro.name)}</h3>
          <p>${esc(distro.tagline)}</p>
          <div class="distro-row__meta">
            <span>${esc(distro.model)}</span>
            <span>${esc(distro.pkg)}</span>
            <span class="difficulty" title="Сложность">${dots}</span>
          </div>
        </div>
        ${icon("i-chevron-right")}
      </article>`;
  }

  function renderDistrosPage() {
    const list = filteredDistros();
    return pageWrap(`
      ${pageHead(
        "Дистрибутивы",
        "Каталог без религии: сложность, модель обновлений и кому это подходит.",
        ""
      )}
      <div class="forum-controls">
        <div class="chip-row" role="group" aria-label="Фильтр дистрибутивов">
          ${distroFilters.map((filter) => `<button class="chip${state.distroFilter === filter.id ? " active" : ""}" type="button" data-distro-filter="${filter.id}">${esc(filter.name)}</button>`).join("")}
        </div>
        <span class="muted" id="distroCount">${num(list.length)} ${plural(list.length, ["система", "системы", "систем"])}</span>
      </div>
      <div class="distro-list" id="distroGrid">
        ${list.map(distroRow).join("")}
      </div>
    `);
  }

  /* ============================================================
     Profile
     ============================================================ */

  function profileTabCounts(user) {
    const ids = S.savedThreadIds(user.id);
    const replies = S.threads().reduce((sum, thread) => sum + thread.replies.filter((reply) => reply.authorId === user.id).length, 0);
    return {
      threads: S.threads().filter((thread) => thread.authorId === user.id).length,
      replies,
      saved: ids.length,
      news: S.savedNewsIds(user.id).length
    };
  }

  function renderProfileContent(user) {
    if (state.profileTab === "replies") {
      const replies = [];
      S.threads().forEach((thread) => {
        thread.replies.forEach((reply) => {
          if (reply.authorId === user.id) replies.push({ thread, reply });
        });
      });
      replies.sort((a, b) => new Date(b.reply.createdAt) - new Date(a.reply.createdAt));
      if (!replies.length) return emptyState("Вы ещё не отвечали", "Найдите тему, где можете помочь.");
      return `<div class="list">${replies.map(({ thread, reply }) => `
        <a class="thread-row thread-row--simple" href="#/thread/${encodeURIComponent(thread.id)}?reply=${encodeURIComponent(reply.id)}">
          <span class="thread-row__main">
            <span class="thread-row__title">${esc(thread.title)}</span>
            <span class="thread-row__meta"><span>${relativeTime(reply.createdAt)}</span><span>${esc(reply.body.replace(/[*`#>]/g, "").slice(0, 120))}</span></span>
          </span>
        </a>`).join("")}</div>`;
    }
    if (state.profileTab === "saved") {
      const list = S.listThreads({ savedIds: S.savedThreadIds(user.id) });
      if (!list.length) return emptyState("Пока пусто", "Сохраняйте темы кнопкой «Сохранить».");
      return `<div class="list">${list.map(threadRow).join("")}</div>`;
    }
    if (state.profileTab === "news") {
      const ids = S.savedNewsIds(user.id);
      const list = state.news.filter((item) => ids.includes(item.id));
      if (!list.length) return emptyState("Нет сохранённых новостей", "Нажмите закладку в карточке новости.");
      return `<div class="list">${list.map((item) => `
        <button class="thread-row thread-row--simple" type="button" data-article="${esc(item.id)}">
          <span class="thread-row__main">
            <span class="thread-row__title">${esc(item.title)}</span>
            <span class="thread-row__meta"><span>${esc(item.source)}</span><span>${shortDate(item.date)}</span></span>
          </span>
        </button>`).join("")}</div>`;
    }
    const threads = S.listThreads({ authorId: user.id, sort: "new" });
    if (!threads.length) return emptyState("Вы ещё не создавали тем", "Создайте первую тему — вопрос или наблюдение.", `<button class="btn btn--primary btn--sm" type="button" data-action="open-composer">${icon("i-plus")} Создать тему</button>`);
    return `<div class="list">${threads.map(threadRow).join("")}</div>`;
  }

  function renderProfilePage() {
    if (!state.user) {
      return pageWrap(`${pageHead("Профиль", "Аккаунт нужен, чтобы создавать темы, отвечать и сохранять.", "")}
        ${emptyState("Вы пока гость", "Зарегистрируйтесь — это займёт меньше минуты.", `
          <div class="empty-actions">
            <button class="btn btn--primary btn--sm" type="button" data-open-auth="register">Регистрация</button>
            <button class="btn btn--ghost btn--sm" type="button" data-open-auth="login">Войти</button>
          </div>`, "i-user")}`);
    }

    const user = state.user;
    const stats = S.userStats(user.id);
    const counts = profileTabCounts(user);
    const tabs = [
      { id: "threads", label: "Темы", count: counts.threads },
      { id: "replies", label: "Ответы", count: counts.replies },
      { id: "saved", label: "Сохранённое", count: counts.saved },
      { id: "news", label: "Новости", count: counts.news }
    ];

    return pageWrap(`
      <section class="profile-head">
        ${avatar(user, "avatar--lg")}
        <div class="profile-head__main">
          <div class="profile-name">${esc(user.name)} ${roleBadge(user.role)}</div>
          <p>${esc(user.bio || "Пока без био.")}</p>
          <div class="profile-meta">
            <span>${icon("i-disc")} ${esc(user.distro || "Linux")}</span>
            <span>${icon("i-calendar")} с ${new Date(user.joined).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</span>
          </div>
        </div>
        <div class="profile-head__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="edit-profile">${icon("i-edit")} Изменить</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="logout">${icon("i-log-out")} Выйти</button>
        </div>
      </section>

      <div class="profile-stats">
        <div><b>${num(stats.threads)}</b><span>тем</span></div>
        <div><b>${num(stats.replies)}</b><span>ответов</span></div>
        <div><b>${num(stats.likes)}</b><span>лайков</span></div>
        <div><b>${num(stats.answers)}</b><span>решений</span></div>
      </div>

      <div class="tabs" role="tablist">
        ${tabs.map((tab) => `
          <button class="tab${state.profileTab === tab.id ? " active" : ""}" type="button" data-profile-tab="${tab.id}">
            ${tab.label} <span>${tab.count}</span>
          </button>`).join("")}
      </div>
      <div id="profileContent">${renderProfileContent(user)}</div>
    `);
  }

  function renderMembersPage() {
    const members = S.members();
    const latest = S.listThreads({ sort: "new" }).slice(0, 5);
    return pageWrap(`
      ${pageHead(
        "Участники",
        `${num(members.length)} ${plural(members.length, ["человек", "человека", "человек"])} в сообществе. Только реальные аккаунты.`,
        `<div class="empty-actions"><button class="btn btn--ghost btn--sm" type="button" data-action="copy-site-link">${icon("i-copy")} Пригласить</button><a class="btn btn--ghost btn--sm" href="#/forum">${icon("i-message")} На форум</a></div>`
      )}
      <div class="members-grid">
        ${members.map((member) => {
          const stats = S.userStats(member.id);
          return `
            <a class="member-card" href="#/user/${encodeURIComponent(member.id)}">
              <div class="member-card__top">
                ${avatar(member, "avatar--lg")}
                <div>
                  <h2>${esc(member.name)} ${roleBadge(member.role)}</h2>
                  <p>${esc(member.distro || "Linux")}</p>
                </div>
              </div>
              <p class="member-card__bio">${esc(member.bio || "Без био.")}</p>
              <div class="member-card__stats">
                <span><b>${num(stats.threads)}</b> тем</span>
                <span><b>${num(stats.replies)}</b> ответов</span>
                <span><b>${num(stats.likes)}</b> лайков</span>
              </div>
            </a>`;
        }).join("")}
      </div>
      <h2 class="section-label">Последние темы сообщества</h2>
      <div class="list">${latest.length ? latest.map(threadRow).join("") : `<div class="empty-replies">Пока нет тем.</div>`}</div>
    `);
  }

  function renderUserPage(userId) {
    if (state.user && state.user.id === userId) return renderProfilePage();
    const profile = S.getProfile(userId);
    if (!profile || profile.id === "deleted") return renderNotFound();
    const stats = S.userStats(userId);
    const threads = S.listThreads({ authorId: userId, sort: "new" });
    const replies = [];
    S.threads().forEach((thread) => {
      thread.replies.forEach((reply) => {
        if (reply.authorId === userId) replies.push({ thread, reply });
      });
    });
    replies.sort((a, b) => new Date(b.reply.createdAt) - new Date(a.reply.createdAt));

    return pageWrap(`
      <div class="breadcrumbs">
        <a href="#/members">Участники</a>
        ${icon("i-chevron-right")}
        <span>${esc(profile.name)}</span>
      </div>
      <section class="profile-head">
        ${avatar(profile, "avatar--lg")}
        <div class="profile-head__main">
          <div class="profile-name">${esc(profile.name)} ${roleBadge(profile.role)}</div>
          <p>${esc(profile.bio || "Пока без био.")}</p>
          <div class="profile-meta">
            <span>${icon("i-disc")} ${esc(profile.distro || "Linux")}</span>
            <span>${icon("i-calendar")} с ${new Date(profile.joined).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</span>
          </div>
        </div>
      </section>
      <div class="profile-stats">
        <div><b>${num(stats.threads)}</b><span>тем</span></div>
        <div><b>${num(stats.replies)}</b><span>ответов</span></div>
        <div><b>${num(stats.likes)}</b><span>лайков</span></div>
        <div><b>${num(stats.answers)}</b><span>решений</span></div>
      </div>
      <h2 class="section-label">Темы</h2>
      <div class="list">${threads.length ? threads.map(threadRow).join("") : `<div class="empty-replies">Пока нет тем.</div>`}</div>
      <h2 class="section-label">Ответы</h2>
      <div class="list">${replies.length ? replies.slice(0, 20).map(({ thread, reply }) => `
        <a class="thread-row thread-row--simple" href="#/thread/${encodeURIComponent(thread.id)}?reply=${encodeURIComponent(reply.id)}">
          <span class="thread-row__main">
            <span class="thread-row__title">${esc(thread.title)}</span>
            <span class="thread-row__meta"><span>${relativeTime(reply.createdAt)}</span><span>${esc(reply.body.replace(/[*`#>]/g, "").slice(0, 140))}</span></span>
          </span>
        </a>`).join("") : `<div class="empty-replies">Пока нет ответов.</div>`}</div>
    `);
  }

  /* ============================================================
     Not found
     ============================================================ */

  function renderNotFound() {
    return pageWrap(`
      <div class="empty-state empty-state--404">
        <span class="big-code">404</span>
        <h2>Страница не найдена</h2>
        <p>Возможно, тема удалена или ссылка устарела.</p>
        <a class="btn btn--primary btn--sm" href="#/forum">Вернуться на форум</a>
      </div>
    `);
  }

  /* ============================================================
     Modal system
     ============================================================ */

  function openModal(html, options) {
    const opts = options || {};
    state.lastFocused = document.activeElement;
    modalRoot.innerHTML = `
      <div class="modal${opts.wide ? " modal--wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(opts.label || "Окно")}">
        <button class="modal__close" type="button" data-action="close-modal" aria-label="Закрыть">${icon("i-x")}</button>
        ${html}
      </div>`;
    modalRoot.classList.add("open");
    modalRoot.setAttribute("aria-hidden", "false");
    syncLock();
    setTimeout(() => {
      const target = modalRoot.querySelector("[autofocus]") ||
        modalRoot.querySelector("input:not([type=hidden]), textarea, select") ||
        modalRoot.querySelector(".modal__close");
      target?.focus({ preventScroll: true });
    }, 50);
  }

  function closeModal() {
    modalRoot.classList.remove("open");
    modalRoot.setAttribute("aria-hidden", "true");
    syncLock();
    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
      state.lastFocused.focus({ preventScroll: true });
    }
    setTimeout(() => {
      if (!modalRoot.classList.contains("open")) modalRoot.innerHTML = "";
    }, 160);
  }

  function openConfirm({ title, text, label, danger, onConfirm }) {
    state.confirmHandler = onConfirm;
    openModal(`
      <div class="modal-head">
        <h2>${esc(title)}</h2>
        <p>${esc(text)}</p>
      </div>
      <div class="modal-actions">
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

  function openAuth(mode) {
    if (!state.ready) {
      toast("Подключение к сообществу…", "info");
      return;
    }
    const isRegister = mode === "register";
    const adminHint = isRegister && S.members().length === 0;
    openModal(`
      <div class="auth-head">
        <span class="brand-mark brand-mark--lg" aria-hidden="true"></span>
        <h2>${isRegister ? "Создать аккаунт" : "Войти"}</h2>
        <p>${isRegister ? "Один аккаунт — темы, ответы и закладки." : "Продолжите общение."}</p>
      </div>
      <div class="auth-tabs" role="tablist">
        <button class="auth-tab${!isRegister ? " active" : ""}" type="button" data-auth-tab="login">Вход</button>
        <button class="auth-tab${isRegister ? " active" : ""}" type="button" data-auth-tab="register">Регистрация</button>
      </div>
      <form class="form" id="authForm" data-mode="${isRegister ? "register" : "login"}" novalidate>
        ${isRegister ? `
          <label class="field">
            <span>Ник</span>
            <input class="input" name="name" type="text" placeholder="tux_2026" autocomplete="username" required autofocus>
          </label>
          <label class="field">
            <span>Email</span>
            <input class="input" name="email" type="email" placeholder="you@example.com" autocomplete="email" required>
          </label>` : `
          <label class="field">
            <span>Email${S.isCloud() ? "" : " или ник"}</span>
            <input class="input" name="login" type="text" placeholder="you@example.com" autocomplete="username" required autofocus>
          </label>`}
        <label class="field">
          <span>Пароль${isRegister ? " · минимум 8 символов" : ""}</span>
          <span class="pass-wrap">
            <input class="input" id="authPassword" name="password" type="password" placeholder="••••••••" autocomplete="${isRegister ? "new-password" : "current-password"}" required>
            <button class="pass-toggle" type="button" data-action="toggle-password" data-target="authPassword" aria-label="Показать пароль">${icon("i-eye")}</button>
          </span>
        </label>
        ${isRegister ? `
          <div class="pass-meter" id="passMeter"><i></i><i></i><i></i><i></i></div>
          <label class="field">
            <span>Повторите пароль</span>
            <input class="input" name="confirm" type="password" placeholder="••••••••" autocomplete="new-password" required>
          </label>
          <label class="field">
            <span>Ваш дистрибутив</span>
            <select class="input" name="distro">
              ${seed.distros.map((distro) => `<option value="${esc(distro.name)}">${esc(distro.name)}</option>`).join("")}
              <option value="Другой Linux">Другой Linux</option>
            </select>
          </label>
          <label class="check">
            <input type="checkbox" name="accepted" required>
            <span>Принимаю кодекс клуба: уважение и аргументы.</span>
          </label>` : ""}
        <div class="form-error" id="authError">${icon("i-alert")}<span></span></div>
        <button class="btn btn--primary btn--block" type="submit">${isRegister ? "Зарегистрироваться" : "Войти"}</button>
        ${adminHint ? `<p class="hint center">Первый участник получает роль администратора.</p>` : ""}
      </form>
      <p class="auth-note">${S.isCloud()
        ? "Аккаунт хранится в Supabase и синхронизируется между устройствами."
        : "Локальный режим: аккаунт хранится в этом браузере."}</p>
    `, { label: isRegister ? "Регистрация" : "Вход" });
  }

  /* ============================================================
     Composer / profile settings
     ============================================================ */

  function addComposerTag(value) {
    const tag = String(value || "").trim().replace(/^#/, "").slice(0, 24);
    if (!tag || state.composerTags.includes(tag)) return;
    if (state.composerTags.length >= 4) { toast("Максимум 4 тега", "info"); return; }
    state.composerTags.push(tag);
    renderComposerTags();
  }

  function renderComposerTags() {
    const box = $("#composerTags");
    if (!box) return;
    box.innerHTML = state.composerTags.map((tag, index) => `
      <span class="tag-chip">#${esc(tag)} <button type="button" data-action="remove-tag" data-index="${index}" aria-label="Удалить">${icon("i-x")}</button></span>`).join("");
    const input = $("#tagInput");
    if (input) input.value = "";
  }

  function openComposer() {
    if (!state.ready) {
      toast("Подключение к сообществу…", "info");
      return;
    }
    if (!state.user) {
      state.pending = "composer";
      openAuth("register");
      toast("Сначала создайте аккаунт", "info");
      return;
    }
    state.composerTags = [];
    openModal(`
      <div class="modal-head">
        <h2>Новая тема</h2>
        <p>Чем точнее вопрос, тем быстрее ответ.</p>
      </div>
      <form class="form" id="topicForm">
        <label class="field">
          <span>Заголовок</span>
          <input class="input" name="title" type="text" maxlength="160" placeholder="Например: после обновления не грузится Wayland" required autofocus>
        </label>
        <div class="form-row">
          <label class="field">
            <span>Раздел</span>
            <select class="input" name="category">
              ${seed.categories.map((cat) => `<option value="${cat.id}">${esc(cat.name)}</option>`).join("")}
            </select>
          </label>
          <div class="field">
            <span>Теги</span>
            <div class="tag-input">
              <div id="composerTags"></div>
              <input id="tagInput" type="text" placeholder="Arch, игры, кино" maxlength="24" autocomplete="off">
            </div>
            <div class="tag-suggest">
              ${["Игры", "Кино", "Музыка", "Технологии", "Жизнь", "Железо"].map((tag) => `<button type="button" data-suggest-tag="${esc(tag)}">#${esc(tag.toLowerCase())}</button>`).join("")}
            </div>
          </div>
        </div>
        <label class="field">
          <span>Текст <small id="bodyCount">0</small></span>
          <div class="composer-tabs">
            <button class="composer-tab active" type="button" data-composer-view="write">Текст</button>
            <button class="composer-tab" type="button" data-composer-view="preview">Превью</button>
          </div>
          <textarea class="textarea" id="topicBody" name="body" maxlength="12000" placeholder="Система, ядро, что уже пробовали…" required></textarea>
          <div class="composer-preview" id="topicPreview"></div>
        </label>
        <div class="form-error" id="topicError">${icon("i-alert")}<span></span></div>
        <div class="modal-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">${icon("i-send")} Опубликовать</button>
        </div>
      </form>
    `, { label: "Новая тема", wide: true });
  }

  function openEditThread(threadId) {
    const thread = S.getThread(threadId);
    if (!thread || !state.user) return;
    if (thread.authorId !== state.user.id && !S.canModerate(state.user)) {
      toast("Недостаточно прав", "error");
      return;
    }
    state.composerTags = thread.tags.slice(0, 4);
    openModal(`
      <div class="modal-head"><h2>Редактировать тему</h2><p>${esc(categoryName(thread.category))}</p></div>
      <form class="form" id="editTopicForm" data-thread="${esc(thread.id)}">
        <label class="field">
          <span>Заголовок</span>
          <input class="input" name="title" type="text" maxlength="160" value="${esc(thread.title)}" required autofocus>
        </label>
        <label class="field">
          <span>Текст</span>
          <textarea class="textarea" name="body" maxlength="12000" required>${esc(thread.body)}</textarea>
        </label>
        <div class="form-row">
          <div class="field">
            <span>Теги</span>
            <div class="tag-input"><div id="composerTags"></div><input id="tagInput" type="text" placeholder="Arch, игры, кино" maxlength="24"></div>
            <div class="tag-suggest">
              ${["Игры", "Кино", "Музыка", "Технологии", "Жизнь", "Железо"].map((tag) => `<button type="button" data-suggest-tag="${esc(tag)}">#${esc(tag.toLowerCase())}</button>`).join("")}
            </div>
          </div>
        </div>
        <div class="form-error" id="editTopicError">${icon("i-alert")}<span></span></div>
        <div class="modal-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">Сохранить</button>
        </div>
      </form>
    `, { label: "Редактировать тему", wide: true });
    renderComposerTags();
  }

  function openEditReply(threadId, replyId) {
    const thread = S.getThread(threadId);
    const reply = thread?.replies.find((item) => item.id === replyId);
    if (!reply || !state.user) return;
    if (reply.authorId !== state.user.id && !S.canModerate(state.user)) {
      toast("Недостаточно прав", "error");
      return;
    }
    openModal(`
      <div class="modal-head"><h2>Редактировать ответ</h2></div>
      <form class="form" id="editReplyForm" data-thread="${esc(threadId)}" data-reply="${esc(replyId)}">
        <label class="field">
          <span>Ответ</span>
          <textarea class="textarea" name="body" maxlength="6000" required autofocus>${esc(reply.body)}</textarea>
        </label>
        <div class="form-error" id="editReplyError">${icon("i-alert")}<span></span></div>
        <div class="modal-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">Сохранить</button>
        </div>
      </form>
    `, { label: "Редактировать ответ" });
  }

  function quoteReply(threadId, replyId) {
    if (!state.user) {
      openAuth("login");
      return;
    }
    const thread = S.getThread(threadId);
    const reply = thread?.replies.find((item) => item.id === replyId);
    const author = reply ? profileOf(reply.authorId) : null;
    const area = $("#replyBody");
    if (!reply || !area) {
      toast("Форма ответа недоступна", "info");
      return;
    }
    const quoted = String(reply.body).split("\n").map((line) => `> ${line}`).join("\n");
    area.value = `${area.value ? `${area.value.trim()}\n\n` : ""}> **${author?.name || "участник"}:**\n${quoted}\n\n`;
    area.focus();
    area.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function openEditProfile() {
    if (!requireAuth("Войдите, чтобы изменить профиль.")) return;
    const user = state.user;
    openModal(`
      <div class="modal-head"><h2>Профиль</h2></div>
      <form class="form" id="profileForm">
        <div class="form-row">
          <label class="field"><span>Ник</span><input class="input" name="name" type="text" maxlength="24" value="${esc(user.name)}" required autofocus></label>
          <label class="field"><span>Дистрибутив</span><input class="input" name="distro" type="text" maxlength="48" value="${esc(user.distro || "")}" placeholder="Arch Linux"></label>
        </div>
        <label class="field"><span>Город</span><input class="input" name="location" type="text" maxlength="48" value="${esc(user.location || "")}" placeholder="необязательно"></label>
        <label class="field"><span>О себе</span><textarea class="textarea" name="bio" maxlength="240" placeholder="Пара слов о себе">${esc(user.bio || "")}</textarea></label>
        <div class="form-error" id="profileError">${icon("i-alert")}<span></span></div>
        <div class="modal-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="change-password">Пароль</button>
          <button class="btn btn--primary btn--sm" type="submit">Сохранить</button>
        </div>
      </form>
    `, { label: "Профиль" });
  }

  function openChangePassword() {
    if (!requireAuth("Войдите, чтобы сменить пароль.")) return;
    openModal(`
      <div class="modal-head"><h2>Сменить пароль</h2></div>
      <form class="form" id="passwordForm">
        <label class="field"><span>Текущий пароль</span><input class="input" name="oldPassword" type="password" autocomplete="current-password" required autofocus></label>
        <label class="field"><span>Новый пароль</span><input class="input" name="newPassword" type="password" autocomplete="new-password" required></label>
        <label class="field"><span>Повторите</span><input class="input" name="confirm" type="password" autocomplete="new-password" required></label>
        <div class="form-error" id="passwordError">${icon("i-alert")}<span></span></div>
        <div class="modal-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn--primary btn--sm" type="submit">Сохранить</button>
        </div>
      </form>
    `, { label: "Сменить пароль" });
  }

  /* ============================================================
     Article / distro / info / search
     ============================================================ */

  async function startDiscussion({ category, title, body, tags }) {
    if (!state.ready) {
      toast("Подключение… попробуйте ещё раз", "info");
      return;
    }
    if (!state.user) {
      state.pending = { type: "discussion", category, title, body, tags };
      openAuth("login");
      toast("Войдите — и обсуждение откроется", "info");
      return;
    }
    const existing = S.threads().find((thread) => thread.category === category && thread.title === title);
    if (existing) {
      closeModal();
      navigate(`#/thread/${encodeURIComponent(existing.id)}`);
      return;
    }
    try {
      const thread = await S.createThread({ category, title, body, tags });
      closeModal();
      toast("Обсуждение создано");
      navigate(`#/thread/${encodeURIComponent(thread.id)}`);
    } catch (error) {
      toast(error.message || "Не получилось создать тему", "error");
    }
  }

  function discussNews(id) {
    const item = state.news.find((entry) => entry.id === id);
    if (!item) return;
    startDiscussion({
      category: "news",
      title: `Обсуждение: ${item.title}`.slice(0, 160),
      body: `Обсуждаем новость «${item.title}».\n\n${item.lede || item.excerpt}\n\nИсточник: ${item.url}`,
      tags: [item.source, newsCatName(item.category)]
    });
  }

  function discussDistro(name, id) {
    const distro = distroMap.get(id);
    const title = `Обсуждение дистрибутива ${name}`.slice(0, 160);
    startDiscussion({
      category: "distros",
      title,
      body: `Обсуждаем ${name}.\n\n${distro?.description || distro?.tagline || "Расскажите, что думаете о дистрибутиве."}\n\n${distro?.url || ""}`,
      tags: [name, "дистрибутивы"]
    });
  }

  function openArticle(id) {
    const item = state.news.find((entry) => entry.id === id);
    if (!item) return;
    const saved = S.isNewsBookmarked(item.id, state.user?.id);
    openModal(`
      <div class="article-head">
        <div class="article-meta">${esc(item.source)} · ${esc(shortDate(item.date))} · ${esc(newsCatName(item.category))}</div>
        <h2>${esc(item.title)}</h2>
      </div>
      <div class="article-body">
        <p>${esc(item.lede || item.excerpt)}</p>
        ${item.points.length ? `<ul class="article-points">${item.points.map((point) => `<li>${esc(point)}</li>`).join("")}</ul>` : ""}
        <div class="article-actions">
          <button class="btn btn--ghost btn--sm${saved ? " active" : ""}" type="button" data-action="save-news" data-id="${esc(item.id)}">
            ${icon("i-bookmark")} <span class="js-save-label">${saved ? "Сохранено" : "Сохранить"}</span>
          </button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="discuss-news" data-id="${esc(item.id)}">${icon("i-message")} Обсудить в форуме</button>
          ${external(item.url, "Источник", "btn btn--primary btn--sm")}
        </div>
      </div>
    `, { label: item.title, wide: true });
  }

  function openDistro(id) {
    const distro = distroMap.get(id);
    if (!distro) return;
    const dots = Array.from({ length: 5 }, (_, index) => `<i class="${index < distro.difficulty ? "on" : ""}"></i>`).join("");
    openModal(`
      <div class="distro-modal-head">
        <span class="distro-row__logo">${esc(distro.logo)}</span>
        <div>
          <div class="article-meta">${esc(distro.model)} · ${esc(distro.pkg)}</div>
          <h2>${esc(distro.name)}</h2>
          <p>${esc(distro.tagline)}</p>
        </div>
      </div>
      <div class="article-body">
        <p>${esc(distro.description)}</p>
        <div class="distro-facts">
          <div><b>${esc(distro.model)}</b><span>обновления</span></div>
          <div><b>${esc(distro.pkg)}</b><span>пакеты</span></div>
          <div><b class="difficulty">${dots}</b><span>сложность</span></div>
        </div>
        <div class="pros-cons">
          <div><h3>Плюсы</h3><ul>${distro.pros.map((item) => `<li>${esc(item)}</li>`).join("")}</ul></div>
          <div><h3>Минусы</h3><ul>${distro.cons.map((item) => `<li>${esc(item)}</li>`).join("")}</ul></div>
        </div>
        <div class="article-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="discuss-distro" data-id="${esc(distro.id)}" data-name="${esc(distro.name)}">${icon("i-message")} Обсудить</button>
          ${external(distro.url, "Сайт", "btn btn--primary btn--sm")}
        </div>
      </div>
    `, { label: distro.name, wide: true });
  }

  function openRules() {
    openModal(`
      <div class="modal-head"><h2>Правила</h2><p>Пять пунктов, которые делают общение нормальным.</p></div>
      <div class="prose">
        <h3>1. Уважайте выбор дистрибутива</h3>
        <p>Arch не делает умнее, Ubuntu не делает глупее.</p>
        <h3>2. Помогайте по делу</h3>
        <p>Версия, ядро, окружение и логи — без «переустанови».</p>
        <h3>3. Никакого вредоносного кода</h3>
        <p>Шутки, которые ломают систему, — бан без предупреждения.</p>
        <h3>4. Один аккаунт — один голос</h3>
        <p>Без накрутки лайков и фейковых аккаунтов.</p>
        <h3>5. Берегите новичков</h3>
        <p>Все когда-то впервые видели <code>fstab</code>.</p>
      </div>
    `, { label: "Правила", wide: true });
  }

  function openAbout() {
    openModal(`
      <div class="modal-head"><h2>moon</h2><p>Живой форум обо всём.</p></div>
      <div class="prose">
        <p>Без рекламы и фейковых пользователей. Форум обо всём: темы, ответы, новости и дистрибутивы.</p>
        <p>Аккаунты и сообщения хранятся в Supabase, сайт — статика на GitHub Pages.</p>
        <p>Оформление: чёрно-белое, с характером, но без визуального шума.</p>
        <p class="muted">GitHub: <a href="https://github.com/Monadei/moon" target="_blank" rel="noopener">Monadei/moon</a></p>
      </div>
    `, { label: "О проекте", wide: true });
  }

  function openNotifications() {
    if (!state.user) {
      openAuth("login");
      toast("Войдите, чтобы видеть уведомления", "info");
      return;
    }
    const items = notificationsFor(state.user);
    openModal(`
      <div class="modal-head modal-head--row">
        <div>
          <h2>Уведомления</h2>
          <p>${items.length ? `${num(items.length)} новых` : "Новых ответов нет"}</p>
        </div>
        ${items.length ? `<button class="btn btn--ghost btn--sm" type="button" data-action="mark-notifications-read">Прочитать все</button>` : ""}
      </div>
      <div class="notification-list">
        ${items.length ? items.map(({ thread, reply }) => {
          const author = profileOf(reply.authorId);
          return `
            <a class="notification-row" href="#/thread/${encodeURIComponent(thread.id)}?reply=${encodeURIComponent(reply.id)}">
              ${avatar(author, "avatar--sm")}
              <span>
                <b>${esc(author?.name || "участник")}</b> ответил в теме
                <strong>${esc(thread.title)}</strong>
                <small>${relativeTime(reply.createdAt)}</small>
              </span>
              ${icon("i-chevron-right")}
            </a>`;
        }).join("") : `<div class="notification-empty">Здесь появятся ответы на ваши темы.</div>`}
      </div>
    `, { label: "Уведомления", wide: true });
  }

  function openSearch() {
    openModal(`
      <div class="search-modal">
        <label class="search-field search-field--large">
          ${icon("i-search")}
          <input id="globalSearch" type="search" placeholder="Темы, новости, дистрибутивы…" autocomplete="off" autofocus>
        </label>
        <div class="search-results" id="globalResults"></div>
      </div>
    `, { label: "Поиск", wide: true });
    renderSearchResults("");
  }

  function searchItems(query) {
    const q = String(query || "").trim().toLowerCase();
    const items = [];
    if (!q) {
      items.push(
        { type: "page", title: "Форум", sub: "все темы", hash: "#/forum", icon: "i-message" },
        { type: "page", title: "Новости", sub: "Linux-лента", hash: "#/news", icon: "i-newspaper" },
        { type: "page", title: "Дистрибутивы", sub: "каталог", hash: "#/distros", icon: "i-disc" },
        { type: "page", title: "Участники", sub: "люди клуба", hash: "#/members", icon: "i-users" }
      );
      S.listThreads({ sort: "new" }).slice(0, 3).forEach((thread) => {
        items.push({ type: "thread", title: thread.title, sub: categoryName(thread.category), id: thread.id, icon: "i-message" });
      });
      return items;
    }
    S.listThreads({ search: q }).slice(0, 8).forEach((thread) => {
      items.push({ type: "thread", title: thread.title, sub: categoryName(thread.category), id: thread.id, icon: "i-message" });
    });
    state.news.forEach((item) => {
      if (`${item.title} ${item.excerpt}`.toLowerCase().includes(q)) {
        items.push({ type: "news", title: item.title, sub: item.source, id: item.id, icon: "i-newspaper" });
      }
    });
    seed.distros.forEach((distro) => {
      if (`${distro.name} ${distro.tagline} ${distro.description}`.toLowerCase().includes(q)) {
        items.push({ type: "distro", title: distro.name, sub: distro.tagline, id: distro.id, icon: "i-disc" });
      }
    });
    S.members().forEach((member) => {
      if (`${member.name} ${member.distro}`.toLowerCase().includes(q)) {
        items.push({ type: "member", title: member.name, sub: member.distro || "Linux", id: member.id, icon: "i-user" });
      }
    });
    return items.slice(0, 18);
  }

  function renderSearchResults(query) {
    const container = $("#globalResults");
    if (!container) return;
    const items = searchItems(query);
    if (!items.length) {
      container.innerHTML = `<div class="search-empty">Ничего не найдено</div>`;
      return;
    }
    container.innerHTML = items.map((item) => `
      <button class="search-row" type="button" data-search-type="${item.type}" data-search-id="${esc(item.id || "")}" data-search-hash="${esc(item.hash || "")}">
        <span class="search-row__icon">${icon(item.icon)}</span>
        <span class="search-row__main"><b>${esc(item.title)}</b><small>${esc(item.sub)}</small></span>
        ${icon("i-chevron-right")}
      </button>`).join("");
  }

  /* ============================================================
     Router
     ============================================================ */

  function parseHash() {
    const raw = (location.hash || "#/forum").replace(/^#\/?/, "");
    const [pathPart, queryPart] = raw.split("?");
    const parts = pathPart.split("/").filter(Boolean);
    const query = {};
    new URLSearchParams(queryPart || "").forEach((value, key) => { query[key] = value; });
    if (!parts.length || parts[0] === "home") return { name: "forum", query };
    if (parts[0] === "thread" && parts[1]) return { name: "thread", id: decodeURIComponent(parts[1]), query };
    if (parts[0] === "user" && parts[1]) return { name: "user", id: decodeURIComponent(parts[1]), query };
    if (["forum", "news", "distros", "profile", "members"].includes(parts[0])) return { name: parts[0], query };
    return { name: "notfound", query };
  }

  function navigate(hash) {
    if (location.hash === hash) renderRoute();
    else location.hash = hash;
  }

  function renderRoute(options) {
    const opts = options || {};
    const route = parseHash();
    state.route = route;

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
    let title = "Форум";
    switch (route.name) {
      case "forum":
        html = renderForumPage();
        title = "Форум";
        break;
      case "thread":
        S.markViewed(route.id);
        html = renderThreadPage(route.id);
        title = S.getThread(route.id)?.title || "Тема";
        break;
      case "news":
        html = renderNewsPage();
        title = "Новости";
        break;
      case "distros":
        html = renderDistrosPage();
        title = "Дистрибутивы";
        break;
      case "profile":
        html = renderProfilePage();
        title = "Профиль";
        break;
      case "members":
        html = renderMembersPage();
        title = "Участники";
        break;
      case "user":
        html = renderUserPage(route.id);
        title = S.getProfile(route.id)?.name || "Участник";
        break;
      default:
        html = renderNotFound();
        title = "404";
    }

    closeModal();
    app.innerHTML = html;
    setTitle(title);
    updateChrome();
    if (!opts.preserveScroll) window.scrollTo(0, 0);

    if (route.name === "thread" && route.query.reply) {
      setTimeout(() => {
        document.getElementById(`reply-${route.query.reply}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    }
  }

  /* ============================================================
     Actions
     ============================================================ */

  function refreshNewsSaveButtons(id) {
    $$(`[data-action="save-news"][data-id="${CSS.escape(id)}"]`).forEach((btn) => {
      const saved = S.isNewsBookmarked(id, state.user?.id);
      btn.classList.toggle("active", saved);
      const text = btn.querySelector(".js-save-label");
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
      case "open-search":
        openSearch();
        break;
      case "open-notifications":
        openNotifications();
        break;
      case "mark-notifications-read":
        try { localStorage.setItem(`moon.seen.${state.user.id}`, String(Date.now())); } catch (error) { /* noop */ }
        closeModal();
        updateNotifyButton();
        toast("Уведомления прочитаны");
        break;
      case "open-composer":
        openComposer();
        break;
      case "edit-thread":
        openEditThread(el.dataset.id);
        break;
      case "edit-reply":
        openEditReply(el.dataset.thread, el.dataset.reply);
        break;
      case "quote-reply":
        quoteReply(el.dataset.thread, el.dataset.reply);
        break;
      case "delete-reply":
        openConfirm({
          title: "Удалить ответ?",
          text: "Ответ исчезнет из темы.",
          label: "Удалить",
          danger: true,
          onConfirm: async () => {
            try {
              await S.deleteReply(el.dataset.thread, el.dataset.reply);
              toast("Ответ удалён");
              renderRoute({ preserveScroll: true });
            } catch (error) { toast(error.message, "error"); }
          }
        });
        break;
      case "edit-profile":
        openEditProfile();
        break;
      case "change-password":
        openChangePassword();
        break;
      case "logout":
        await S.logout();
        state.user = null;
        toast("Вы вышли");
        if (state.route.name === "profile") navigate("#/forum");
        else renderRoute({ preserveScroll: true });
        updateChrome();
        break;
      case "like-thread": {
        if (!requireAuth("Войдите, чтобы оценивать темы.")) break;
        const liked = await S.toggleLike(el.dataset.id);
        const thread = S.getThread(el.dataset.id);
        el.classList.toggle("active", liked);
        const count = el.querySelector(".js-like-count");
        if (count && thread) count.textContent = num(thread.likedBy.length);
        break;
      }
      case "like-reply": {
        if (!requireAuth("Войдите, чтобы оценивать ответы.")) break;
        const liked = await S.toggleReplyLike(el.dataset.thread, el.dataset.reply);
        el.classList.toggle("active", liked);
        const reply = S.getThread(el.dataset.thread)?.replies.find((item) => item.id === el.dataset.reply);
        const count = el.querySelector(".js-reply-like");
        if (count && reply) count.textContent = num(reply.likedBy.length);
        break;
      }
      case "solve-reply":
        if (!requireAuth("Войдите, чтобы отметить решение.")) break;
        try {
          const solved = await S.markSolved(el.dataset.thread, el.dataset.reply);
          renderRoute({ preserveScroll: true });
          toast(solved ? "Отмечено решением" : "Отметка снята");
        } catch (error) { toast(error.message, "error"); }
        break;
      case "save-thread":
        if (!requireAuth("Войдите, чтобы сохранять темы.")) break;
        try {
          const saved = await S.toggleBookmark(el.dataset.id);
          toast(saved ? "Тема сохранена" : "Тема убрана");
          renderRoute({ preserveScroll: true });
        } catch (error) { toast(error.message, "error"); }
        break;
      case "save-news":
        if (!requireAuth("Войдите, чтобы сохранять новости.")) break;
        try {
          const id = el.dataset.id;
          const saved = await S.toggleNewsBookmark(id);
          toast(saved ? "Новость сохранена" : "Новость убрана");
          refreshNewsSaveButtons(id);
          if (state.route.name === "profile" && state.profileTab === "news") {
            const content = $("#profileContent");
            if (content) content.innerHTML = renderProfileContent(state.user);
          }
        } catch (error) { toast(error.message, "error"); }
        break;
      case "copy-link":
        try { await copyText(location.href); toast("Ссылка скопирована"); }
        catch (error) { toast("Не удалось скопировать", "error"); }
        break;
      case "copy-site-link":
        try { await copyText(`${location.origin}${location.pathname}#/forum`); toast("Ссылка на moon скопирована"); }
        catch (error) { toast("Не удалось скопировать", "error"); }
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
          text: "Тема и все ответы исчезнут.",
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
        loadNews({ manual: true });
        break;
      case "toggle-password": {
        const input = document.getElementById(el.dataset.target);
        if (!input) break;
        input.type = input.type === "password" ? "text" : "password";
        el.innerHTML = icon(input.type === "password" ? "i-eye" : "i-lock");
        break;
      }
      case "remove-tag": {
        state.composerTags.splice(Number(el.dataset.index), 1);
        renderComposerTags();
        break;
      }
      case "suggest-tag":
        addComposerTag(el.dataset.suggestTag);
        break;
      case "composer-view": {
        const view = el.dataset.composerView;
        $$("[data-composer-view]").forEach((tab) => tab.classList.toggle("active", tab.dataset.composerView === view));
        const area = $("#topicBody");
        const preview = $("#topicPreview");
        if (area && preview) {
          area.style.display = view === "write" ? "" : "none";
          preview.classList.toggle("show", view === "preview");
          if (view === "preview") preview.innerHTML = renderMarkdown(area.value || "Пока пусто…");
        }
        break;
      }
      case "reset-news-filter":
        state.newsFilter = { cat: "all", q: "", sort: "new" };
        state.route.name = "news";
        renderRoute({ preserveScroll: true });
        break;
      case "discuss-news":
        discussNews(el.dataset.id);
        break;
      case "discuss-distro":
        discussDistro(el.dataset.name, el.dataset.id);
        break;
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
      openAuth(authTrigger.dataset.openAuth);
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

    const authTab = event.target.closest("[data-auth-tab]");
    if (authTab) {
      openAuth(authTab.dataset.authTab);
      return;
    }

    const actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      event.preventDefault();
      handleAction(actionEl.dataset.action, actionEl).catch((error) => {
        toast(error.message || "Не получилось", "error");
      });
      return;
    }

    const searchRow = event.target.closest("[data-search-type]");
    if (searchRow) {
      const type = searchRow.dataset.searchType;
      closeModal();
      if (type === "thread") navigate(`#/thread/${encodeURIComponent(searchRow.dataset.searchId)}`);
      else if (type === "news") openArticle(searchRow.dataset.searchId);
      else if (type === "distro") openDistro(searchRow.dataset.searchId);
      else if (type === "member") navigate(`#/user/${encodeURIComponent(searchRow.dataset.searchId)}`);
      else if (type === "page") navigate(searchRow.dataset.searchHash);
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
      state.forum.tag = "";
      state.forum.q = "";
      const search = $("#forumSearch");
      if (search) search.value = "";
      renderForumResults();
      return;
    }

    const forumTag = event.target.closest("[data-forum-tag]");
    if (forumTag) {
      state.forum.tag = forumTag.dataset.forumTag;
      state.forum.cat = "all";
      state.forum.q = "";
      const search = $("#forumSearch");
      if (search) search.value = "";
      renderForumResults();
      return;
    }

    const distroFilter = event.target.closest("[data-distro-filter]");
    if (distroFilter) {
      state.distroFilter = distroFilter.dataset.distroFilter;
      const grid = $("#distroGrid");
      const list = filteredDistros();
      if (grid) grid.innerHTML = list.map(distroRow).join("");
      $$("[data-distro-filter]").forEach((chip) => chip.classList.toggle("active", chip.dataset.distroFilter === state.distroFilter));
      const count = $("#distroCount");
      if (count) count.textContent = `${num(list.length)} ${plural(list.length, ["система", "системы", "систем"])}`;
      return;
    }

    const profileTab = event.target.closest("[data-profile-tab]");
    if (profileTab) {
      state.profileTab = profileTab.dataset.profileTab;
      $$("[data-profile-tab]").forEach((tab) => tab.classList.toggle("active", tab.dataset.profileTab === state.profileTab));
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
    if (distro) openDistro(distro.dataset.distro);
  });

  document.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[data-article]")) {
      event.preventDefault();
      openArticle(event.target.dataset.article);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[data-distro]")) {
      event.preventDefault();
      openDistro(event.target.dataset.distro);
      return;
    }
    if (event.key === "Escape" && modalRoot.classList.contains("open")) {
      closeModal();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (modalRoot.classList.contains("open")) closeModal();
      else openSearch();
      return;
    }
    if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      openSearch();
      return;
    }
    if (event.key === "Tab" && modalRoot.classList.contains("open")) {
      const focusables = $$("a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])", modalRoot)
        .filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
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
          if (password !== String(data.get("confirm") || "")) throw new Error("Пароли не совпадают.");
          const user = await S.register({
            name: String(data.get("name") || ""),
            email: String(data.get("email") || ""),
            password,
            distro: String(data.get("distro") || "Linux"),
            accepted: data.get("accepted") === "on"
          });
          if (user?.needsConfirmation) {
            showAuthNotice(`Аккаунт создан. Подтвердите ${user.email} по письму, затем войдите.`);
            toast("Проверьте почту", "info");
            return;
          }
          state.user = user;
          closeModal();
          updateChrome();
          toast(`Добро пожаловать, ${user.name}`);
          if (user.role === "admin") toast("Вы администратор клуба", "info");
        } else {
          const user = await S.login(String(data.get("login") || ""), String(data.get("password") || ""));
          state.user = user;
          closeModal();
          updateChrome();
          toast(`С возвращением, ${user.name}`);
        }
        if (state.pending === "composer") {
          state.pending = null;
          setTimeout(openComposer, 120);
        } else if (state.pending && state.pending.type === "discussion") {
          const pending = state.pending;
          state.pending = null;
          setTimeout(() => startDiscussion(pending), 160);
        } else {
          renderRoute({ preserveScroll: true });
        }
      } catch (error) {
        showAuthError(error.message || "Не получилось");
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

    if (form.id === "editTopicForm") {
      event.preventDefault();
      const data = new FormData(form);
      const errorBox = $("#editTopicError");
      errorBox?.classList.remove("show");
      try {
        await S.updateThreadContent(form.dataset.thread, {
          title: String(data.get("title") || ""),
          body: String(data.get("body") || ""),
          tags: state.composerTags
        });
        closeModal();
        toast("Тема обновлена");
        renderRoute({ preserveScroll: true });
      } catch (error) {
        if (errorBox) { errorBox.querySelector("span").textContent = error.message; errorBox.classList.add("show"); }
        else toast(error.message, "error");
      }
      return;
    }

    if (form.id === "editReplyForm") {
      event.preventDefault();
      const data = new FormData(form);
      const errorBox = $("#editReplyError");
      errorBox?.classList.remove("show");
      try {
        await S.updateReply(form.dataset.thread, form.dataset.reply, String(data.get("body") || ""));
        closeModal();
        toast("Ответ обновлён");
        renderRoute({ preserveScroll: true });
      } catch (error) {
        if (errorBox) { errorBox.querySelector("span").textContent = error.message; errorBox.classList.add("show"); }
        else toast(error.message, "error");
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
        if (String(data.get("newPassword")) !== String(data.get("confirm"))) throw new Error("Новые пароли не совпадают.");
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
      if (state.forum.q) state.forum.tag = "";
      renderForumResults();
    }
    if (event.target.id === "newsSearch") {
      state.newsFilter.q = event.target.value;
      renderNewsResults();
    }
    if (event.target.id === "globalSearch") renderSearchResults(event.target.value);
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
      const preview = $("#topicPreview");
      if (preview?.classList.contains("show")) preview.innerHTML = renderMarkdown(event.target.value || "Пока пусто…");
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

  window.addEventListener("storage", (event) => {
    if (event.key === "moon.db.v1") {
      state.user = S.currentUser();
      updateChrome();
      if (!modalRoot.classList.contains("open")) renderRoute({ preserveScroll: true });
    }
  });

  /* ============================================================
     Init / polling
     ============================================================ */

  let cloudTimer = null;

  function startCloudPolling() {
    if (cloudTimer) return;
    cloudTimer = setInterval(async () => {
      if (document.hidden || !S.isCloud()) return;
      if (modalRoot.classList.contains("open")) return;
      const active = document.activeElement;
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
      const draft = document.getElementById("replyBody");
      if (draft && draft.value.trim()) return;
      const ok = await S.refreshCloud();
      if (!ok) return;
      state.user = S.currentUser();
      updateChrome();
      if (["forum", "thread", "news"].includes(state.route.name)) renderRoute({ preserveScroll: true });
    }, 40000);
  }

  async function init() {
    // Сразу показываем скелет, а не пустой экран: Supabase может отвечать пару секунд.
    renderAuthArea();
    app.innerHTML = pageWrap(`
      ${pageHead("Форум", "Загрузка сообщества…", "")}
      <div class="loading-page">
        <i></i><i></i><i></i>
      </div>
    `);
    let cloudState = { mode: "local" };
    try { cloudState = await S.initCloud(); }
    catch (error) { cloudState = { mode: "local", error }; }
    state.user = S.currentUser();
    state.ready = true;
    if (!location.hash || location.hash === "#/home") history.replaceState(null, "", "#/forum");
    renderRoute();
    updateChrome();
    loadNews();

    if (cloudState.mode === "cloud") {
      if (cloudState.redirected) toast(`С возвращением, ${state.user?.name || "участник"}`);
      startCloudPolling();
    } else if (cloudState.error) {
      toast("Supabase не ответил. Проверьте настройку.", "error");
    } else if (cloudState.configured) {
      toast("Supabase настроен, но таблицы ещё не созданы.", "info");
    }
  }

  init();
})();
