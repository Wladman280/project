
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

type Review = {
  id: number;
  name: string;
  text: string;
  category: string | null;
  image_path: string | null;
  published: boolean;
  sort_order: number;
};

const TEACHER_PHOTO_PATH = "teacher/profile.jpg";

export default function Admin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [user, setUser] = useState<any>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [category, setCategory] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [currentPhoto, setCurrentPhoto] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [teacherPhoto, setTeacherPhoto] = useState<File | null>(null);
  const [teacherPreview, setTeacherPreview] = useState("");
  const [teacherCurrentUrl, setTeacherCurrentUrl] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => setUser(session?.user ?? null)
    );

    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (teacherPreview) {
      return () => URL.revokeObjectURL(teacherPreview);
    }
  }, [teacherPreview]);

  const loadReviews = async () => {
    const { data, error } = await supabase
      .from("reviews")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      setMessage("Ошибка загрузки: " + error.message);
    } else {
      setReviews(data ?? []);
    }
  };

  const loadTeacherPhoto = () => {
    const { data } = supabase.storage
      .from("site-media")
      .getPublicUrl(TEACHER_PHOTO_PATH);

    setTeacherCurrentUrl(data.publicUrl + "?t=" + Date.now());
  };

  useEffect(() => {
    if (user) {
      loadReviews();
      loadTeacherPhoto();
    }
  }, [user]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) setMessage("Ошибка входа: " + error.message);
    else setUser(data.user);

    setBusy(false);
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setReviewText("");
    setCategory("");
    setPhoto(null);
    setCurrentPhoto("");
  };

  const editReview = (review: Review) => {
    setEditingId(review.id);
    setName(review.name);
    setReviewText(review.text);
    setCategory(review.category ?? "");
    setCurrentPhoto(review.image_path ?? "");
    setPhoto(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    let imagePath = currentPhoto;

    if (photo) {
      const extension = photo.name.split(".").pop() || "jpg";
      const filePath = `reviews/${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("site-media")
        .upload(filePath, photo);

      if (uploadError) {
        setMessage("Ошибка загрузки фото: " + uploadError.message);
        setBusy(false);
        return;
      }

      imagePath = filePath;
    }

    const values = {
      name,
      text: reviewText,
      category: category || null,
      image_path: imagePath || null,
    };

    const result = editingId
      ? await supabase.from("reviews").update(values).eq("id", editingId)
      : await supabase.from("reviews").insert([values]);

    if (result.error) {
      setMessage("Ошибка сохранения: " + result.error.message);
    } else {
      setMessage("Отзыв сохранён!");
      resetForm();
      await loadReviews();
    }

    setBusy(false);
  };

  const saveTeacherPhoto = async () => {
  if (!teacherPhoto) {
    setMessage("Сначала выбери фотографию.");
    return;
  }

  setBusy(true);
  setMessage("Проверяем авторизацию...");

  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session) {
      setMessage("Нет активной авторизации. Выйди и войди снова.");
      setBusy(false);
      return;
    }

    setMessage("Загружаем фотографию...");

    const { data, error } = await supabase.storage
      .from("site-media")
      .upload(TEACHER_PHOTO_PATH, teacherPhoto, {
        upsert: true,
        contentType: teacherPhoto.type,
      });

    if (error) {
      setMessage("Ошибка Storage: " + error.message);
      console.error("Teacher photo upload error:", error);
    } else {
      setMessage("Фото успешно загружено!");
      setTeacherPhoto(null);
      setTeacherPreview("");
      loadTeacherPhoto();
    }
  } catch (err: any) {
    setMessage("Ошибка: " + (err?.message || String(err)));
    console.error(err);
  } finally {
    setBusy(false);
  }
};

  const togglePublished = async (review: Review) => {
    const { error } = await supabase
      .from("reviews")
      .update({ published: !review.published })
      .eq("id", review.id);

    if (error) setMessage("Ошибка: " + error.message);
    else await loadReviews();
  };

  const deleteReview = async (review: Review) => {
    if (!window.confirm(`Удалить отзыв "${review.name}"?`)) return;

    const { error } = await supabase
      .from("reviews")
      .delete()
      .eq("id", review.id);

    if (error) setMessage("Ошибка удаления: " + error.message);
    else {
      setMessage("Отзыв удалён.");
      await loadReviews();
      if (editingId === review.id) resetForm();
    }
  };

  if (!user) {
    return (
      <main style={styles.page}>
        <form onSubmit={login} style={styles.panel}>
          <h1>Deutsch · Admin</h1>
          <p>Вход для администратора</p>
          <input
            style={styles.input}
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            style={styles.input}
            type="password"
            placeholder="Пароль"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button style={styles.button} disabled={busy}>
            {busy ? "Входим..." : "Войти"}
          </button>
          {message && <p>{message}</p>}
          <a href="./">Вернуться на сайт</a>
        </form>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <section style={styles.panel}>
        <h1>Управление отзывами</h1>
        <p>Администратор: {user.email}</p>
        <button style={styles.secondary} onClick={logout}>
          Выйти
        </button>

        <hr />

        <h2>Фото преподавателя</h2>

        {teacherCurrentUrl && (
          <img
            src={teacherPreview || teacherCurrentUrl}
            alt="Фото преподавателя"
            style={styles.teacherPhoto}
          />
        )}

        <label>
          Выбрать новую фотографию
          <input
            style={styles.input}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              setTeacherPhoto(file);
              setTeacherPreview(file ? URL.createObjectURL(file) : "");
            }}
          />
        </label>

        <button
          style={styles.button}
          onClick={saveTeacherPhoto}
          disabled={busy || !teacherPhoto}
        >
          {busy ? "Загружаем..." : "Сохранить фото преподавателя"}
        </button>

        <hr />

        <h2>{editingId ? "Редактировать отзыв" : "Добавить отзыв"}</h2>

        <form onSubmit={saveReview}>
          <input
            style={styles.input}
            placeholder="Имя ученика"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            style={styles.input}
            placeholder="Категория"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <textarea
            style={{ ...styles.input, minHeight: 140 }}
            placeholder="Текст отзыва"
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            required
          />
          {currentPhoto && <p>Текущее фото: {currentPhoto}</p>}
          <label>
            Фото ученика
            <input
              style={styles.input}
              type="file"
              accept="image/*"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            />
          </label>
          <button style={styles.button} disabled={busy}>
            {busy ? "Сохраняем..." : "Сохранить отзыв"}
          </button>
          {editingId && (
            <button type="button" style={styles.secondary} onClick={resetForm}>
              Отмена
            </button>
          )}
        </form>

        {message && <p>{message}</p>}

        <h2>Все отзывы ({reviews.length})</h2>
        {reviews.map((review) => (
          <article key={review.id} style={styles.review}>
            <strong>{review.name}</strong>
            <p>{review.text.slice(0, 130)}...</p>
            <p>{review.published ? "Опубликован" : "Скрыт"}</p>
            <button style={styles.secondary} onClick={() => editReview(review)}>
              Редактировать
            </button>
            <button
              style={styles.secondary}
              onClick={() => togglePublished(review)}
            >
              {review.published ? "Скрыть" : "Опубликовать"}
            </button>
            <button style={styles.danger} onClick={() => deleteReview(review)}>
              Удалить
            </button>
          </article>
        ))}
      </section>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#f4f0e8",
    padding: "24px 12px",
    color: "#29251f",
    fontFamily: "Arial, sans-serif",
  },
  panel: {
    maxWidth: 700,
    margin: "0 auto",
    padding: 24,
    background: "#fff",
    borderRadius: 16,
  },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box",
    padding: 13,
    margin: "12px 0",
    border: "1px solid #ccc",
    borderRadius: 8,
    fontSize: 16,
  },
  button: {
    padding: "13px 20px",
    margin: "8px 8px 8px 0",
    background: "#b28a4b",
    color: "#fff",
    border: 0,
    borderRadius: 8,
    fontSize: 16,
  },
  secondary: {
    padding: "10px 14px",
    margin: "6px 6px 6px 0",
    background: "#eee8de",
    border: 0,
    borderRadius: 8,
  },
  danger: {
    padding: "10px 14px",
    margin: 6,
    background: "#f5dddd",
    color: "#8b2020",
    border: 0,
    borderRadius: 8,
  },
  review: {
    padding: 14,
    marginTop: 12,
    border: "1px solid #ddd",
    borderRadius: 10,
  },
  teacherPhoto: {
    display: "block",
    width: 180,
    height: 180,
    objectFit: "cover",
    borderRadius: "50%",
    margin: "16px auto",
  },
};


