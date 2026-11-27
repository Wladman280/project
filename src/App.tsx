import { useState, type SyntheticEvent } from "react";
import reviews from "./reviews.json";

type Review = { id: number; name: string; image: string; text: string; category: string };
const reviewData = reviews as Review[];
const BASE = import.meta.env.BASE_URL;

const nav = ["Главная", "О преподавателе", "Обучение", "Отзывы", "Контакты"];

function imageCandidates(image: string): string[] {
  const clean = image.replace(/^\.?\//, "");
  const filename = clean.split("/").pop() || clean;
  return [
    `${BASE}${clean}`,
    `${BASE}legacy-img/${filename}`,
    `${BASE}${filename}`,
  ];
}

function App() {
  const [active, setActive] = useState("Главная");
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);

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

  const handleImageFallback = (e: SyntheticEvent<HTMLImageElement>, candidates: string[]) => {
    const img = e.currentTarget;
    const currentIndex = Number(img.dataset.fallbackIndex || "0");
    const nextIndex = currentIndex + 1;
    if (nextIndex < candidates.length) {
      img.dataset.fallbackIndex = String(nextIndex);
      img.src = candidates[nextIndex];
    } else {
      img.style.display = "none";
      const parent = img.parentElement;
      if (parent && !parent.querySelector(".image-initial-fallback")) {
        const fallback = document.createElement("span");
        fallback.className = "image-initial-fallback";
        fallback.textContent = img.alt?.trim()?.[0] || "?";
        parent.appendChild(fallback);
      }
    }
  };

  const teacherPhotoCandidates = [
    `${BASE}img/profile1.jpg`,
    `${BASE}img/profile.jpg`,
    `${BASE}profile1.jpg`,
    `${BASE}profile.jpg`,
  ];

  return (
    <div className="app-shell" id="top">
      <header className="header">
        <a className="brand" href="#top" onClick={(e) => { e.preventDefault(); scrollTo("top"); }}>
          <span className="brand-mark">D</span><span>DEUTSCH<span className="brand-dot">.</span><small>LANGUAGE STUDIO</small></span>
        </a>
        <button className="menu-toggle" onClick={() => setMobileMenu(v => !v)} aria-label="Открыть меню">{mobileMenu ? "×" : "☰"}</button>
        <nav className={mobileMenu ? "nav open" : "nav"}>
          {nav.map((item) => <button key={item} className={active === item ? "nav-link active" : "nav-link"} onClick={() => { setActive(item); scrollTo(navTarget[item]); }}>{item}</button>)}
          <button className="nav-cta" onClick={() => scrollTo("contact")}>Записаться <span>↗</span></button>
        </nav>
      </header>

      <main>
        <section className="hero section-wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-line"></span>Deutsch lernen · persönlich & effektiv</div>
            <h1>Немецкий,<br /><em>который открывает</em><br />возможности.</h1>
            <p className="hero-lead">Системное обучение с преподавателем, который помогает не просто изучать язык, а уверенно использовать его и достигать целей.</p>
            <div className="hero-actions">
              <button className="button-gold" onClick={() => scrollTo("contact")}>Записаться на занятие <span>↗</span></button>
              <button className="button-quiet" onClick={() => scrollTo("about")}>Познакомиться <span>↓</span></button>
            </div>
            <div className="hero-stats">
              <div><strong>Индивидуально</strong><small>План под ваши цели</small></div>
              <div><strong>Результат</strong><small>Практика и прогресс</small></div>
              <div><strong>Системно</strong><small>От базы до экзамена</small></div>
            </div>
          </div>
          <div className="hero-visual">
            <div className="hero-photo">
              <img
                src={teacherPhotoCandidates[0]}
                alt="Преподаватель немецкого языка"
                onError={(e) => handleImageFallback(e, teacherPhotoCandidates)}
              />
            </div>
            <div className="photo-caption"><span className="caption-dot"></span><span>Deutsch mit Natalia<br /><small>Sprache · Kultur · Perspektive</small></span></div>
            <div className="floating-note"><span>DE</span><div>Sprache ist<br /><b>eine Reise.</b></div></div>
            <div className="hero-orbit"></div>
          </div>
          <div className="hero-scroll">SCROLL TO EXPLORE <span>↓</span></div>
        </section>

        <section className="intro-band">
          <div className="section-wrap intro-grid">
            <div className="section-label">01 / PHILOSOPHIE</div>
            <h2>Язык — это не предмет.<br /><span>Это новые горизонты.</span></h2>
            <p>Путь к свободному немецкому начинается с понятной системы, регулярной практики и внимательного наставника. Обучение строится вокруг ваших задач и темпа.</p>
          </div>
        </section>

        <section className="section-wrap section-block" id="about">
          <div className="section-label">02 / ПРЕПОДАВАТЕЛЬ</div>
          <div className="split-heading"><h2>Ваш путь к немецкому<br /><span>с опытным наставником.</span></h2><p>Профессиональный подход, ясная структура занятий и поддержка на каждом этапе.</p></div>
          <div className="feature-grid">
            <article className="feature-card"><span className="feature-num">01</span><h3>Опыт и экспертиза</h3><p>Образование, профессиональная практика и проверенные методики преподавания.</p></article>
            <article className="feature-card"><span className="feature-num">02</span><h3>Ваш темп</h3><p>Персональная программа с учётом уровня, целей, сильных сторон и графика.</p></article>
            <article className="feature-card"><span className="feature-num">03</span><h3>Практический язык</h3><p>Грамматика, словарь, аудирование, разговор и письмо — в сбалансированной системе.</p></article>
          </div>
        </section>

        <section className="courses section-wrap" id="courses">
          <div className="section-label">03 / НАПРАВЛЕНИЯ</div>
          <div className="split-heading"><h2>Обучение под<br /><span>ваши цели.</span></h2><p>Выберите направление — содержание программы и темп подбираются индивидуально.</p></div>
          <div className="course-grid">
            <article className="course-card"><span>01 — FOUNDATION</span><h3>Немецкий с нуля</h3><p>Выстроим прочную базу, научимся говорить, понимать и уверенно двигаться дальше.</p><button onClick={() => scrollTo("contact")}>Узнать подробнее ↗</button></article>
            <article className="course-card"><span>02 — SCHOOL</span><h3>Школьная программа</h3><p>Поддержка школьников, устранение пробелов, развитие навыков и уверенности.</p><button onClick={() => scrollTo("contact")}>Узнать подробнее ↗</button></article>
            <article className="course-card course-highlight"><span>03 — EXAM PREP</span><h3>Экзамены и олимпиады</h3><p>Стратегия подготовки, работа с форматом, заданиями и целевым результатом.</p><button onClick={() => scrollTo("contact")}>Узнать подробнее ↗</button></article>
            <article className="course-card"><span>04 — ADVANCED</span><h3>Уровни B1–C1</h3><p>Углублённая грамматика, академический язык, письмо и разговорная практика.</p><button onClick={() => scrollTo("contact")}>Узнать подробнее ↗</button></article>
          </div>
        </section>

        <section className="reviews-section section-wrap" id="reviews">
          <div className="section-label">04 / STUDENT STORIES</div>
          <div className="split-heading"><h2>Результаты,<br /><span>которые говорят.</span></h2><p>Истории учеников, достижения и опыт обучения. Оригинальные отзывы перенесены из прежнего сайта — без сокращений.</p></div>
          <div className="reviews-preview">
            {reviewData.slice(0, 3).map((review) => {
              const candidates = imageCandidates(review.image);
              return (
                <article className="review-card" key={review.id}>
                  <div className="review-avatar">
                    {review.image ? (
                      <img
                        src={candidates[0]}
                        alt={review.name}
                        onError={(e) => handleImageFallback(e, candidates)}
                      />
                    ) : <span>{review.name[0]}</span>}
                  </div>
                  <div className="review-stars">★★★★★</div><h3>{review.name}</h3>
                  <p>{review.text.slice(0, 185)}{review.text.length > 185 ? "…" : ""}</p>
                  <button className="text-button" onClick={() => setSelectedReview(review)}>Читать отзыв полностью ↗</button>
                </article>
              );
            })}
          </div>
          <div className="reviews-bottom"><span>Всего отзывов: {reviewData.length}</span><button className="button-outline" onClick={() => scrollTo("reviews-all")}>Все отзывы <span>↗</span></button></div>
          <div className="review-list" id="reviews-all">
            {reviewData.map(review => <button className="review-list-item" key={review.id} onClick={() => setSelectedReview(review)}><span>{review.name}</span><span>Открыть отзыв ↗</span></button>)}
          </div>
        </section>

        <section className="contact-section section-wrap" id="contact">
          <div className="contact-panel">
            <div className="section-label">05 / CONTACT</div>
            <h2>Готовы начать<br /><span>свою историю?</span></h2>
            <p>Напишите, расскажите о вашей цели — обсудим подходящее направление и формат обучения.</p>
            <a className="button-gold" href="mailto:delanguage29@mail.ru?subject=Запись%20на%20занятия%20Deutsch">Написать преподавателю ↗</a>
            <div className="contact-email">delanguage29@mail.ru</div>
          </div>
        </section>
      </main>

      <footer className="footer section-wrap"><a className="brand" href="#top"><span className="brand-mark">D</span><span>DEUTSCH<span className="brand-dot">.</span><small>LANGUAGE STUDIO</small></span></a><span>© Deutsch · Language Studio</span><button onClick={() => scrollTo("top")}>Наверх ↑</button></footer>

      {selectedReview && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setSelectedReview(null)}>
          <div className="review-modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedReview(null)} aria-label="Закрыть">×</button>
            <div style={{ width: "150px", height: "170px", overflow: "hidden", marginBottom: "18px", border: "1px solid #394451", background: "#242c35" }}>
              {selectedReview.image && (
                <img
                  src={imageCandidates(selectedReview.image)[0]}
                  alt={selectedReview.name}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  onError={(e) => handleImageFallback(e, imageCandidates(selectedReview.image))}
                />
              )}
            </div>
            <div className="review-stars">★★★★★</div>
            <h2>{selectedReview.name}</h2>
            <p className="full-review">{selectedReview.text}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
