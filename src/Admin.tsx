
import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import TeacherChats from "./TeacherChats";
import { CallProvider } from "./Call";
import Students from "./Students";
import { toAuthEmail, displayLogin } from "./login";
import Registration from "./Registration";
import Traffic from "./Traffic";
import PushSettings, { AppBadge } from "./push";
import { AvatarUpload, teacherSitePhoto } from "./Avatar";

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

const TABS = [
  { id: "chats", label: "Сообщения" },
  { id: "students", label: "Ученики" },
  { id: "register", label: "Регистрация" },
  { id: "reviews", label: "Отзывы" },
  { id: "photo", label: "Фото" },
  { id: "traffic", label: "Трафик" },
] as const;

type Tab = (typeof TABS)[number]["id"];

// Открытая вкладка хранится в адресе и не сбрасывается при обновлении
const tabFromAddress = (): Tab =>
  TABS.find((t) => "#" + t.id === window.location.hash)?.id ?? "chats";

export default function Admin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [user, setUser] = useState<any>(null);
  // Результат проверки прав для конкретного пользователя
  const [access, setAccess] = useState<{
    userId: string;
    isTeacher: boolean;
    error: string;
  } | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [category, setCategory] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [currentPhoto, setCurrentPhoto] = useState("");
  const [message, setMessage] = useState("");
  const [photoMessage, setPhotoMessage] = useState("");
  const [tab, setTab] = useState<Tab>(tabFromAddress);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);

  const [teacherPhoto, setTeacherPhoto] = useState<File | null>(null);
  const [teacherPreview, setTeacherPreview] = useState("");
  const [teacherCropFile, setTeacherCropFile] = useState<File | null>(null);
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

  const userId: string | undefined = user?.id;
  const checked = access !== null && access.userId === userId;
  const isTeacher = checked && access.isTeacher;

  useEffect(() => {
    if (!userId) {
      setAccess(null);
      return;
    }

    supabase.rpc("is_teacher").then(({ data, error }) => {
      setAccess({
        userId,
        isTeacher: data === true,
        error: error?.message ?? "",
      });
    });
  }, [userId]);

  useEffect(() => {
    if (isTeacher) {
      loadReviews();
      loadTeacherPhoto();
    }
  }, [isTeacher]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    const { data, error } = await supabase.auth.signInWithPassword({
      email: toAuthEmail(email),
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

  const openTab = (next: Tab) => {
    setTab(next);
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search + "#" + next
    );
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
    setPhotoMessage("Сначала выберите фотографию.");
    return;
  }

  setBusy(true);
  setPhotoMessage("Проверяем авторизацию...");

  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session) {
      setPhotoMessage("Нет активной авторизации. Выйдите и войдите снова.");
      setBusy(false);
      return;
    }

    setPhotoMessage("Загружаем фотографию...");

    const { data, error } = await supabase.storage
      .from("site-media")
      .upload(TEACHER_PHOTO_PATH, teacherPhoto, {
        upsert: true,
        contentType: teacherPhoto.type,
      });

    if (error) {
      setPhotoMessage("Speicherfehler: " + error.message);
      console.error("Teacher photo upload error:", error);
    } else {
      setPhotoMessage("Фото успешно загружено!");
      setTeacherPhoto(null);
      setTeacherPreview("");
      loadTeacherPhoto();
    }
  } catch (err: any) {
    setPhotoMessage("Ошибка: " + (err?.message || String(err)));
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
          <h1>Deutsch · Verwaltung</h1>
          <p>Вход для администратора</p>
          <input
            style={styles.input}
            type="text"
            placeholder="Логин"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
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

  if (!isTeacher) {
    return (
      <main style={styles.page}>
        <section style={styles.panel}>
          <h1>Deutsch · Verwaltung</h1>
          <p>
            {!checked
              ? "Проверяем права…"
              : access.error
                ? "Не удалось проверить права: " + access.error
                : "Эта страница доступна только преподавателю."}
          </p>
          <button style={styles.secondary} onClick={logout}>
            Выйти
          </button>
          <p>
            <a href="./">Вернуться на сайт</a>
          </p>
        </section>
      </main>
    );
  }

  return (
    <CallProvider userId={user.id} isTeacher>
      <main style={styles.page}>
        <section style={styles.panel}>
          <h1 style={styles.title}>Панель учителя</h1>
          <p>Вы вошли как: {displayLogin(user.email ?? "")}</p>
          <button style={styles.secondary} onClick={logout}>
            Выйти
          </button>
          <PushSettings showArrivals />
          <AppBadge count={unread} />

          <nav style={styles.tabs} aria-label="Разделы панели">
            {TABS.map((item) => (
              <button
                type="button"
                key={item.id}
                style={tab === item.id ? styles.tabActive : styles.tab}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => openTab(item.id)}
              >
                {item.label}
                {item.id === "chats" && unread > 0 && (
                  <span style={styles.badge}>{unread}</span>
                )}
              </button>
            ))}
          </nav>

          {/* Разделы только скрываются, поэтому набранный текст не теряется */}
          <div hidden={tab !== "chats"}>
            <TeacherChats
              key={user.id}
              teacherId={user.id}
              active={tab === "chats"}
              onUnread={setUnread}
            />
          </div>

          <div hidden={tab !== "students"}>
            <Students
              key={user.id}
              teacherId={user.id}
              active={tab === "students"}
            />
          </div>

          <div hidden={tab !== "register"}>
            <Registration
              key={user.id}
              teacherId={user.id}
              active={tab === "register"}
            />
          </div>

          <div hidden={tab !== "traffic"}>
            <Traffic active={tab === "traffic"} />
          </div>

          <div hidden={tab !== "photo"}>
            <h2>Фото преподавателя</h2>
            {teacherCropFile && (
    <PhotoCropper
      file={teacherCropFile}
      onCancel={() => setTeacherCropFile(null)}
      onSave={(cropped) => {
        setTeacherPhoto(cropped);
        setTeacherPreview(URL.createObjectURL(cropped));
        setTeacherCropFile(null);
      }}
    />
  )}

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
    setTeacherCropFile(file);
    setTeacherPhoto(null);
    setTeacherPreview("");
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

            {photoMessage && <p>{photoMessage}</p>}

            <h2 style={{ marginTop: 32 }}>Аватар в чате</h2>
            <p>Пока он не выбран, ученики видят фото с главной страницы.</p>
            <AvatarUpload
              userId={user.id}
              name="Учитель"
              fallback={teacherSitePhoto()}
            />
          </div>

          <div hidden={tab !== "reviews"}>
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
                <p>
                  {review.text.slice(0, 130)}
                  {review.text.length > 130 ? "…" : ""}
                </p>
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
          </div>
        </section>
      </main>
    </CallProvider>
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
  title: { fontSize: 28, lineHeight: 1.2, letterSpacing: 0 },
  tabs: {
    display: "flex",
    // Пять разделов не помещаются в одну строку на телефоне
    flexWrap: "wrap",
    gap: 4,
    position: "sticky",
    top: 0,
    zIndex: 1,
    margin: "12px 0 16px",
    padding: "8px 0",
    background: "#fff",
  },
  tab: {
    position: "relative",
    flex: "1 1 30%",
    padding: "12px 2px",
    fontSize: 13,
    color: "#29251f",
    background: "#eee8de",
    border: 0,
    borderRadius: 8,
  },
  tabActive: {
    position: "relative",
    flex: "1 1 30%",
    padding: "12px 2px",
    fontSize: 13,
    fontWeight: 700,
    color: "#fff",
    background: "#8a672e",
    border: 0,
    borderRadius: 8,
  },
  badge: {
    position: "absolute",
    top: -7,
    right: -2,
    minWidth: 20,
    padding: "1px 6px",
    borderRadius: 10,
    fontSize: 12,
    background: "#8b2020",
    color: "#fff",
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
function PhotoCropper({
  file,
  onCancel,
  onSave,
}: {
  file: File;
  onCancel: () => void;
  onSave: (cropped: File) => void;
}) {
  const [imageUrl, setImageUrl] = useState("");
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [dragStart, setDragStart] = useState<{
    x: number;
    y: number;
    ox: number;
    oy: number;
  } | null>(null);

  // На узком телефоне рамка меньше: 104px занимают отступы вокруг неё.
  // Расчёт обрезки должен брать тот же размер, что виден на экране
  const frameSize = Math.min(280, document.documentElement.clientWidth - 104);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const baseScale =
    imageSize.width && imageSize.height
      ? Math.max(
          frameSize / imageSize.width,
          frameSize / imageSize.height
        )
      : 1;

  const displayWidth = imageSize.width * baseScale;
  const displayHeight = imageSize.height * baseScale;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;

    const maxX = Math.max(0, (displayWidth * zoom - frameSize) / 2);
    const maxY = Math.max(0, (displayHeight * zoom - frameSize) / 2);

    setOffset({
      x: Math.max(-maxX, Math.min(maxX, dragStart.ox + e.clientX - dragStart.x)),
      y: Math.max(-maxY, Math.min(maxY, dragStart.oy + e.clientY - dragStart.y)),
    });
  };

  const cropPhoto = () => {
    const img = new Image();
    img.src = imageUrl;

    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 800;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const visibleSourceSize = frameSize / (baseScale * zoom);
      const centerX = img.width / 2 - offset.x / (baseScale * zoom);
      const centerY = img.height / 2 - offset.y / (baseScale * zoom);

      const sx = Math.max(
        0,
        Math.min(img.width - visibleSourceSize, centerX - visibleSourceSize / 2)
      );
      const sy = Math.max(
        0,
        Math.min(img.height - visibleSourceSize, centerY - visibleSourceSize / 2)
      );

      ctx.drawImage(
        img,
        sx,
        sy,
        visibleSourceSize,
        visibleSourceSize,
        0,
        0,
        800,
        800
      );

      canvas.toBlob(
        (blob) => {
          if (!blob) return;

          const cropped = new File([blob], "photo.jpg", {
            type: "image/jpeg",
          });
          onSave(cropped);
        },
        "image/jpeg",
        0.92
      );
    };
  };

  return (
    <div style={{ margin: "16px 0", padding: 16, background: "#f5f0e8", borderRadius: 12 }}>
      <p><strong>Обрезка фото</strong></p>
      <p style={{ fontSize: 14 }}>Передвигайте фотографию пальцем, чтобы выбрать область.</p>

      <div
        style={{
          width: frameSize,
          height: frameSize,
          margin: "0 auto",
          overflow: "hidden",
          position: "relative",
          background: "#ddd",
          touchAction: "none",
          borderRadius: 12,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragStart({
            x: e.clientX,
            y: e.clientY,
            ox: offset.x,
            oy: offset.y,
          });
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={() => setDragStart(null)}
        onPointerCancel={() => setDragStart(null)}
      >
        {imageUrl && (
          <img
            src={imageUrl}
            onLoad={(e) =>
              setImageSize({
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              })
            }
            draggable={false}
            style={{
              position: "absolute",
              width: displayWidth,
              height: displayHeight,
              maxWidth: "none",
              left: "50%",
              top: "50%",
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              transformOrigin: "center",
              pointerEvents: "none",
            }}
          />
        )}
      </div>

      <p>Увеличение</p>
      <input
        type="range"
        min="1"
        max="3"
        step="0.05"
        value={zoom}
        onChange={(e) => setZoom(Number(e.target.value))}
        style={{ width: "100%" }}
      />

      <button type="button" style={styles.button} onClick={cropPhoto}>
        Применить обрезку
      </button>
      <button type="button" style={styles.secondary} onClick={onCancel}>
        Отмена
      </button>
    </div>
  );
}


