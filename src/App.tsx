import { useState, useEffect } from "react";
import { supabase } from "./supabase";
import Admin from "./Admin";
import Auth from "./Auth";

type Review = {
  id: number;
  name: string;
  image_path: string | null;
  text: string;
  category: string;
};

const nav = ["Главная", "О преподавателе", "Обучение", "Отзывы", "Контакты"];

/** Base path for assets (works with GitHub Pages base: '/project/') */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BASE: string = (import.meta as any).env?.BASE_URL ?? "/";
const asset = (path: string) => `${BASE}${path.replace(/^\//, "")}`;

const reviewImage = (path: string | null) => {
  if (!path) return "";

  const { data } = supabase.storage
    .from("site-media")
    .getPublicUrl(path);

  return data.publicUrl;
};

function Site() {
  const [reviewData, setReviewData] = useState<Review[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [active, setActive] = useState("Главная");
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    const loadReviews = async () => {
      const { data, error } = await supabase
        .from("reviews")
        .select("*")
        .eq("published", true)
        .order("sort_order", { ascending: true });

      if (error) {
        console.error("Ошибка загрузки отзывов:", error);
      } else {
        setReviewData(data ?? []);
      }

      setLoadingReviews(false);
    };

    loadReviews();
  }, []);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    setMobileMenu(false);
  };

  const navTarget: Record<string, string> = {
    "Главная": "top",
    "О преподавателе": "about",
    "Обучение": "courses",
    "Отзывы": "reviews",
    "Контакты": "contact",
  };

  return (
    <div className="app-shell" id="top">
      <header className="header">
        <a
          className="brand"
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            scrollTo("top");
          }}
        >
          <span className="brand-mark">D</span>
          <span>
            DEUTSCH<span className="brand-dot">.</span>
            <small>LANGUAGE STUDIO</small>
          </span>
        </a>

        <button
          className="menu-toggle"
          onClick={() => setMobileMenu((v) => !v)}
          aria-label="Открыть меню"
        >
          {mobileMenu ? "×" : "☰"}
        </button>

        <nav className={mobileMenu ? "nav open" : "nav"}>
          {nav.map((item) => (
            <button
              key={item}
              className={active === item ? "nav-link active" : "nav-link"}
              onClick={() => {
                setActive(item);
                scrollTo(navTarget[item]);
              }}
            >
              {item}
            </button>
          ))}
          <a className="nav-link" href="?auth=1">
            Кабинет
          </a>
          <button className="nav-cta" onClick={() => scrollTo("contact")}>
            Записаться <span>↗</span>
          </button>
        </nav>
      </header>

      <main>
        {/* HERO */}
        <section className="hero section-wrap">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-line"></span>
              Deutsch lernen · persönlich & effektiv
            </div>

            <h1>
              Немецкий,
              <br />
              <em>который открывает</em>
              <br />
              возможности.
            </h1>

            <p className="hero-lead">
              Системное обучение с преподавателем, который помогает не просто
              изучать язык, а уверенно использовать его и достигать целей.
            </p>

            <div className="hero-actions">
              <button className="button-gold" onClick={() => scrollTo("contact")}>
                Записаться на занятие <span>↗</span>
              </button>
              <button className="button-quiet" onClick={() => scrollTo("about")}>
                Познакомиться <span>↓</span>
              </button>
            </div>

            <div className="hero-stats">
              <div>
                <strong>Индивидуально</strong>
                <small>План под ваши цели</small>
              </div>
              <div>
                <strong>Результат</strong>
                <small>Практика и прогресс</small>
              </div>
              <div>
                <strong>Системно</strong>
                <small>От базы до экзамена</small>
              </div>
            </div>
          </div>

          {/* HERO PHOTO */}
          <div className="hero-visual">
            <div className="hero-photo">
              <img
                src="https://omkwugadkrgeojxppcwl.supabase.co/storage/v1/object/public/site-media/teacher/profile.jpg?v=3"
                alt="Преподаватель немецкого языка"
              />
            </div>

            <div className="photo-caption">
              <span className="caption-dot"></span>
              <span>
                Deutsch mit Natalia
                <br />
                <small>Sprache · Kultur · Perspektive</small>
              </span>
            </div>

            <div className="floating-note">
              <span>DE</span>
              <div>
                Sprache ist
                <br />
                <b>eine Reise.</b>
              </div>
            </div>

            <div className="hero-orbit"></div>
          </div>

          <div className="hero-scroll">
            SCROLL TO EXPLORE <span>↓</span>
          </div>
        </section>

        {/* INTRO */}
        <section className="intro-band">
          <div className="section-wrap intro-grid">
            <div className="section-label">01 / PHILOSOPHIE</div>
            <h2>
              Язык — это не предмет.
              <br />
              <span>Это новые горизонты.</span>
            </h2>
            <p>
              Путь к свободному немецкому начинается с понятной системы,
              регулярной практики и внимательного наставника. Обучение строится
              вокруг ваших задач и темпа.
            </p>
          </div>
        </section>

        {/* ABOUT */}
        <section className="section-wrap section-block" id="about">
          <div className="section-label">02 / ПРЕПОДАВАТЕЛЬ</div>
          <div className="split-heading">
            <h2>
              Ваш путь к немецкому
              <br />
              <span>с опытным наставником.</span>
            </h2>
            <p>
              Профессиональный подход, ясная структура занятий и поддержка на
              каждом этапе.
            </p>
          </div>

          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-num">01</span>
              <h3>Опыт и экспертиза</h3>
              <p>
                Образование, профессиональная практика и проверенные методики
                преподавания.
              </p>
            </article>

            <article className="feature-card">
              <span className="feature-num">02</span>
              <h3>Ваш темп</h3>
              <p>
                Персональная программа с учётом уровня, целей, сильных сторон и
                графика.
              </p>
            </article>

            <article className="feature-card">
              <span className="feature-num">03</span>
              <h3>Практический язык</h3>
              <p>
                Грамматика, словарь, аудирование, разговор и письмо — в
                сбалансированной системе.
              </p>
            </article>
          </div>
        </section>

        {/* COURSES */}
        <section className="courses section-wrap" id="courses">
          <div className="section-label">03 / НАПРАВЛЕНИЯ</div>
          <div className="split-heading">
            <h2>
              Обучение под
              <br />
              <span>ваши цели.</span>
            </h2>
            <p>
              Выберите направление — содержание программы и темп подбираются
              индивидуально.
            </p>
          </div>

          <div className="course-grid">
            <article className="course-card">
              <span>01 — FOUNDATION</span>
              <h3>Немецкий с нуля</h3>
              <p>
                Выстроим прочную базу, научимся говорить, понимать и уверенно
                двигаться дальше.
              </p>
              <button onClick={() => scrollTo("contact")}>
                Узнать подробнее ↗
              </button>
            </article>

            <article className="course-card">
              <span>02 — SCHOOL</span>
              <h3>Школьная программа</h3>
              <p>
                Поддержка школьников, устранение пробелов, развитие навыков и
                уверенности.
              </p>
              <button onClick={() => scrollTo("contact")}>
                Узнать подробнее ↗
              </button>
            </article>

            <article className="course-card course-highlight">
              <span>03 — EXAM PREP</span>
              <h3>Экзамены и олимпиады</h3>
              <p>
                Стратегия подготовки, работа с форматом, заданиями и целевым
                результатом.
              </p>
              <button onClick={() => scrollTo("contact")}>
                Узнать подробнее ↗
              </button>
            </article>

            <article className="course-card">
              <span>04 — ADVANCED</span>
              <h3>Уровни B1–C1</h3>
              <p>
                Углублённая грамматика, академический язык, письмо и разговорная
                практика.
              </p>
              <button onClick={() => scrollTo("contact")}>
                Узнать подробнее ↗
              </button>
            </article>
          </div>
        </section>

        {/* REVIEWS */}
        <section className="reviews-section section-wrap" id="reviews">
          <div className="section-label">04 / STUDENT STORIES</div>
          <div className="split-heading">
            <h2>
              Результаты,
              <br />
              <span>которые говорят.</span>
            </h2>
            <p>
              Истории учеников, достижения и опыт обучения. Оригинальные отзывы
              перенесены из прежнего сайта — без сокращений.
            </p>
          </div>

          {loadingReviews && <p>Загружаем отзывы…</p>}

          <div className="reviews-preview">
            {reviewData.slice(0, 3).map((review) => (
              <article className="review-card" key={review.id}>
                <div className="review-avatar">
                  {review.image_path ? (
                    <img
                      src={reviewImage(review.image_path)}
                      alt={review.name}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display =
                          "none";
                      }}
                    />
                  ) : (
                    <span>{review.name[0]}</span>
                  )}
                </div>

                <div className="review-stars">★★★★★</div>
                <h3>{review.name}</h3>
                <p>
                  {review.text.slice(0, 185)}
                  {review.text.length > 185 ? "…" : ""}
                </p>
                <button
                  className="text-button"
                  onClick={() => setSelectedReview(review)}
                >
                  Читать отзыв полностью ↗
                </button>
              </article>
            ))}
          </div>

          <div className="reviews-bottom">
            <span>Всего отзывов: {reviewData.length}</span>
            <button
              className="button-outline"
              onClick={() => scrollTo("reviews-all")}
            >
              Все отзывы <span>↗</span>
            </button>
          </div>

          <div className="review-list" id="reviews-all">
            {reviewData.map((review) => (
              <button
                className="review-list-item"
                key={review.id}
                onClick={() => setSelectedReview(review)}
              >
                <span>{review.name}</span>
                <span>Открыть отзыв ↗</span>
              </button>
            ))}
          </div>
        </section>

        {/* CONTACT */}
        <section className="contact-section section-wrap" id="contact">
          <div className="contact-panel">
            <div className="section-label">05 / CONTACT</div>
            <h2>
              Готовы начать
              <br />
              <span>свою историю?</span>
            </h2>
            <p>
              Напишите, расскажите о вашей цели — обсудим подходящее направление
              и формат обучения.
            </p>
            <a
              className="button-gold"
              href="mailto:delanguage29@mail.ru?subject=Запись%20на%20занятия%20Deutsch"
            >
              Написать преподавателю ↗
            </a>
            <div className="contact-email">delanguage29@mail.ru</div>
          </div>
        </section>
      </main>

      <footer className="footer section-wrap">
        <a className="brand" href="#top">
          <span className="brand-mark">D</span>
          <span>
            DEUTSCH<span className="brand-dot">.</span>
            <small>LANGUAGE STUDIO</small>
          </span>
        </a>
        <span>© Deutsch · Language Studio</span>
        <button onClick={() => scrollTo("top")}>Наверх ↑</button>
      </footer>

      {/* MODAL */}
      {selectedReview && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedReview(null)}
        >
          <div className="review-modal" onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close"
              onClick={() => setSelectedReview(null)}
              aria-label="Закрыть"
            >
              ×
            </button>

            <div className="review-stars">★★★★★</div>

            {selectedReview.image_path && (
              <img
                src={reviewImage(selectedReview.image_path)}
                alt={selectedReview.name}
                style={{
                  width: "130px",
                  height: "130px",
                  objectFit: "cover",
                  borderRadius: "50%",
                  display: "block",
                  margin: "20px auto",
                }}
              />
            )}

            <h2>{selectedReview.name}</h2>
            <p className="full-review">{selectedReview.text}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function App() {
  if (window.location.search.includes("admin=1")) {
    return <Admin />;
  }

  if (window.location.search.includes("auth=1")) {
    return <Auth />;
  }

  return <Site />;
}

export default App;
