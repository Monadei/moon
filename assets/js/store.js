/* ============================================================
   moon — локальное хранилище сообщества.
   Аккаунты, темы, ответы, лайки и закладки живут в localStorage.
   Пароли не хранятся в открытом виде: PBKDF2-SHA256 + соль.
   ============================================================ */
(function () {
  "use strict";

  const DB_KEY = "moon.db.v1";
  const SESSION_KEY = "moon.session.v1";
  const VIEW_KEY = "moon.viewed.";
  const DB_VERSION = 1;
  const ITERATIONS = 150000;

  const cfg = window.KC_CONFIG || {};
  const seed = window.KC_DATA;
  const cloud = window.MOON_CLOUD;

  let db = null;
  let currentUserId = null;
  let storageAvailable = true;
  let cloudMode = false;
  let cloudUser = null;
  let cloudError = null;

  /* ---------------- utilities ---------------- */

  const clone = (value) => {
    if (typeof structuredClone === "function") return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  };

  const nowIso = () => new Date().toISOString();

  const randomId = (prefix) => {
    let rand = "";
    if (window.crypto && crypto.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    } else {
      rand = Math.random().toString(16).slice(2, 18);
    }
    return `${prefix}_${Date.now().toString(36)}${rand}`;
  };

  const bytesToHex = (buffer) =>
    Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

  const hexToBytes = (hex) => {
    const arr = new Uint8Array(hex.length / 2);
    for (let i = 0; i < arr.length; i += 1) arr[i] = parseInt(hex.substr(i * 2, 2), 16);
    return arr;
  };

  const normalize = (value) => String(value || "").trim().toLowerCase();

  const hueFromName = (name) => {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    return hash % 360;
  };

  const readJson = (key) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      storageAvailable = false;
      return null;
    }
  };

  const writeJson = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      storageAvailable = false;
      return false;
    }
  };

  const save = () => {
    if (cloudMode) {
      window.dispatchEvent(new CustomEvent("kc:dbchange", { detail: { source: "cloud" } }));
      return true;
    }
    const ok = writeJson(DB_KEY, db);
    if (ok) window.dispatchEvent(new CustomEvent("kc:dbchange", { detail: { source: "local" } }));
    return ok;
  };

  function applyCloudData(data) {
    db.profiles = Array.isArray(data.profiles) ? data.profiles : [];
    db.threads = Array.isArray(data.threads) ? data.threads : [];
    db.bookmarks = data.bookmarks || {};
    db.newsBookmarks = data.newsBookmarks || {};
    db.accounts = [];
    cloudMode = true;
  }

  /* ---------------- crypto ---------------- */

  async function hashPassword(password, saltHex) {
    if (!window.crypto || !crypto.subtle) {
      throw new Error("Браузер не поддерживает Web Crypto. Откройте сайт по HTTPS или на localhost.");
    }
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: hexToBytes(saltHex),
        iterations: ITERATIONS,
        hash: "SHA-256"
      },
      keyMaterial,
      256
    );
    return bytesToHex(bits);
  }

  const makeSalt = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return bytesToHex(bytes.buffer);
  };

  const safeEqual = (a, b) => {
    if (a.length !== b.length) return false;
    let out = 0;
    for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return out === 0;
  };

  /* ---------------- initial data ---------------- */

  function freshDb() {
    return {
      version: DB_VERSION,
      createdAt: nowIso(),
      accounts: [],
      profiles: clone(seed.profiles || []),
      threads: clone(seed.threads),
      bookmarks: {},
      newsBookmarks: {},
      notifications: {},
      meta: { seededAt: nowIso() }
    };
  }

  function load() {
    const stored = readJson(DB_KEY);
    if (!stored || !Array.isArray(stored.threads) || stored.version !== DB_VERSION) {
      db = freshDb();
      save();
    } else {
      db = stored;
      // На случай, если в data.js добавили новых стартовых участников.
      const ids = new Set(db.profiles.map((p) => p.id));
      (seed.profiles || []).forEach((profile) => {
        if (!ids.has(profile.id)) db.profiles.push(clone(profile));
      });
    }

    const session = readJson(SESSION_KEY);
    if (session && session.userId && session.expiresAt > Date.now()) {
      const account = db.accounts.find((a) => a.id === session.userId);
      if (account) currentUserId = account.id;
      else localStorage.removeItem(SESSION_KEY);
    }
  }

  /* ---------------- profiles & session ---------------- */

  function getProfile(id) {
    return db.profiles.find((p) => p.id === id) || null;
  }

  function getAccountById(id) {
    return db.accounts.find((a) => a.id === id) || null;
  }

  function profileWithAccount(account) {
    const profile = getProfile(account.id);
    if (!profile) return null;
    return {
      ...profile,
      email: account.email,
      createdAt: account.createdAt
    };
  }

  function currentUser() {
    if (cloudMode) {
      if (!cloudUser) return null;
      const fresh = getProfile(cloudUser.id);
      return fresh ? { ...fresh, email: cloudUser.email, createdAt: cloudUser.createdAt } : cloudUser;
    }
    if (!currentUserId) return null;
    const account = getAccountById(currentUserId);
    return account ? profileWithAccount(account) : null;
  }

  async function initCloud() {
    if (!cloud || !cloud.enabled) return { mode: "local", configured: false };
    try {
      const redirected = await cloud.handleAuthRedirect();
      const result = await cloud.init();
      if (result.mode !== "cloud") return { mode: "local", configured: true };
      applyCloudData(result.data);
      cloudUser = result.user || cloud.currentUser() || null;
      cloudError = null;
      return { mode: "cloud", configured: true, user: cloudUser, redirected: Boolean(redirected) };
    } catch (error) {
      cloudError = error;
      cloudMode = false;
      return { mode: "local", configured: true, error };
    }
  }

  async function refreshCloud() {
    if (!cloudMode || !cloud) return false;
    try {
      if (cloud.currentUser) cloudUser = cloud.currentUser();
      const data = await cloud.fetchAll();
      applyCloudData(data);
      cloudUser = cloud.currentUser() || cloudUser;
      return true;
    } catch (error) {
      cloudError = error;
      return false;
    }
  }

  function startSession(account) {
    currentUserId = account.id;
    const days = Number(cfg.sessionDays) || 30;
    writeJson(SESSION_KEY, {
      userId: account.id,
      token: randomId("s"),
      createdAt: Date.now(),
      expiresAt: Date.now() + days * 24 * 60 * 60 * 1000
    });
  }

  async function logout() {
    if (cloudMode && cloud) await cloud.signOut();
    cloudUser = null;
    currentUserId = null;
    try { localStorage.removeItem(SESSION_KEY); } catch (error) { /* noop */ }
    window.dispatchEvent(new CustomEvent("kc:authchange", { detail: { user: null } }));
  }

  function publicProfile(profile, options) {
    if (!profile) {
      return { id: "deleted", name: "удалённый", hue: 0, role: "member", distro: "—", bio: "" };
    }
    const opts = options || {};
    const copy = {
      id: profile.id,
      name: profile.name,
      hue: profile.hue,
      role: profile.role,
      distro: profile.distro,
      bio: profile.bio,
      joined: profile.joined,
      location: profile.location,
      links: profile.links || {}
    };
    if (opts.email) copy.email = getAccountById(profile.id)?.email || "";
    return copy;
  }

  /* ---------------- registration / login ---------------- */

  const nickRe = /^[a-zA-Zа-яА-ЯёЁ0-9][a-zA-Zа-яА-ЯёЁ0-9 _.-]{2,23}$/;
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function validateRegistration({ name, email, password }) {
    const errors = [];
    if (!nickRe.test(String(name).trim())) {
      errors.push("Ник: 3–24 символа, буквы, цифры, пробел, точка, дефис или подчёркивание.");
    }
    if (!emailRe.test(String(email).trim())) errors.push("Введите корректный email.");
    if (String(password).length < 8) errors.push("Пароль должен быть не короче 8 символов.");
    if (!/[A-Za-zА-Яа-я]/.test(password) || !/[0-9]/.test(password)) {
      errors.push("В пароле нужна хотя бы одна буква и одна цифра.");
    }
    if (db.accounts.some((a) => normalize(a.name) === normalize(name))) {
      errors.push("Этот ник уже занят.");
    }
    if (db.accounts.some((a) => normalize(a.email) === normalize(email))) {
      errors.push("На этот email уже зарегистрирован аккаунт.");
    }
    if (db.profiles.some((p) => normalize(p.name) === normalize(name))) {
      errors.push("Этот ник уже занят. Выберите другой.");
    }
    return errors;
  }

  async function register({ name, email, password, distro, accepted }) {
    if (!accepted) throw new Error("Нужно принять кодекс клуба.");
    const errors = validateRegistration({ name, email, password });
    if (errors.length) throw new Error(errors[0]);

    if (cloudMode && cloud) {
      const result = await cloud.signUp({
        email: String(email).trim().toLowerCase(),
        password,
        username: String(name).trim().replace(/\s+/g, " "),
        distro: distro || "Linux"
      });
      if (result.needsConfirmation) {
        return { needsConfirmation: true, email: String(email).trim().toLowerCase() };
      }
      applyCloudData(result.data);
      cloudUser = result.user || cloud.currentUser();
      window.dispatchEvent(new CustomEvent("kc:authchange", { detail: { user: cloudUser } }));
      return cloudUser;
    }

    const cleanName = String(name).trim().replace(/\s+/g, " ");
    const cleanEmail = String(email).trim().toLowerCase();
    const salt = makeSalt();
    const passHash = await hashPassword(password, salt);

    const id = randomId("u");
    const isFirst = db.accounts.length === 0 && cfg.firstUserIsAdmin !== false;
    const account = {
      id,
      name: cleanName,
      email: cleanEmail,
      salt,
      passHash,
      iterations: ITERATIONS,
      createdAt: nowIso()
    };
    const profile = {
      id,
      name: cleanName,
      hue: hueFromName(cleanName),
      role: isFirst ? "admin" : "member",
      distro: distro || "Linux",
      bio: "",
      joined: new Date().toISOString().slice(0, 10),
      location: "",
      links: {}
    };

    db.accounts.push(account);
    db.profiles.push(profile);
    save();
    startSession(account);
    window.dispatchEvent(new CustomEvent("kc:authchange", { detail: { user: profileWithAccount(account) } }));
    return profileWithAccount(account);
  }

  async function login(loginValue, password) {
    if (cloudMode && cloud) {
      const result = await cloud.signIn(String(loginValue).trim().toLowerCase(), password);
      applyCloudData(result.data);
      cloudUser = result.user || cloud.currentUser();
      window.dispatchEvent(new CustomEvent("kc:authchange", { detail: { user: cloudUser } }));
      return cloudUser;
    }
    const query = normalize(loginValue);
    const account = db.accounts.find(
      (a) => normalize(a.email) === query || normalize(a.name) === query
    );
    if (!account) throw new Error("Аккаунт не найден. Проверьте email или ник.");
    const candidate = await hashPassword(password, account.salt);
    if (!safeEqual(candidate, account.passHash)) throw new Error("Неверный пароль. Попробуйте ещё раз.");
    startSession(account);
    const user = profileWithAccount(account);
    window.dispatchEvent(new CustomEvent("kc:authchange", { detail: { user } }));
    return user;
  }

  async function updateProfile(patch) {
    const user = currentUser();
    if (!user) throw new Error("Сначала войдите в аккаунт.");
    if (cloudMode && cloud) {
      if (patch.name) {
        const name = String(patch.name).trim();
        if (!nickRe.test(name)) throw new Error("Ник: 3–24 символа, без спецсимволов.");
        if (db.profiles.some((p) => p.id !== user.id && normalize(p.name) === normalize(name))) {
          throw new Error("Этот ник уже занят.");
        }
      }
      const updated = await cloud.updateProfile(patch);
      const profile = getProfile(updated.id);
      if (profile) Object.assign(profile, updated);
      cloudUser = updated;
      save();
      return updated;
    }
    const profile = getProfile(user.id);
    if (!profile) throw new Error("Профиль не найден.");
    if (patch.name && normalize(patch.name) !== normalize(profile.name)) {
      const name = String(patch.name).trim();
      if (!nickRe.test(name)) throw new Error("Ник: 3–24 символа, без спецсимволов.");
      if (db.accounts.some((a) => a.id !== user.id && normalize(a.name) === normalize(name))) {
        throw new Error("Этот ник уже занят.");
      }
      if (db.profiles.some((p) => p.id !== user.id && normalize(p.name) === normalize(name))) {
        throw new Error("Этот ник уже занят.");
      }
      profile.name = name;
      const account = getAccountById(user.id);
      if (account) account.name = name;
    }
    if (typeof patch.bio === "string") profile.bio = patch.bio.trim().slice(0, 240);
    if (typeof patch.distro === "string") profile.distro = patch.distro.trim().slice(0, 48) || "Linux";
    if (typeof patch.location === "string") profile.location = patch.location.trim().slice(0, 48);
    save();
    return profileWithAccount(getAccountById(user.id));
  }

  async function changePassword(oldPassword, newPassword) {
    const user = currentUser();
    if (!user) throw new Error("Сначала войдите в аккаунт.");
    if (cloudMode && cloud) {
      if (String(newPassword).length < 8) throw new Error("Новый пароль короче 8 символов.");
      if (!/[A-Za-zА-Яа-я]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        throw new Error("В пароле нужна буква и цифра.");
      }
      return cloud.updatePassword(oldPassword, newPassword);
    }
    const account = getAccountById(user.id);
    if (!account) throw new Error("Аккаунт не найден.");
    const candidate = await hashPassword(oldPassword, account.salt);
    if (!safeEqual(candidate, account.passHash)) throw new Error("Текущий пароль неверен.");
    if (String(newPassword).length < 8) throw new Error("Новый пароль короче 8 символов.");
    if (!/[A-Za-zА-Яа-я]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      throw new Error("В пароле нужна буква и цифра.");
    }
    const salt = makeSalt();
    account.salt = salt;
    account.passHash = await hashPassword(newPassword, salt);
    save();
    return true;
  }

  /* ---------------- permissions ---------------- */

  function canModerate(user) {
    return Boolean(user && (user.role === "admin" || user.role === "moderator"));
  }

  /* ---------------- threads ---------------- */

  function allThreads() {
    return db.threads;
  }

  function sortedThreads(list) {
    return [...list].sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }

  function listThreads(options) {
    const opts = options || {};
    let list = db.threads;
    if (opts.category && opts.category !== "all") {
      list = list.filter((t) => t.category === opts.category);
    }
    if (opts.search) {
      const q = normalize(opts.search);
      list = list.filter(
        (t) =>
          normalize(t.title).includes(q) ||
          normalize(t.excerpt).includes(q) ||
          normalize(t.body).includes(q) ||
          t.tags.some((tag) => normalize(tag).includes(q))
      );
    }
    if (opts.authorId) list = list.filter((t) => t.authorId === opts.authorId);
    if (opts.tag) {
      const tag = normalize(opts.tag);
      list = list.filter((t) => t.tags.some((item) => normalize(item) === tag));
    }
    if (opts.savedIds) {
      const set = new Set(opts.savedIds);
      list = list.filter((t) => set.has(t.id));
    }
    list = sortedThreads(list);
    if (opts.sort === "popular") {
      list.sort((a, b) => (b.views + b.replies.length * 40 + b.likedBy.length * 25) - (a.views + a.replies.length * 40 + a.likedBy.length * 25));
    } else if (opts.sort === "discussed") {
      list.sort((a, b) => b.replies.length - a.replies.length);
    } else if (opts.sort === "new") {
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return list;
  }

  function getThread(id) {
    return db.threads.find((t) => t.id === id) || null;
  }

  function markViewed(id) {
    try {
      const key = VIEW_KEY + id;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch (error) { /* noop */ }
    const thread = getThread(id);
    if (!thread) return;
    thread.views = Number(thread.views || 0) + 1;
    if (cloudMode && cloud) cloud.incrementViews(id);
    save();
  }

  function excerptFrom(body) {
    return String(body)
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);
  }

  async function createThread({ title, category, body, tags }) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы создать тему.");
    if (!title || String(title).trim().length < 8) throw new Error("Заголовок должен быть не короче 8 символов.");
    if (!category || !seed.categories.some((c) => c.id === category)) throw new Error("Выберите раздел.");
    if (!body || String(body).trim().length < 30) throw new Error("Расскажите чуть подробнее — хотя бы 30 символов.");
    const cleanTags = (tags || [])
      .map((tag) => String(tag).trim().replace(/^#/, ""))
      .filter(Boolean)
      .slice(0, 4);

    if (cloudMode && cloud) {
      const thread = await cloud.createThread({
        title: String(title).trim().slice(0, 160),
        category,
        body: String(body).trim().slice(0, 12000),
        tags: cleanTags
      });
      db.threads.unshift(thread);
      save();
      return thread;
    }

    const thread = {
      id: randomId("t"),
      category,
      title: String(title).trim().slice(0, 160),
      excerpt: excerptFrom(body),
      body: String(body).trim().slice(0, 12000),
      tags: cleanTags,
      authorId: user.id,
      createdAt: nowIso(),
      views: 1,
      pinned: false,
      locked: false,
      solved: false,
      likedBy: [],
      replies: []
    };
    db.threads.unshift(thread);
    save();
    return thread;
  }

  async function addReply(threadId, body) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы ответить.");
    const thread = getThread(threadId);
    if (!thread) throw new Error("Тема не найдена.");
    if (thread.locked && !canModerate(user)) throw new Error("Тема закрыта — новые ответы недоступны.");
    if (!body || String(body).trim().length < 2) throw new Error("Ответ слишком короткий.");

    if (cloudMode && cloud) {
      const reply = await cloud.addReply(threadId, String(body).trim().slice(0, 6000));
      thread.replies.push(reply);
      save();
      return reply;
    }

    const reply = {
      id: randomId("r"),
      authorId: user.id,
      createdAt: nowIso(),
      body: String(body).trim().slice(0, 6000),
      likedBy: []
    };
    thread.replies.push(reply);
    if (thread.authorId !== user.id) {
      const list = db.notifications[thread.authorId] || [];
      list.unshift({
        id: randomId("n"),
        type: "reply",
        threadId,
        from: user.name,
        text: `ответил(а) в теме «${thread.title.slice(0, 70)}»`,
        createdAt: nowIso(),
        read: false
      });
      db.notifications[thread.authorId] = list.slice(0, 40);
    }
    save();
    return reply;
  }

  async function updateThreadContent(threadId, { title, body, tags }) {
    const user = currentUser();
    const thread = getThread(threadId);
    if (!user) throw new Error("Войдите в аккаунт.");
    if (!thread) throw new Error("Тема не найдена.");
    if (thread.authorId !== user.id && !canModerate(user)) throw new Error("Недостаточно прав.");
    if (!title || String(title).trim().length < 8) throw new Error("Заголовок должен быть не короче 8 символов.");
    if (!body || String(body).trim().length < 30) throw new Error("Текст слишком короткий.");
    const nextTitle = String(title).trim().slice(0, 160);
    const nextBody = String(body).trim().slice(0, 12000);
    const nextTags = (tags || []).map((tag) => String(tag).trim().replace(/^#/, "")).filter(Boolean).slice(0, 4);
    if (cloudMode && cloud) {
      await cloud.updateThread(threadId, { title: nextTitle, body: nextBody, tags: nextTags });
    }
    thread.title = nextTitle;
    thread.body = nextBody;
    thread.excerpt = excerptFrom(nextBody);
    thread.tags = nextTags;
    save();
    return thread;
  }

  async function updateReply(threadId, replyId, body) {
    const user = currentUser();
    const thread = getThread(threadId);
    if (!user) throw new Error("Войдите в аккаунт.");
    if (!thread) throw new Error("Тема не найдена.");
    const reply = thread.replies.find((item) => item.id === replyId);
    if (!reply) throw new Error("Ответ не найден.");
    if (reply.authorId !== user.id && !canModerate(user)) throw new Error("Недостаточно прав.");
    if (!body || String(body).trim().length < 2) throw new Error("Ответ слишком короткий.");
    const nextBody = String(body).trim().slice(0, 6000);
    if (cloudMode && cloud) await cloud.updateReply(replyId, nextBody);
    reply.body = nextBody;
    reply.editedAt = nowIso();
    save();
    return reply;
  }

  async function deleteReply(threadId, replyId) {
    const user = currentUser();
    const thread = getThread(threadId);
    if (!user) throw new Error("Войдите в аккаунт.");
    if (!thread) throw new Error("Тема не найдена.");
    const reply = thread.replies.find((item) => item.id === replyId);
    if (!reply) throw new Error("Ответ не найден.");
    if (reply.authorId !== user.id && !canModerate(user)) throw new Error("Недостаточно прав.");
    if (cloudMode && cloud) await cloud.deleteReply(replyId);
    const wasSolution = thread.solvedReplyId === replyId;
    if (wasSolution && cloudMode && cloud) {
      try { await cloud.updateThread(threadId, { solved: false, solved_reply_id: null }); }
      catch (error) { /* снять флаг может только автор темы или модератор */ }
    }
    thread.replies = thread.replies.filter((item) => item.id !== replyId);
    if (wasSolution) {
      thread.solved = false;
      thread.solvedReplyId = null;
      thread.replies.forEach((item) => { item.solution = false; });
    }
    save();
    return true;
  }

  async function toggleLike(threadId) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы оценить тему.");
    const thread = getThread(threadId);
    if (!thread) return false;
    thread.likedBy = thread.likedBy || [];
    const index = thread.likedBy.indexOf(user.id);
    const wasLiked = index >= 0;
    if (cloudMode && cloud) {
      const liked = await cloud.toggleLike(threadId, wasLiked);
      if (liked && !wasLiked) thread.likedBy.push(user.id);
      if (!liked && wasLiked) thread.likedBy.splice(index, 1);
      save();
      return liked;
    }
    if (wasLiked) thread.likedBy.splice(index, 1);
    else thread.likedBy.push(user.id);
    save();
    return !wasLiked;
  }

  async function toggleReplyLike(threadId, replyId) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы оценить ответ.");
    const thread = getThread(threadId);
    if (!thread) return false;
    const reply = thread.replies.find((r) => r.id === replyId);
    if (!reply) return false;
    reply.likedBy = reply.likedBy || [];
    const index = reply.likedBy.indexOf(user.id);
    const wasLiked = index >= 0;
    if (cloudMode && cloud) {
      const liked = await cloud.toggleReplyLike(replyId, wasLiked);
      if (liked && !wasLiked) reply.likedBy.push(user.id);
      if (!liked && wasLiked) reply.likedBy.splice(index, 1);
      save();
      return liked;
    }
    if (wasLiked) reply.likedBy.splice(index, 1);
    else reply.likedBy.push(user.id);
    save();
    return !wasLiked;
  }

  async function toggleBookmark(threadId) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы сохранять темы.");
    const list = db.bookmarks[user.id] || [];
    const index = list.indexOf(threadId);
    const wasSaved = index >= 0;
    if (cloudMode && cloud) {
      const saved = await cloud.toggleBookmark(threadId, wasSaved);
      db.bookmarks[user.id] = saved
        ? [...list.filter((id) => id !== threadId), threadId]
        : list.filter((id) => id !== threadId);
      save();
      return saved;
    }
    if (wasSaved) list.splice(index, 1);
    else list.unshift(threadId);
    db.bookmarks[user.id] = list;
    save();
    return !wasSaved;
  }

  function isBookmarked(threadId, userId) {
    return Boolean(userId && (db.bookmarks[userId] || []).includes(threadId));
  }

  function savedThreadIds(userId) {
    return userId ? (db.bookmarks[userId] || []).slice() : [];
  }

  async function toggleNewsBookmark(newsId) {
    const user = currentUser();
    if (!user) throw new Error("Войдите, чтобы сохранять новости.");
    const list = db.newsBookmarks[user.id] || [];
    const index = list.indexOf(newsId);
    const wasSaved = index >= 0;
    if (cloudMode && cloud) {
      const saved = await cloud.toggleNewsBookmark(newsId, wasSaved);
      db.newsBookmarks[user.id] = saved
        ? [...list.filter((id) => id !== newsId), newsId]
        : list.filter((id) => id !== newsId);
      save();
      return saved;
    }
    if (wasSaved) list.splice(index, 1);
    else list.unshift(newsId);
    db.newsBookmarks[user.id] = list;
    save();
    return !wasSaved;
  }

  function isNewsBookmarked(newsId, userId) {
    return Boolean(userId && (db.newsBookmarks[userId] || []).includes(newsId));
  }

  function savedNewsIds(userId) {
    return userId ? (db.newsBookmarks[userId] || []).slice() : [];
  }

  async function markSolved(threadId, replyId) {
    const user = currentUser();
    if (!user) throw new Error("Войдите в аккаунт.");
    const thread = getThread(threadId);
    if (!thread) return false;
    if (thread.authorId !== user.id && !canModerate(user)) {
      throw new Error("Отметить решение может только автор темы или модератор.");
    }
    const next = !thread.solved;
    if (cloudMode && cloud) {
      await cloud.updateThread(threadId, { solved: next, solved_reply_id: next ? replyId : null });
    }
    thread.solved = next;
    thread.solvedReplyId = next ? replyId : null;
    thread.replies.forEach((r) => { r.solution = next && r.id === replyId; });
    save();
    return thread.solved;
  }

  async function togglePin(threadId) {
    const user = currentUser();
    if (!canModerate(user)) throw new Error("Недостаточно прав.");
    const thread = getThread(threadId);
    if (!thread) return false;
    const next = !thread.pinned;
    if (cloudMode && cloud) await cloud.updateThread(threadId, { pinned: next });
    thread.pinned = next;
    save();
    return thread.pinned;
  }

  async function toggleLock(threadId) {
    const user = currentUser();
    if (!canModerate(user)) throw new Error("Недостаточно прав.");
    const thread = getThread(threadId);
    if (!thread) return false;
    const next = !thread.locked;
    if (cloudMode && cloud) await cloud.updateThread(threadId, { locked: next });
    thread.locked = next;
    save();
    return thread.locked;
  }

  async function deleteThread(threadId) {
    const user = currentUser();
    const thread = getThread(threadId);
    if (!thread) return false;
    if (thread.authorId !== user?.id && !canModerate(user)) throw new Error("Недостаточно прав.");
    if (cloudMode && cloud) await cloud.deleteThread(threadId);
    db.threads = db.threads.filter((t) => t.id !== threadId);
    Object.keys(db.bookmarks).forEach((key) => {
      db.bookmarks[key] = db.bookmarks[key].filter((id) => id !== threadId);
    });
    save();
    return true;
  }

  function stats() {
    const replies = db.threads.reduce((sum, t) => sum + t.replies.length, 0);
    const likes = db.threads.reduce((sum, t) => sum + (t.likedBy?.length || 0), 0);
    return {
      threads: db.threads.length,
      replies,
      likes,
      members: db.profiles.length,
      accounts: db.accounts.length
    };
  }

  function members() {
    return db.profiles
      .map((profile) => publicProfile(profile))
      .sort((a, b) => String(a.joined).localeCompare(String(b.joined)));
  }

  function userStats(userId) {
    const threads = db.threads.filter((t) => t.authorId === userId);
    const replies = db.threads.reduce(
      (sum, t) => sum + t.replies.filter((r) => r.authorId === userId).length,
      0
    );
    const likes = threads.reduce((sum, t) => sum + (t.likedBy?.length || 0), 0);
    const answers = db.threads.reduce(
      (sum, t) => sum + t.replies.filter((r) => r.authorId === userId && r.solution).length,
      0
    );
    return { threads: threads.length, replies, likes, answers };
  }

  function lookupUsers(ids) {
    return [...new Set(ids)].map((id) => publicProfile(getProfile(id))).filter(Boolean);
  }

  function searchAll(query) {
    const q = normalize(query);
    if (!q) return [];
    const results = [];
    db.threads.forEach((t) => {
      if (normalize(t.title).includes(q) || normalize(t.body).includes(q) || t.tags.some((tag) => normalize(tag).includes(q))) {
        results.push({ type: "thread", id: t.id, title: t.title, sub: "тема форума", category: t.category });
      }
    });
    seed.news.forEach((n) => {
      if (normalize(n.title).includes(q) || normalize(n.excerpt).includes(q) || n.tags.some((tag) => normalize(tag).includes(q))) {
        results.push({ type: "news", id: n.id, title: n.title, sub: "новость", category: n.category });
      }
    });
    seed.distros.forEach((d) => {
      if (normalize(d.name).includes(q) || normalize(d.tagline).includes(q) || normalize(d.description).includes(q)) {
        results.push({ type: "distro", id: d.id, title: d.name, sub: d.tagline, category: d.id });
      }
    });
    return results.slice(0, 24);
  }

  function storageState() {
    return { available: storageAvailable, accounts: db.accounts.length, persistent: storageAvailable };
  }

  function cloudStatus() {
    return {
      configured: Boolean(cloud && cloud.enabled),
      mode: cloudMode ? "cloud" : "local",
      error: cloudError ? (cloudError.message || String(cloudError)) : null
    };
  }

  /* ---------------- init ---------------- */

  load();

  window.KC_STORE = {
    // init / cloud
    initCloud,
    refreshCloud,
    cloudStatus,
    isCloud: () => cloudMode,
    // auth
    register,
    login,
    logout,
    currentUser,
    updateProfile,
    changePassword,
    validateRegistration,
    // profiles
    getProfile: (id) => publicProfile(getProfile(id)),
    getProfileRaw: getProfile,
    lookupUsers,
    canModerate,
    // threads
    threads: allThreads,
    listThreads,
    getThread,
    markViewed,
    createThread,
    addReply,
    updateThreadContent,
    updateReply,
    deleteReply,
    toggleLike,
    toggleReplyLike,
    toggleBookmark,
    isBookmarked,
    savedThreadIds,
    markSolved,
    togglePin,
    toggleLock,
    deleteThread,
    // news
    toggleNewsBookmark,
    isNewsBookmarked,
    savedNewsIds,
    // misc
    stats,
    userStats,
    members,
    searchAll,
    storageState,
    storageKey: DB_KEY
  };
})();
