# moon

**Минималистичный Linux-форум: сразу темы, без обложки и визуального шума.**

Сайт: [monadei.github.io/moon](https://monadei.github.io/moon/) · GitHub: [Monadei/moon](https://github.com/Monadei/moon)

---

## Что внутри

- **Сразу форум.** Главной страницы нет: корень сайта открывает список тем.
- **Регистрация и вход** через Supabase Auth: аккаунты, сессии, смена пароля.
- **Общий форум**: темы, ответы, лайки, решения, закладки. Данные в PostgreSQL, а не в localStorage.
- **Без фейковых людей** — никаких стартовых профилей и придуманных тем. Только реальные аккаунты.
- **Новости Linux** — кураторская подборка + автообновление из RSS через GitHub Actions.
- **Каталог дистрибутивов** — 9 систем, сложность, модель обновлений, плюсы и минусы.
- **Только чёрно-белая тема.** Никаких переключателей, градиентов и стеклянных эффектов.
- **Быстрая мобильная версия**: нижние вкладки, bottom-sheet модалки, без blur, filter и тяжёлых анимаций.
- **Поиск** по темам, новостям и дистрибутивам: `Ctrl/Cmd + K` или `/`.
- Без фреймворков, сборщиков и трекеров. Чистые HTML, CSS, JS.

## Быстрый старт локально

```bash
cd moon
python -m http.server 8765
```

Открой `http://127.0.0.1:8765/`.

Не открывай `index.html` двойным кликом: `fetch` новостей и Supabase работают по HTTP/HTTPS.

## Supabase

Проект уже прописан в `assets/js/config.js`:

```js
supabaseUrl: "https://lxwykkpwurptqojipwgr.supabase.co",
supabaseAnonKey: "sb_publishable_..."
```

Ключ `publishable/anon` публичный — он и должен быть в клиенте. **Service role key сюда вставлять нельзя.**

### 1. Схема

Открой **Supabase → SQL Editor → New query**, вставь весь файл [`supabase/schema.sql`](supabase/schema.sql) и нажми **Run**. Должно появиться `Success. No rows returned`.

Схема создаёт:

- `profiles`, `threads`, `replies`, `thread_likes`, `reply_likes`, `thread_bookmarks`, `news_bookmarks`;
- триггер регистрации: профиль создаётся автоматически, первый пользователь — `admin`;
- RLS-политики: читать может любой, писать — только автор; закреплять/закрывать — модератор;
- защиту от самостоятельной выдачи роли и от ответов в закрытую тему;
- RPC `increment_thread_views` для просмотров.

### 2. Auth

**Authentication → Providers → Email**:

- для мгновенного входа выключи **Confirm email**;
- если оставляешь подтверждение — добавь `https://monadei.github.io/moon/` в **Authentication → URL Configuration → Redirect URLs**. После письма пользователь вернётся на сайт, токен подхватится автоматически.

### 3. Проверка

Зарегистрируйся на сайте. В **Table Editor → profiles** должна появиться строка, в `threads` — тема после создания. Если нет — смотри консоль браузера и `Logs` в Supabase.

## Публикация на GitHub Pages

Репозиторий уже настроен на деплой через Actions:

- `.github/workflows/deploy.yml` — сборка и публикация статики;
- `.github/workflows/update-news.yml` — RSS каждые 3 часа;
- `.nojekyll` — отключает Jekyll;
- **Settings → Pages → Build and deployment → Source: GitHub Actions**.

После пуша в `main` сайт появится на `https://<user>.github.io/moon/`.

Если репозиторий называется иначе, поправь `githubUrl` в `assets/js/config.js` и URL в README.

## Новости

`scripts/update-news.mjs` собирает RSS без зависимостей:

- Phoronix, Planet KDE, Fedora Magazine, Ubuntu Blog, Arch News,
- OMG! Ubuntu, 9to5Linux, LWN, GamingOnLinux.

Скрипт нормализует записи, убирает рекламу и не-Linux материалы, дедуплицирует и пишет `data/news.json`. GitHub Actions коммитит файл, после чего `deploy.yml` перепубликует сайт.

Локально:

```bash
node scripts/update-news.mjs
```

## Производительность

Дизайн намеренно лёгкий:

- нет `backdrop-filter`, `filter` и полноэкранных blur-слоёв;
- нет фоновых анимаций, орбов, бегущих строк и свечения за курсором;
- один шрифт Manrope + системный моноширинный;
- список тем и новостей — обычные строки, без тяжёлых карточек.

Это важно для телефонов: страница остаётся отзывчивой даже на длинной ленте.

## Структура

```text
moon/
├── index.html                  # оболочка, SVG-спрайт, шрифты
├── 404.html                    # редирект для GitHub Pages
├── manifest.webmanifest        # PWA-манифест
├── assets/
│   ├── css/style.css           # минималистичная дизайн-система
│   ├── img/favicon.svg         # луна
│   └── js/
│       ├── config.js           # Supabase, ссылки, настройки
│       ├── data.js             # категории, дистрибутивы, кураторские новости
│       ├── cloud.js            # Supabase REST/Auth клиент
│       ├── store.js            # данные, права, локальный fallback
│       └── app.js              # роутер, рендер, формы, модалки
├── data/news.json              # лента новостей (обновляется ботом)
├── scripts/update-news.mjs     # RSS-сборщик
├── supabase/schema.sql         # SQL для проекта
└── .github/workflows/          # деплой и новости
```

## Права и роли

- `member` — создаёт темы, отвечает, ставит лайки, сохраняет.
- `moderator` — плюс закрепление, закрытие и удаление любых тем.
- `admin` — то же плюс управление ролями (через Supabase Table Editor).

Первый зарегистрированный получает `admin` автоматически. Сменить роль можно в `profiles.role` в Supabase.

## Безопасность

- Пароли обрабатывает Supabase Auth; сайт их не видит и не хранит.
- Доступ к таблицам ограничен RLS. Клиент не может выдать себе роль или закрепить тему.
- `publishable`-ключ публичен by design. **Никогда** не коммить `service_role` key.
- XSS: пользовательский Markdown экранируется, затем применяется белый список разметки.
- GitHub Pages отдаёт статику; серверных секретов в репозитории нет.

## Ограничения

- GitHub Pages не запускает серверный код — вся логика в Supabase.
- Обновление ленты и новых тем у других людей — раз в 40 секунд (polling). Realtime можно включить в `cloud.js`.
- Бесплатный Supabase может засыпать при простое; первый запрос будет медленнее.
- Просмотры тем приблизительные (RPC + локальный инкремент).

## Идеи развития

Смотри [`ИДЕИ.md`](ИДЕИ.md): Realtime, Telegram-дайджест, сравнение дистрибутивов, репутация, модераторская панель, PWA-пуши и многое другое.

## Лицензия

MIT. Linux® — торговая марка Linus Torvalds. Названия дистрибутивов принадлежат их авторам.

