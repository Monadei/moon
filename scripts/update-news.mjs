#!/usr/bin/env node
/**
 * moon — сборщик новостей из открытых RSS.
 *
 * Запускается GitHub Actions по расписанию, читает несколько Linux-лент,
 * нормализует записи и обновляет data/news.json. Никаких зависимостей.
 *
 * Локально: node scripts/update-news.mjs
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NEWS_FILE = join(ROOT, "data", "news.json");
const MAX_ITEMS = 72;
const MAX_AGE_DAYS = 180;
const MAX_PER_SOURCE = 7;
const MAX_PER_CATEGORY = 20;

const FEEDS = [
  {
    name: "Phoronix",
    short: "Phoronix",
    url: "https://www.phoronix.com/rss.php",
    home: "https://www.phoronix.com",
    category: "kernel"
  },
  {
    name: "Planet KDE",
    short: "KDE",
    url: "https://planet.kde.org/rss20.xml",
    home: "https://kde.org",
    category: "desktop"
  },
  {
    name: "Fedora Magazine",
    short: "Fedora",
    url: "https://fedoramagazine.org/feed/",
    home: "https://fedoramagazine.org",
    category: "distro"
  },
  {
    name: "Ubuntu Blog",
    short: "Ubuntu",
    url: "https://ubuntu.com/blog/feed",
    home: "https://ubuntu.com",
    category: "distro"
  },
  {
    name: "Arch Linux News",
    short: "Arch",
    url: "https://archlinux.org/feeds/news/",
    home: "https://archlinux.org",
    category: "distro"
  },
  {
    name: "OMG! Ubuntu",
    short: "OMG! Ubuntu",
    url: "https://www.omgubuntu.co.uk/feed",
    home: "https://www.omgubuntu.co.uk",
    category: "distro"
  },
  {
    name: "9to5Linux",
    short: "9to5Linux",
    url: "https://9to5linux.com/feed",
    home: "https://9to5linux.com",
    category: "distro"
  },
  {
    name: "LWN.net",
    short: "LWN",
    url: "https://lwn.net/headlines/rss",
    home: "https://lwn.net",
    category: "kernel"
  },
  {
    name: "GamingOnLinux",
    short: "GamingOnLinux",
    url: "https://www.gamingonlinux.com/article_rss.php",
    home: "https://www.gamingonlinux.com",
    category: "gaming"
  },
  {
    name: "DTF",
    short: "DTF",
    url: "https://dtf.ru/rss/all",
    home: "https://dtf.ru",
    category: "general"
  },
  {
    name: "PC Gamer",
    short: "PC Gamer",
    url: "https://www.pcgamer.com/rss/",
    home: "https://www.pcgamer.com",
    category: "gaming"
  },
  {
    name: "Rock Paper Shotgun",
    short: "RPS",
    url: "https://www.rockpapershotgun.com/feed",
    home: "https://www.rockpapershotgun.com",
    category: "gaming"
  },
  {
    name: "The Verge",
    short: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    home: "https://www.theverge.com",
    category: "tech"
  },
  {
    name: "Hacker News",
    short: "HN",
    url: "https://hnrss.org/frontpage",
    home: "https://news.ycombinator.com",
    category: "tech"
  },
  {
    name: "Habr",
    short: "Habr",
    url: "https://habr.com/ru/rss/news/?fl=ru",
    home: "https://habr.com",
    category: "tech"
  },
  {
    name: "Pitchfork",
    short: "Pitchfork",
    url: "https://pitchfork.com/rss/news/",
    home: "https://pitchfork.com",
    category: "music"
  },
  {
    name: "Variety",
    short: "Variety",
    url: "https://variety.com/feed/",
    home: "https://variety.com",
    category: "cinema"
  }
];

const CATEGORY_LABELS = {
  kernel: "ядро",
  distro: "дистрибутивы",
  desktop: "рабочий стол",
  security: "безопасность",
  hardware: "железо",
  gaming: "игры",
  tech: "технологии",
  cinema: "кино",
  music: "музыка",
  life: "жизнь",
  general: "в мире",
  dev: "разработка"
};

// Реклама, дайджесты и чужие ОС больше не отсекаются: форум — обо всём.
const SKIP_TITLE = /(black friday|cyber monday|coupon|discount|sponsored|giveaway|podcast|newsletter|weekly roundup|best deals?)/i;

const DISTRO_NAMES = [
  "nixos", "fedora", "ubuntu", "debian", "arch linux", "cachyos", "linux mint",
  "opensuse", "gentoo", "almalinux", "rocky linux", "manjaro", "pop!_os", "pop os"
];

function releaseSignature(title) {
  const text = String(title || "").toLowerCase();
  const distro = DISTRO_NAMES.find((name) => text.includes(name));
  if (!distro) return "";
  const version = text.match(/\b(\d{2}\.\d{2}|\d+\.\d+)\b/);
  return version ? `${distro}-${version[1]}` : "";
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeChar(parseInt(dec, 10)))
    .replace(/&(nbsp|amp|lt|gt|quot|apos|hellip|mdash|ndash|laquo|raquo|rsquo|lsquo|ldquo|rdquo|copy|reg|trade);/gi, (_, name) => {
      const map = {
        nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
        hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»",
        rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™"
      };
      return map[name.toLowerCase()] || "";
    });
}

function safeChar(code) {
  if (!Number.isFinite(code) || code < 1 || code > 0x10ffff) return "";
  try { return String.fromCodePoint(code); } catch { return ""; }
}

function stripHtml(value) {
  return decodeEntities(
    String(value || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/p>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function tagValue(block, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  if (!match) return "";
  return match[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .trim();
}

function itemLink(block) {
  const href = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
  if (href) return decodeEntities(href[1]).trim();
  return decodeEntities(tagValue(block, "link")).trim();
}

function itemDate(block) {
  const raw = tagValue(block, "pubDate") ||
    tagValue(block, "published") ||
    tagValue(block, "updated") ||
    tagValue(block, "dc:date") ||
    tagValue(block, "date");
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function categoryFor(title, summary, fallback) {
  const text = `${title} ${summary}`.toLowerCase();
  if (/(game|gaming|steam|proton|wine|easy anti-cheat|eac|mesa.*game|игр|гейм|консол|playstation|xbox|nintendo)/.test(text)) return "gaming";
  if (/(film|movie|cinema|trailer|box office|director|actor|actress|tv series|netflix|hbo|disney|marvel|anime|фильм|кино|сериал|режисс|акт[её]р|трейлер|прокат|аниме)/.test(text)) return "cinema";
  if (/(music|album|song|band|concert|tour|singer|rapper|музык|альбом|песн|групп|концерт|тур|пев)/.test(text)) return "music";
  if (/(cve-|vulnerab|security|exploit|advisory|backdoor|malware|ransomware|mitm)/.test(text)) return "security";
  if (/(kernel|linux \d+\.\d+|torvalds|rc\d|filesystem|btrfs|ext4|nvidia driver|amd gpu|intel gpu)/.test(text)) return "kernel";
  if (/(plasma|gnome|kde|cinnamon|cosmic|hyprland|sway|wayland|x11|desktop environment)/.test(text)) return "desktop";
  if (/(nvidia|amd|intel|gpu|cpu|ryzen|snapdragon|hardware|laptop|driver|usb4|thunderbolt)/.test(text)) return "hardware";
  if (/(release|released|iso|distro|fedora|ubuntu|debian|arch linux|nixos|opensuse|linux mint|alma|rocky|manjaro|pop!_os)/.test(text)) return "distro";
  if (/(tech|apple|google|microsoft|openai|chatgpt|gadget|smartphone|iphone|android|windows|macos|нейросет|искусственн|техно|смартфон|гаджет)/.test(text)) return "tech";
  return fallback || "general";
}

function categoryFromUrl(url) {
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (path.includes("/cinema/")) return "cinema";
    if (path.includes("/games/")) return "gaming";
    if (path.includes("/music/")) return "music";
    if (path.includes("/tech/")) return "tech";
  } catch { /* noop */ }
  return "";
}

