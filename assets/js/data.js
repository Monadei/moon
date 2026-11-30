/* ============================================================
   moon — контент по умолчанию.
   Это стартовые темы, профили, дистрибутивы и новости.
   Пользовательские данные хранятся отдельно (localStorage).
   ============================================================ */
(function () {
  "use strict";

  const CATEGORIES = [
    { id: "general", name: "Обо всём", short: "general", desc: "Любые темы: Linux, железо, работа и жизнь", icon: "i-message", hue: 100 },
    { id: "distros", name: "Дистрибутивы", short: "distro", desc: "Выбор, установка и сравнение систем", icon: "i-disc", hue: 195 },
    { id: "help", name: "Помощь", short: "help", desc: "Ошибки, конфиги и спасение системы", icon: "i-shield", hue: 350 },
    { id: "rice", name: "Райсы", short: "rice", desc: "Скриншоты, dotfiles и кастомизация", icon: "i-sparkles", hue: 280 },
    { id: "news", name: "Новости", short: "news", desc: "Ядро, обновления и релизы", icon: "i-newspaper", hue: 165 },
    { id: "dev", name: "Разработка", short: "dev", desc: "Код, пакеты, скрипты и автоматизация", icon: "i-code", hue: 45 }
  ];

  const NEWS_CATEGORIES = [
    { id: "all", name: "Всё" },
    { id: "gaming", name: "Игры" },
    { id: "cinema", name: "Кино" },
    { id: "music", name: "Музыка" },
    { id: "tech", name: "Технологии" },
    { id: "general", name: "В мире" },
    { id: "kernel", name: "Ядро" },
    { id: "distro", name: "Дистрибутивы" },
    { id: "desktop", name: "Рабочий стол" },
    { id: "security", name: "Безопасность" },
    { id: "hardware", name: "Железо" }
  ];

  const PROFILES = [];

  const THREADS = [];

  const DISTROS = [
    {
      id: "arch",
      name: "Arch Linux",
      logo: "A",
      hue: 199,
      tagline: "Ты сам собираешь свою систему",
      difficulty: 4,
      model: "Rolling",
      pkg: "pacman + AUR",
      desktop: "любой",
      bestFor: "Тем, кто хочет понимать каждый слой",
      description: "Минималистичный rolling-дистрибутив с лучшей документацией в индустрии. Ставится руками, настраивается руками, ломается тоже руками — зато вы точно знаете, что внутри.",
      pros: ["Arch Wiki — золотой стандарт", "AUR закрывает почти всё", "Полный контроль над системой"],
      cons: ["Нет графического установщика", "Обновления требуют внимания", "Новичку будет больно"],
      url: "https://archlinux.org"
    },
    {
      id: "cachyos",
      name: "CachyOS",
      logo: "C",
      hue: 88,
      tagline: "Arch, но с турбиной",
      difficulty: 3,
      model: "Rolling",
      pkg: "pacman + AUR",
      desktop: "KDE / GNOME / Hyprland",
      bestFor: "Игрокам и тем, кто хочет Arch без боли",
      description: "Оптимизированная сборка Arch с готовыми ядрами, BORE-планировщиком и удобным установщиком. Даёт небольшой прирост и дружелюбный старт, сохраняя совместимость с AUR.",
      pros: ["Готовые оптимизации", "Простой установщик", "Хорош для игр"],
      cons: ["Зависимость от repos проекта", "Не «чистый» Arch", "Прирост не всегда заметен"],
      url: "https://cachyos.org"
    },
    {
      id: "fedora",
      name: "Fedora",
      logo: "f",
      hue: 215,
      tagline: "Свежий Linux без хаоса",
      difficulty: 2,
      model: "Fixed (6 мес.)",
      pkg: "dnf",
      desktop: "GNOME / KDE / Atomic",
      bestFor: "Разработчикам и тем, кто хочет новое, но стабильное",
      description: "Быстрый, технологичный дистрибутив с отличной поддержкой Wayland и свежими версиями ПО. Fedora часто первой получает новые технологии, оставаясь достаточно предсказуемой.",
      pros: ["Свежие пакеты", "Отличный GNOME/KDE", "Сильная безопасность"],
      cons: ["Короткий цикл поддержки", "Нужен RPM Fusion для кодеков", "Иногда ломается после обновления"],
      url: "https://fedoraproject.org"
    },
    {
      id: "ubuntu",
      name: "Ubuntu",
      logo: "◉",
      hue: 26,
      tagline: "Linux, с которого начинают",
      difficulty: 1,
      model: "LTS / 6 мес.",
      pkg: "apt + snap",
      desktop: "GNOME",
      bestFor: "Новичкам и корпоративной среде",
      description: "Самый узнаваемый Linux с огромной экосистемой, поддержкой вендоров и LTS-релизами на 5 лет. Прощает ошибки, но иногда раздражает Snap-пакетами.",
      pros: ["Максимум гайдов", "LTS на 5 лет", "Поддержка железа из коробки"],
      cons: ["Snap вызывает споры", "Иногда устаревшие пакеты", "Телеметрия (отключаемая)"],
      url: "https://ubuntu.com"
    },
    {
      id: "debian",
      name: "Debian",
      logo: "D",
      hue: 348,
      tagline: "Стабильность как религия",
      difficulty: 2,
      model: "Stable (2 года)",
      pkg: "apt",
      desktop: "любой",
      bestFor: "Серверам и тем, кто ценит покой",
      description: "Универсальная основа, на которой стоит половина интернета. Выпуски редкие, зато стабильные; новое ПО — через backports или Flatpak. Идеален для серверов и консервативных рабочих машин.",
      pros: ["Легендарная стабильность", "Огромный репозиторий", "Свобода от вендор-лока"],
      cons: ["Старые версии ПО", "Нужны backports", "Не для любителей новинок"],
      url: "https://debian.org"
    },
    {
      id: "nixos",
      name: "NixOS",
      logo: "N",
      hue: 188,
      tagline: "Система как код",
      difficulty: 5,
      model: "Fixed (6 мес.)",
      pkg: "nix",
      desktop: "любой",
      bestFor: "Инженерам и любителям воспроизводимости",
      description: "Декларативная система, где вся конфигурация описана в файлах, а откат — штатная операция. Кривая обучения крутая, но взамен вы получаете воспроизводимость и атомарные обновления.",
      pros: ["Атомарные откаты", "Воспроизводимость", "Огромный nixpkgs"],
      cons: ["Сложный порог входа", "Не всё работает из коробки", "Документация неровная"],
      url: "https://nixos.org"
    },
    {
      id: "mint",
      name: "Linux Mint",
      logo: "M",
      hue: 145,
      tagline: "Скучно — значит надёжно",
      difficulty: 1,
      model: "LTS (2 года)",
      pkg: "apt + Flatpak",
      desktop: "Cinnamon / Xfce / MATE",
      bestFor: "Переезжающим с Windows",
      description: "Дружелюбный дистрибутив на базе Ubuntu LTS с классическим рабочим столом Cinnamon. Минимум сюрпризов, максимум привычных паттернов — идеальная первая Linux-система.",
      pros: ["Понятный интерфейс", "Стабильная база", "Хорошая локализация"],
      cons: ["Не самые свежие пакеты", "Wayland только в 27", "Меньше эксперимента"],
      url: "https://linuxmint.com"
    },
    {
      id: "opensuse",
      name: "openSUSE Tumbleweed",
      logo: "S",
      hue: 102,
      tagline: "Rolling с парашютом",
      difficulty: 3,
      model: "Rolling",
      pkg: "zypper",
      desktop: "KDE / GNOME / Xfce",
      bestFor: "Тем, кто хочет rolling без ежедневного риска",
      description: "Rolling-дистрибутив с автоматическим тестированием snapshots и откатом через Btrfs. Отличный KDE, сильный YaST и разумный баланс между свежестью и стабильностью.",
      pros: ["Snapshots и откат", "Отличный KDE", "Хорошая система сборки"],
      cons: ["Меньше гайдов", "zypper непривычен", "Иногда сложные конфликты"],
      url: "https://opensuse.org"
    },
    {
      id: "gentoo",
      name: "Gentoo",
      logo: "G",
      hue: 268,
      tagline: "Собери себя сам",
      difficulty: 5,
      model: "Rolling",
      pkg: "portage",
      desktop: "любой",
      bestFor: "Экспериментаторам и любителям оптимизации",
      description: "Дистрибутив, где почти всё собирается из исходников под ваше железо. Даёт глубокое понимание Linux и гибкость, но требует времени, терпения и готовности читать документацию.",
      pros: ["Максимальная кастомизация", "USE-флаги", "Глубокое понимание системы"],
      cons: ["Долгие сборки", "Высокий порог входа", "Легко сломать зависимости"],
      url: "https://gentoo.org"
    }
  ];

  const NEWS = [
    {
      id: "nixos-2611",
      title: "NixOS 26.11: GNOME 51, Plasma 6.8 и обновлённый установщик",
      excerpt: "Свежий релиз NixOS приехал с двумя актуальными рабочими столами и обновлённым установщиком. Главное — без сюрпризов.",
      lede: "NixOS 26.11 — очередной полугодовой релиз декларативного дистрибутива. Внутри — GNOME 51, KDE Plasma 6.8, свежее ядро и обновлённые модули, которые потребуют внимания при переезде со старой ветки.",
      points: [
        "GNOME 51 и KDE Plasma 6.8 доступны из коробки;",
        "свежее ядро и обновлённые профили для новых установок;",
        "обновлённый установщик и профили для ноутбуков;",
        "несколько модулей `services.*` изменили поведение — читайте release notes."
      ],
      category: "distro",
      source: "NixOS",
      sourceUrl: "https://nixos.org",
      url: "https://github.com/NixOS/nixpkgs/releases/tag/26.11",
      date: "2026-11-29T08:00:00+03:00",
      readTime: 5,
      tags: ["NixOS", "GNOME", "Plasma", "релиз"],
      curated: true
    },
    {
      id: "mint-27-beta",
      title: "Linux Mint 27 beta: полный Wayland и пять новых приложений",
      excerpt: "Cinnamon 6.9 полностью переехал на Wayland. Вместе с ним — новый терминал Velocity, календарь Clockenstein и менеджер архивов Unfold.",
      lede: "Linux Mint 27 beta уже доступна для тестирования. Это первый релиз, где Cinnamon официально работает на Wayland без оговорок: 3D-ускорение, HiDPI, дробное масштабирование и раскладки клавиатуры заявлены как рабочие.",
      points: [
        "Cinnamon 6.9 и полноценная Wayland-сессия;",
        "новые приложения: Velocity, Clockenstein, Superlight, Unfold и Xepub;",
        "база — Ubuntu 26.04 LTS;",
        "стабильный релиз ожидается ближе к Рождеству."
      ],
      category: "distro",
      source: "Phoronix",
      sourceUrl: "https://www.phoronix.com",
      url: "https://www.phoronix.com/news/Linux-Mint-27-Beta",
      date: "2026-11-27T17:37:00+03:00",
      readTime: 4,
      tags: ["Linux Mint", "Cinnamon", "Wayland"],
      curated: true
    },
    {
      id: "cachyos-november",
      title: "CachyOS November 2026: recovery-среда и поддержка EAC v2",
      excerpt: "Ноябрьский ISO принёс средство восстановления системы, поддержку Easy Anti-Cheat v2 и ядро 7.3.5.",
      lede: "CachyOS продолжает наращивать удобство для игроков и не только. В ноябрьском релизе появилась самодостаточная среда `cachyos-recovery`, которая помогает поднять систему после неудачного обновления, а также поддержка Easy Anti-Cheat Linux v2.",
      points: [
        "новая recovery-среда для восстановления загрузки;",
        "EAC v2 при включённых Secure Boot и IOMMU;",
        "Package Installer 2.0 для pacman, AUR, Flatpak и AppImage;",
        "ядро Linux 7.3.5 и обновлённые драйверы."
      ],
      category: "distro",
      source: "Phoronix",
      sourceUrl: "https://www.phoronix.com",
      url: "https://www.phoronix.com/news/CachyOS-November-2026",
      date: "2026-11-22T16:15:00+03:00",
      readTime: 4,
      tags: ["CachyOS", "Arch", "игры", "EAC"],
      curated: true
    },
    {
      id: "linux-74-rc4",
      title: "Linux 7.4-rc4: «It's huge» — финальная прямая перед релизом",
      excerpt: "Четвёртый кандидат оказался неожиданно большим. Стабильный 7.4 ожидается в конце декабря.",
      lede: "Линус Торвальдс выпустил Linux 7.4-rc4 и назвал его огромным. Около половины изменений — драйверы, но есть и важные улучшения в NVMe, поддержке новых CPU и сетевом стеке. Релиз 7.4 должен состояться до конца года.",
      points: [
        "параллельное удаление NVMe namespaces для производительности;",
        "CPU family/model ID для Intel Razor Lake и Coral Rapids;",
        "много правок в GPU, USB, звуке и сетевых драйверах;",
        "стабильный релиз ожидается в конце декабря 2026."
      ],
      category: "kernel",
      source: "Phoronix",
      sourceUrl: "https://www.phoronix.com",
      url: "https://www.phoronix.com/news/Linux-7.4-rc4-Released",
      date: "2026-11-22T23:13:00+03:00",
      readTime: 3,
      tags: ["ядро", "Linux 7.4", "rc4"],
      curated: true
    },
    {
      id: "debian-138",
      title: "Debian 13.8: 150+ security-обновлений и свежий Rust",
      excerpt: "Плановый ISO-релиз Trixie закрывает полторы сотни advisories — от Chromium до ядра и LibreOffice.",
      lede: "Debian 13.8 — это обновление стабильной ветки Trixie, а не новый мажорный релиз. Оно включает более 150 security-обновлений и множество исправлений ошибок, включая пересборку Rust-пакетов и исправление утечек памяти.",
      points: [
        "150+ Debian Security Advisories закрыто;",
        "пересобраны Rust-пакеты и зависимости OpenSSL/Glibc;",
        "исправлено управление цветом Wayland в KWin;",
        "обновлена совместимость с Thunderbird 153."
      ],
      category: "security",
      source: "Phoronix",
      sourceUrl: "https://www.phoronix.com",
      url: "https://www.phoronix.com/news/Debian-13.8-Released",
      date: "2026-11-21T13:20:00+03:00",
      readTime: 3,
      tags: ["Debian", "безопасность", "Trixie"],
      curated: true
    },
    {
      id: "plasma-68",
      title: "Plasma 6.8: 30 лет KDE, HDR и конец X11-сессий",
      excerpt: "Юбилейный релиз KDE сделал ставку на Wayland, улучшил HDR и принёс бету Union — единой темы для Qt.",
      lede: "Plasma 6.8 вышла 14 октября, в день 30-летия KDE. Это не просто косметическое обновление: проект официально сворачивает X11-сессии, улучшает HDR-рендеринг и делает удалённый рабочий стол пригодным для повседневной работы.",
      points: [
        "полное прощание с X11-сессиями, XWayland остаётся;",
        "тройная буферизация NVIDIA по умолчанию;",
        "улучшенный HDR и поддержка HLG;",
        "Union beta — единая тема для Qt Quick и Qt Widgets."
      ],
      category: "desktop",
      source: "KDE",
      sourceUrl: "https://kde.org",
      url: "https://kde.org/announcements/plasma/6/6.8.0/",
      date: "2026-10-14T20:00:00+03:00",
      readTime: 6,
      tags: ["KDE", "Plasma", "Wayland", "HDR"],
      curated: true
    },
    {
      id: "ubuntu-2610",
      title: "Ubuntu 26.10: все coreutils на Rust и курс на Wayland",
      excerpt: "Первый крупный дистрибутив, где базовые утилиты полностью собраны на Rust. Что это меняет для пользователя?",
      lede: "Ubuntu 26.10 стала важной вехой: все coreutils в системе собраны на Rust. Для обычного пользователя изменения почти незаметны, но для индустрии это сигнал, что Rust в системном слое стал нормой. Релиз поддерживается до июля 2027 года.",
      points: [
        "100% Rust coreutils в базовой системе;",
        "поддержка до июля 2027 года;",
        "обновлённый Wayland-стек и NVIDIA;",
        "улучшения в установщике и Snap."
      ],
      category: "distro",
      source: "Ubuntu",
      sourceUrl: "https://ubuntu.com",
      url: "https://ubuntu.com/blog",
      date: "2026-10-08T18:00:00+03:00",
      readTime: 5,
      tags: ["Ubuntu", "Rust", "coreutils"],
      curated: true
    },
    {
      id: "fedora-44",
      title: "Fedora 44: GNOME 50, Plasma 6.6 и Wine NTSYNC",
      excerpt: "Весенний релиз Fedora принёс GNOME 50, обновлённый KDE и автоматическую настройку NTSYNC для Steam и Wine.",
      lede: "Fedora Linux 44 вышла 28 апреля 2026 года. Главные изменения — GNOME 50 в Workstation, Plasma 6.6 в KDE-редакции и включение NTSYNC для пакетов Wine и Steam, что заметно улучшает совместимость с Windows-играми.",
      points: [
        "GNOME 50 с улучшениями доступности и цветопередачи;",
        "Plasma 6.6 и новый Plasma Login Manager;",
        "NTSYNC включается автоматически для Wine и Steam;",
        "MariaDB 11.8 по умолчанию, Btrfs для /boot в Cloud."
      ],
      category: "distro",
      source: "Fedora Magazine",
      sourceUrl: "https://fedoramagazine.org",
      url: "https://fedoramagazine.org/announcing-fedora-linux-44/",
      date: "2026-04-28T19:00:00+03:00",
      readTime: 5,
      tags: ["Fedora", "GNOME", "KDE", "NTSYNC"],
      curated: true
    },
    {
      id: "arch-iso-2611",
      title: "Arch Linux 2026.11.01: свежий ISO и ядро 7.2",
      excerpt: "Ежемесячный образ Arch обновился до ноябрьского среза. Для существующих систем достаточно обычного pacman -Syu.",
      lede: "Arch Linux выпустил ноябрьский установочный образ. Он интересен прежде всего тем, кто ставит систему с нуля: внутри свежее ядро, обновлённые пакеты и актуальный установщик. Для уже установленных систем отдельное обновление ISO не требуется.",
      points: [
        "ISO от 1 ноября 2026 года;",
        "ядро 7.2.x в установочном образе;",
        "обновлённые ключи и подписи пакетов;",
        "для существующих систем — обычный `pacman -Syu`."
      ],
      category: "distro",
      source: "Arch Linux",
      sourceUrl: "https://archlinux.org",
      url: "https://archlinux.org/download/",
      date: "2026-11-01T12:00:00+03:00",
      readTime: 2,
      tags: ["Arch", "ISO", "rolling"],
      curated: true
    }
  ];

  window.KC_DATA = {
    categories: CATEGORIES,
    newsCategories: NEWS_CATEGORIES,
    profiles: PROFILES,
    threads: THREADS,
    distros: DISTROS,
    news: NEWS,
    recentNewsFallback: NEWS
  };
})();
