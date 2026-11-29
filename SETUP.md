# Настройка moon за 5 минут

Проект уже подключён к Supabase и GitHub. Осталось выполнить SQL и включить общий вход.

## 1. SQL-схема (2 минуты)

1. Открой [SQL Editor проекта](https://supabase.com/dashboard/project/lxwykkpwurptqojipwgr/sql/new).
2. Нажми **New query**.
3. Открой файл `supabase/schema.sql` любым редактором (Блокнот, VS Code).
4. Скопируй **весь** текст и вставь в SQL Editor.
5. Нажми **Run** (или `Ctrl + Enter`).
6. Должно появиться `Success. No rows returned`.

Если появилась ошибка — пришли её текст, я исправлю.

## 2. Вход без подтверждения почты (30 секунд)

1. Открой [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/lxwykkpwurptqojipwgr/auth/providers).
2. Найди блок **Email**.
3. Выключи **Confirm email**.
4. Нажми **Save**.

Так пользователь сразу попадает в аккаунт после регистрации.

Если хочешь оставить подтверждение почты:

1. Открой [Authentication → URL Configuration](https://supabase.com/dashboard/project/lxwykkpwurptqojipwgr/auth/url-configuration).
2. **Site URL**: `https://monadei.github.io/moon/`.
3. **Redirect URLs** → Add URL: `https://monadei.github.io/moon/**`.
4. Save.

Иначе ссылка из письма может уйти на localhost.

## 3. Проверка

1. Открой https://monadei.github.io/moon/
2. Нажми **Регистрация**.
3. Создай аккаунт. Ты — первый, поэтому получишь роль `admin`.
4. Создай тему и ответь в ней.
5. Открой Supabase → **Table Editor → profiles / threads / replies** — строки должны появиться.

## 4. Что где лежит

- `assets/js/config.js` — Supabase URL, publishable key, GitHub-ссылка.
- `supabase/schema.sql` — таблицы, RLS, триггеры.
- `.github/workflows/deploy.yml` — публикация сайта.
- `.github/workflows/update-news.yml` — RSS каждые 3 часа.
- `data/news.json` — новостная лента.

## Если что-то не работает

- **«Supabase не ответил»** — схема не выполнена или Project URL неверный.
- **Регистрация пишет «Email not confirmed»** — включён Confirm email, подтверди почту или выключи его.
- **После входа пусто** — проверь RLS-политики: должен быть выполнен весь `schema.sql`, а не часть.
- **404 на GitHub Pages** — в Settings → Pages источник должен быть **GitHub Actions**, а не ветка.
