/* moon — конфигурация сайта.
   Меняйте только значения ниже. Всё остальное трогать не нужно. */
window.KC_CONFIG = {
  siteName: "moon",
  tagline: "твой Linux. твои правила.",
  // Ссылка на ваш репозиторий. Появится в подвале и в README.
  githubUrl: "https://github.com/Monadei/moon",
  telegramUrl: "",
  // Сколько дней хранить сессию в браузере.
  sessionDays: 30,
  // Новости: путь к JSON, который обновляет GitHub Actions.
  newsUrl: "data/news.json",
  // Реальный общий форум. Ключ anon/publishable публичный — это нормально.
  // Оставьте пустым, чтобы сайт работал локально без сервера.
  supabaseUrl: "https://lxwykkpwurptqojipwgr.supabase.co",
  supabaseAnonKey: "sb_publishable_V7Vy7Erhnf1x20raFeEtnw_CNrIsnQs",
  // Необязательно: ссылка на форму обратной связи / Telegram.
  feedbackUrl: "",
  // Первый зарегистрированный пользователь получает роль администратора.
  firstUserIsAdmin: true
};