function slugId(url) {
  return `auto-${createHash("sha1").update(url).digest("hex").slice(0, 12)}`;
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"].forEach((key) => {
      parsed.searchParams.delete(key);
    });
    return parsed.href.replace(/\/$/, "");
  } catch {
    return String(url || "").trim();
  }
}

function trimText(text, limit) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > limit * 0.6 ? lastSpace : limit).trim()}…`;
}

function parseFeed(xml, feed) {
  const itemRegex = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const items = [];
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[2];
    const title = stripHtml(tagValue(block, "title"));
    const link = itemLink(block);
    const rawDescription = tagValue(block, "description") ||
      tagValue(block, "summary") ||
      tagValue(block, "content:encoded") ||
      tagValue(block, "dc:content") ||
      tagValue(block, "content");
    const summary = stripHtml(rawDescription);
    const date = itemDate(block);
    if (!title || title.length < 12 || !link || !date) continue;
    if (SKIP_TITLE.test(title)) continue;

    const url = normalizeUrl(link);
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    if (!/^https?:$/.test(parsed.protocol)) continue;

    const ageMs = Date.now() - date.getTime();
    if (ageMs < -24 * 60 * 60 * 1000) continue;
    if (ageMs > MAX_AGE_DAYS * 24 * 60 * 60 * 1000) continue;

    const category = categoryFromUrl(url) || categoryFor(title, summary, feed.category);
    const cleanSummary = trimText(summary || title, 340);
    const words = cleanSummary.split(/\s+/).filter(Boolean).length;
    const item = {
      id: slugId(url),
      title: trimText(title, 180),
      excerpt: trimText(cleanSummary || title, 220),
      lede: trimText(cleanSummary || title, 900),
      points: [],
      category,
      source: feed.name,
      sourceUrl: feed.home,
      url,
      date: date.toISOString(),
      readTime: Math.max(2, Math.min(12, Math.round(words / 45) + 2)),
      tags: [feed.short, CATEGORY_LABELS[category] || category],
      curated: false
    };
    items.push(item);
  }
  return items;
}

async function fetchFeed(feed) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; MoonNewsBot/1.0; +https://github.com/)",
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"
      }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = await response.text();
    if (!/<(item|entry)\b/i.test(xml)) throw new Error("no feed items");
    const items = parseFeed(xml, feed);
    return { feed: feed.name, items };
  } finally {
    clearTimeout(timer);
  }
}

function dedupe(items) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const result = [];
  for (const item of items) {
    const urlKey = normalizeUrl(item.url).toLowerCase();
    const titleKey = String(item.title).toLowerCase().replace(/[^a-zа-яё0-9]+/gi, " ").trim();
    if (seenUrls.has(urlKey) || seenTitles.has(titleKey)) continue;
    seenUrls.add(urlKey);
    seenTitles.add(titleKey);
    result.push(item);
  }
  return result;
}

async function main() {
  let existing = { items: [] };
  try {
    existing = JSON.parse(await readFile(NEWS_FILE, "utf8"));
  } catch {
    existing = { items: [] };
  }

  const existingItems = Array.isArray(existing.items) ? existing.items : [];
  const curated = existingItems.filter((item) => item.curated === true);
  const previousAuto = existingItems.filter((item) => item.curated !== true);

  const results = await Promise.allSettled(FEEDS.map((feed) => fetchFeed(feed)));
  const fresh = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      console.log(`✓ ${FEEDS[index].name}: ${result.value.items.length}`);
      fresh.push(...result.value.items);
    } else {
      console.warn(`✗ ${FEEDS[index].name}: ${result.reason?.message || result.reason}`);
    }
  });

  // Если сеть недоступна целиком — сохраняем прошлую ленту, не затираем её.
  if (!fresh.length) {
    console.warn("Все ленты недоступны. data/news.json оставлен без изменений.");
    return;
  }

  const curatedUrls = new Set(curated.map((item) => normalizeUrl(item.url)));
  const curatedSignatures = new Set(curated.map((item) => releaseSignature(item.title)).filter(Boolean));
  const freshFiltered = fresh.filter((item) => {
    if (curatedUrls.has(normalizeUrl(item.url))) return false;
    const signature = releaseSignature(item.title);
    return !(signature && curatedSignatures.has(signature));
  });
  const autoPool = dedupe([...freshFiltered, ...previousAuto])
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  const auto = [];
  const bySource = new Map();
  const byCategory = new Map();
  for (const item of autoPool) {
    if (auto.length >= Math.max(0, MAX_ITEMS - curated.length)) break;
    const sourceCount = bySource.get(item.source) || 0;
    const categoryCount = byCategory.get(item.category) || 0;
    if (sourceCount >= MAX_PER_SOURCE || categoryCount >= MAX_PER_CATEGORY) continue;
    auto.push(item);
    bySource.set(item.source, sourceCount + 1);
    byCategory.set(item.category, categoryCount + 1);
  }
  // Добираем остаток, если разнообразие не заполнило лимит.
  if (auto.length < Math.max(0, MAX_ITEMS - curated.length)) {
    const selected = new Set(auto.map((item) => item.url));
    for (const item of autoPool) {
      if (auto.length >= Math.max(0, MAX_ITEMS - curated.length)) break;
      if (selected.has(item.url)) continue;
      auto.push(item);
    }
  }

  const items = [...curated, ...auto].sort((a, b) => new Date(b.date) - new Date(a.date));
  const before = JSON.stringify(existingItems);
  const after = JSON.stringify(items);

  if (before === after) {
    console.log("Новых материалов нет — файл не изменён.");
    return;
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    generatedBy: "rss",
    sources: FEEDS.map((feed) => feed.name),
    items
  };
  await writeFile(NEWS_FILE, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`Обновлено: ${items.length} материалов (${auto.length} из RSS).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
