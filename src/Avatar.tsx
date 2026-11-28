import { useEffect, useState } from "react";
import { supabase } from "./supabase";

const BUCKET = "avatars";
const CHANGED = "avatar-changed";
const SIZE = 256;

const avatarPath = (userId: string) => `${userId}/avatar.jpg`;

// Чтобы не запрашивать одну и ту же ссылку для каждого сообщения
const cache = new Map<string, { time: number; url: Promise<string> }>();

function avatarUrl(userId: string) {
  const saved = cache.get(userId);
  if (saved && Date.now() - saved.time < 5 * 60 * 1000) return saved.url;

  const url = supabase.storage
    .from(BUCKET)
    .createSignedUrl(avatarPath(userId), 3600)
    .then(({ data }) => data?.signedUrl ?? "");
  cache.set(userId, { time: Date.now(), url });
  return url;
}

/** Фото учителя с главной страницы: запасной аватар учителя */
export const teacherSitePhoto = () =>
  supabase.storage.from("site-media").getPublicUrl("teacher/profile.jpg").data
    .publicUrl;

/** Круглый аватар. Если фото нет, показывает первую букву имени */
export default function Avatar({
  userId,
  name,
  fallback = "",
  size = 40,
}: {
  userId: string;
  name: string;
  /** Картинка на случай, когда свой аватар не загружен */
  fallback?: string;
  size?: number;
}) {
  const [url, setUrl] = useState("");
  const [broken, setBroken] = useState<string[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const changed = () => setVersion((v) => v + 1);
    window.addEventListener(CHANGED, changed);
    return () => window.removeEventListener(CHANGED, changed);
  }, []);

  useEffect(() => {
    let active = true;
    setUrl("");
    if (userId) {
      avatarUrl(userId).then((next) => {
        if (active) setUrl(next);
      });
    }
    return () => {
      active = false;
    };
  }, [userId, version]);

  const source = [url, fallback].find((s) => s && !broken.includes(s));
  const box = { width: size, height: size, borderRadius: "50%", flexShrink: 0 };

  return source ? (
    <img
      src={source}
      alt={name}
      style={{ ...box, display: "block", objectFit: "cover" }}
      onError={() => setBroken((old) => [...old, source])}
    />
  ) : (
    <span
      role="img"
      aria-label={name}
      style={{
        ...box,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size * 0.45,
        fontWeight: 700,
        background: "#c8a96b",
        color: "#111720",
      }}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

// Вырезает квадрат из середины фото и уменьшает его
function squareJpeg(file: File) {
  return new Promise<Blob>((resolve, reject) => {
    const address = URL.createObjectURL(file);
    const image = new Image();
    const fail = () => reject(new Error("не удалось прочитать картинку"));

    image.onload = () => {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = SIZE;
      canvas.height = SIZE;
      canvas
        .getContext("2d")
        ?.drawImage(
          image,
          (image.naturalWidth - side) / 2,
          (image.naturalHeight - side) / 2,
          side,
          side,
          0,
          0,
          SIZE,
          SIZE
        );
      URL.revokeObjectURL(address);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : fail()),
        "image/jpeg",
        0.85
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(address);
      fail();
    };
    image.src = address;
  });
}

/** Показывает свой аватар и позволяет выбрать новое фото */
export function AvatarUpload({
  userId,
  name,
  fallback,
}: {
  userId: string;
  name: string;
  fallback?: string;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    setBusy(true);
    setMessage("");
    try {
      const blob = await squareJpeg(file);
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(avatarPath(userId), blob, {
          upsert: true,
          contentType: "image/jpeg",
        });
      if (error) throw error;

      cache.delete(userId);
      window.dispatchEvent(new Event(CHANGED));
      setMessage("Аватар сохранён.");
    } catch (error) {
      setMessage(
        "Аватар не сохранён: " +
          ((error as Error)?.message ?? "неизвестная ошибка")
      );
    }
    setBusy(false);
  };

  return (
    <div style={{ margin: "12px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <Avatar userId={userId} name={name} fallback={fallback} size={72} />
        <label
          style={{
            padding: "11px 16px",
            border: "1px solid #c8a96b",
            borderRadius: 8,
            cursor: "pointer",
          }}
        >
          {busy ? "Загружаем…" : "Выбрать фото"}
          <input
            type="file"
            accept="image/*"
            aria-label="Фото для аватара"
            disabled={busy}
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Позволяет выбрать тот же файл повторно
              e.target.value = "";
              if (file) upload(file);
            }}
          />
        </label>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
