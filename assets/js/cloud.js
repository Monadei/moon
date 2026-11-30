/* ============================================================
   moon — Supabase-клиент для реального общего форума.
   Работает поверх REST API, без SDK и без сборщика.
   Если URL/ключ не заданы — сайт остаётся в локальном режиме.
   ============================================================ */
(function () {
  "use strict";

  const cfg = window.KC_CONFIG || {};
  const base = String(cfg.supabaseUrl || "").replace(/\/+$/, "");
  const anonKey = String(cfg.supabaseAnonKey || "");
  const enabled = Boolean(base && anonKey);
  const SESSION_KEY = "moon.supabase.session.v1";
  const REST = `${base}/rest/v1`;
  const AUTH = `${base}/auth/v1`;

  let session = null;
  let authUser = null;
  let profile = null;

  const readSession = () => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  };

  const writeSession = (data) => {
    if (!data) {
      session = null;
      try { localStorage.removeItem(SESSION_KEY); } catch (error) { /* noop */ }
      return;
    }
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      token_type: data.token_type || "bearer"
    };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (error) { /* noop */ }
  };

  const clearAuth = () => {
    session = null;
    authUser = null;
    profile = null;
    try { localStorage.removeItem(SESSION_KEY); } catch (error) { /* noop */ }
  };

  function errorMessage(payload, fallback) {
    if (!payload) return fallback || "Ошибка Supabase";
    const raw = payload.msg || payload.message || payload.error_description || payload.error || payload.hint || fallback || "Ошибка Supabase";
    const text = String(raw);
    if (/invalid login credentials/i.test(text)) return "Неверный email или пароль.";
    if (/email not confirmed/i.test(text)) return "Подтвердите email по письму от Supabase, затем войдите.";
    if (/user already registered/i.test(text)) return "Аккаунт с таким email уже существует. Войдите в него.";
    if (/password should be at least/i.test(text)) return "Пароль слишком короткий.";
    if (/for security purposes/i.test(text)) return "Слишком много попыток. Подождите минуту и попробуйте снова.";
    if (/rate limit|too many requests/i.test(text)) return "Слишком много запросов. Попробуйте через минуту.";
    if (/fetch failed|network/i.test(text)) return "Supabase недоступен. Проверьте интернет и обновите страницу.";
    return text;
  }

  async function parseResponse(response) {
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { message: text }; }
    }
    if (!response.ok) {
      const error = new Error(errorMessage(data, `HTTP ${response.status}`));
      error.status = response.status;
      error.payload = data;
      throw error;
    }
    return data;
  }

  function headers(authenticated) {
    const h = {
      apikey: anonKey,
      "Content-Type": "application/json"
    };
    if (authenticated && session?.access_token) {
      h.Authorization = `Bearer ${session.access_token}`;
    }
    return h;
  }

  async function rawAuth(path, options) {
    const opts = options || {};
    const response = await fetch(`${AUTH}/${path}`, {
      method: opts.method || "POST",
      headers: {
        ...headers(false),
        ...(opts.headers || {})
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    return parseResponse(response);
  }

  async function refreshSession() {
    if (!session?.refresh_token) return false;
    try {
      const data = await rawAuth("token?grant_type=refresh_token", {
        body: { refresh_token: session.refresh_token }
      });
      if (!data?.access_token) throw new Error("Нет access_token");
      writeSession(data);
      if (data.user) authUser = data.user;
      return true;
    } catch (error) {
      clearAuth();
      return false;
    }
  }

  function needsRefresh() {
    return Boolean(session && session.expires_at && session.expires_at - Date.now() < 60000);
  }

  async function api(path, options) {
    const opts = options || {};
    if (needsRefresh()) await refreshSession();
    const url = `${REST}/${path}`;
    const response = await fetch(url, {
      method: opts.method || "GET",
      headers: {
        ...headers(true),
        ...(opts.headers || {}),
        ...(opts.prefer ? { Prefer: opts.prefer } : {})
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });

    if (response.status === 401 && session && !opts._retried) {
      const refreshed = await refreshSession();
      if (refreshed) return api(path, { ...opts, _retried: true });
    }
    return parseResponse(response);
  }

  async function getAuthUser() {
    if (!session?.access_token) return null;
    try {
      const response = await fetch(`${AUTH}/user`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${session.access_token}`
        }
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  async function loadProfile(userId, attempt) {
    const tries = attempt || 0;
    const rows = await api(`profiles?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`);
    if (Array.isArray(rows) && rows.length) return mapProfile(rows[0]);
    if (tries < 4) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return loadProfile(userId, tries + 1);
    }
    return null;
  }

  function mapProfile(row) {
    return {
      id: row.id,
      name: row.username,
      hue: Number(row.hue) || 100,
      role: row.role || "member",
      distro: row.distro || "Linux",
      bio: row.bio || "",
      location: row.location || "",
      joined: row.joined || String(row.created_at || "").slice(0, 10),
      links: row.links || {}
    };
  }

  function excerptFrom(text) {
    return String(text || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);
  }

  function mapReply(row) {
    return {
      id: row.id,
      authorId: row.author_id,
      createdAt: row.created_at,
      body: row.body,
      likedBy: []
    };
  }

  function mapThread(row) {
    return {
      id: row.id,
      category: row.category,
      title: row.title,
      excerpt: excerptFrom(row.body),
      body: row.body,
      tags: Array.isArray(row.tags) ? row.tags : [],
      authorId: row.author_id,
      createdAt: row.created_at,
      views: Number(row.views) || 0,
      pinned: Boolean(row.pinned),
      locked: Boolean(row.locked),
      solved: Boolean(row.solved),
      solvedReplyId: row.solved_reply_id || null,
      likedBy: [],
      replies: []
    };
  }

  async function fetchAll() {
    const requests = [
      api("profiles?select=*&order=joined.asc"),
      api("threads?select=*&order=created_at.desc&limit=200"),
      api("replies?select=*&order=created_at.asc&limit=1000"),
      api("thread_likes?select=thread_id,user_id&limit=5000"),
      api("reply_likes?select=reply_id,user_id&limit=5000")
    ];

    if (session?.access_token) {
      requests.push(api(`thread_bookmarks?select=thread_id&user_id=eq.${encodeURIComponent(authUser?.id || session?.user?.id || "00000000-0000-0000-0000-000000000000")}`));
      requests.push(api(`news_bookmarks?select=news_id&user_id=eq.${encodeURIComponent(authUser?.id || session?.user?.id || "00000000-0000-0000-0000-000000000000")}`));
    }

    const [profiles, threads, replies, threadLikes, replyLikes, bookmarks, newsBookmarks] = await Promise.all(requests);

    const profileMap = new Map((profiles || []).map((row) => [row.id, mapProfile(row)]));
    const replyMap = new Map();
    (replies || []).forEach((row) => {
      if (!replyMap.has(row.thread_id)) replyMap.set(row.thread_id, []);
      replyMap.get(row.thread_id).push(mapReply(row));
    });

    const replyLikesMap = new Map();
    (replyLikes || []).forEach((row) => {
      if (!replyLikesMap.has(row.reply_id)) replyLikesMap.set(row.reply_id, []);
      replyLikesMap.get(row.reply_id).push(row.user_id);
    });

    const threadLikesMap = new Map();
    (threadLikes || []).forEach((row) => {
      if (!threadLikesMap.has(row.thread_id)) threadLikesMap.set(row.thread_id, []);
      threadLikesMap.get(row.thread_id).push(row.user_id);
    });

    const mappedThreads = (threads || []).map((row) => {
      const thread = mapThread(row);
      thread.likedBy = threadLikesMap.get(row.id) || [];
      thread.replies = (replyMap.get(row.id) || []).map((reply) => ({
        ...reply,
        solution: Boolean(thread.solvedReplyId && thread.solvedReplyId === reply.id),
        likedBy: replyLikesMap.get(reply.id) || []
      }));
      return thread;
    });

    const currentId = authUser?.id || session?.user?.id || null;
    const bookmarkMap = {};
    if (currentId) {
      bookmarkMap[currentId] = (bookmarks || []).map((row) => row.thread_id);
    }

    return {
      profiles: [...profileMap.values()],
      threads: mappedThreads,
      bookmarks: bookmarkMap,
      newsBookmarks: currentId ? { [currentId]: (newsBookmarks || []).map((row) => row.news_id) } : {}
    };
  }

  async function init() {
    if (!enabled) return { mode: "local", enabled: false };
    session = readSession();
    if (needsRefresh()) {
      const ok = await refreshSession();
      if (!ok) clearAuth();
    }
    if (session?.access_token) {
      authUser = await getAuthUser();
      if (!authUser) {
        clearAuth();
      } else {
        profile = await loadProfile(authUser.id);
      }
    }
    const data = await fetchAll();
    if (authUser) {
      profile = data.profiles.find((item) => item.id === authUser.id) || profile;
    }
    return { mode: "cloud", enabled: true, user: currentUser(), data };
  }

  async function signUp({ email, password, username, distro }) {
    const redirect = `${location.origin}${location.pathname}`;
    const data = await rawAuth(`signup?redirect_to=${encodeURIComponent(redirect)}`, {
      body: {
        email,
        password,
        data: { username, distro }
      }
    });

    if (data?.access_token && data?.refresh_token) {
      writeSession(data);
      authUser = data.user || await getAuthUser();
      const loaded = await fetchAll();
      profile = loaded.profiles.find((item) => item.id === authUser?.id) || await loadProfile(authUser?.id);
      return { needsConfirmation: false, user: currentUser(), data: loaded };
    }

    return { needsConfirmation: true, email, user: null, data: null };
  }

  async function signIn(email, password) {
    const data = await rawAuth("token?grant_type=password", {
      body: { email, password }
    });
    if (!data?.access_token) throw new Error("Supabase не вернул сессию.");
    writeSession(data);
    authUser = data.user || await getAuthUser();
    const loaded = await fetchAll();
    profile = loaded.profiles.find((item) => item.id === authUser?.id) || await loadProfile(authUser?.id);
    return { user: currentUser(), data: loaded };
  }

  async function signOut() {
    if (session?.access_token) {
      try {
        await fetch(`${AUTH}/logout`, {
          method: "POST",
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${session.access_token}`
          }
        });
      } catch { /* noop */ }
    }
    clearAuth();
  }

  async function handleAuthRedirect() {
    if (!enabled) return null;
    const raw = String(location.hash || "").replace(/^#/, "");
    if (!/access_token=/.test(raw)) return null;
    const params = new URLSearchParams(raw);
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (!accessToken || !refreshToken) return null;
    writeSession({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: Number(params.get("expires_in")) || 3600
    });
    authUser = await getAuthUser();
    if (!authUser) {
      clearAuth();
      return null;
    }
    profile = await loadProfile(authUser.id);
    // Убираем токены из адресной строки, возвращаем нормальный роут.
    try { history.replaceState(null, "", `${location.pathname}${location.search}#/home`); } catch { /* noop */ }
    return currentUser();
  }

  function currentUser() {
    if (!profile) return null;
    return {
      ...profile,
      email: authUser?.email || "",
      createdAt: authUser?.created_at || ""
    };
  }

  async function updateProfile(patch) {
    if (!authUser) throw new Error("Сначала войдите в аккаунт.");
    const payload = {};
    if (patch.name !== undefined) payload.username = String(patch.name).trim();
    if (patch.bio !== undefined) payload.bio = String(patch.bio).trim().slice(0, 240);
    if (patch.distro !== undefined) payload.distro = String(patch.distro).trim().slice(0, 48) || "Linux";
    if (patch.location !== undefined) payload.location = String(patch.location).trim().slice(0, 48);
    const rows = await api(`profiles?id=eq.${encodeURIComponent(authUser.id)}`, {
      method: "PATCH",
      body: payload,
      prefer: "return=representation"
    });
    profile = mapProfile(rows[0]);
    return currentUser();
  }

  async function updatePassword(oldPassword, newPassword) {
    if (!authUser?.email) throw new Error("Нет email для проверки пароля.");
    const verified = await rawAuth("token?grant_type=password", {
      body: { email: authUser.email, password: oldPassword }
    });
    if (!verified?.access_token) throw new Error("Текущий пароль неверен.");
    writeSession(verified);
    const response = await fetch(`${AUTH}/user`, {
      method: "PUT",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ password: newPassword })
    });
    await parseResponse(response);
    return true;
  }

  async function createThread({ category, title, body, tags }) {
    if (!authUser) throw new Error("Войдите, чтобы создать тему.");
    const rows = await api("threads", {
      method: "POST",
      body: {
        author_id: authUser.id,
        category,
        title,
        body,
        tags: tags || []
      },
      prefer: "return=representation"
    });
    return mapThread(rows[0]);
  }

  async function addReply(threadId, body) {
    if (!authUser) throw new Error("Войдите, чтобы ответить.");
    const rows = await api("replies", {
      method: "POST",
      body: {
        thread_id: threadId,
        author_id: authUser.id,
        body
      },
      prefer: "return=representation"
    });
    return mapReply(rows[0]);
  }

  async function toggleLike(threadId, liked) {
    if (!authUser) throw new Error("Войдите, чтобы оценить тему.");
    if (liked) {
      await api(`thread_likes?thread_id=eq.${encodeURIComponent(threadId)}&user_id=eq.${encodeURIComponent(authUser.id)}`, { method: "DELETE" });
      return false;
    }
    await api("thread_likes", {
      method: "POST",
      body: { thread_id: threadId, user_id: authUser.id },
      prefer: "return=minimal"
    });
    return true;
  }

  async function toggleReplyLike(replyId, liked) {
    if (!authUser) throw new Error("Войдите, чтобы оценить ответ.");
    if (liked) {
      await api(`reply_likes?reply_id=eq.${encodeURIComponent(replyId)}&user_id=eq.${encodeURIComponent(authUser.id)}`, { method: "DELETE" });
      return false;
    }
    await api("reply_likes", {
      method: "POST",
      body: { reply_id: replyId, user_id: authUser.id },
      prefer: "return=minimal"
    });
    return true;
  }

  async function toggleBookmark(threadId, bookmarked) {
    if (!authUser) throw new Error("Войдите, чтобы сохранять темы.");
    if (bookmarked) {
      await api(`thread_bookmarks?thread_id=eq.${encodeURIComponent(threadId)}&user_id=eq.${encodeURIComponent(authUser.id)}`, { method: "DELETE" });
      return false;
    }
    await api("thread_bookmarks", {
      method: "POST",
      body: { thread_id: threadId, user_id: authUser.id },
      prefer: "return=minimal"
    });
    return true;
  }

  async function toggleNewsBookmark(newsId, bookmarked) {
    if (!authUser) throw new Error("Войдите, чтобы сохранять новости.");
    if (bookmarked) {
      await api(`news_bookmarks?news_id=eq.${encodeURIComponent(newsId)}&user_id=eq.${encodeURIComponent(authUser.id)}`, { method: "DELETE" });
      return false;
    }
    await api("news_bookmarks", {
      method: "POST",
      body: { news_id: newsId, user_id: authUser.id },
      prefer: "return=minimal"
    });
    return true;
  }

  async function updateThread(threadId, patch) {
    const rows = await api(`threads?id=eq.${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      body: patch,
      prefer: "return=representation"
    });
    return rows[0] || null;
  }

  async function updateReply(replyId, body) {
    const rows = await api(`replies?id=eq.${encodeURIComponent(replyId)}`, {
      method: "PATCH",
      body: { body },
      prefer: "return=representation"
    });
    return rows[0] || null;
  }

  async function deleteReply(replyId) {
    await api(`replies?id=eq.${encodeURIComponent(replyId)}`, { method: "DELETE" });
    return true;
  }

  async function deleteThread(threadId) {
    await api(`threads?id=eq.${encodeURIComponent(threadId)}`, { method: "DELETE" });
    return true;
  }

  async function incrementViews(threadId) {
    try {
      await api("rpc/increment_thread_views", {
        method: "POST",
        body: { p_thread: threadId },
        prefer: "return=minimal"
      });
    } catch { /* просмотры не критичны */ }
  }

  window.MOON_CLOUD = {
    enabled,
    init,
    handleAuthRedirect,
    signUp,
    signIn,
    signOut,
    currentUser,
    updateProfile,
    updatePassword,
    fetchAll,
    createThread,
    addReply,
    toggleLike,
    toggleReplyLike,
    toggleBookmark,
    toggleNewsBookmark,
    updateThread,
    updateReply,
    deleteReply,
    deleteThread,
    incrementViews,
    clearAuth,
    hasSession: () => Boolean(session?.access_token)
  };
})();
