import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import Chat from "./Chat";

/** Личный кабинет ученика */
export default function Cabinet({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const [status, setStatus] = useState<"loading" | "student" | "teacher" | "error">("loading");
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordRepeat, setPasswordRepeat] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    let active = true;

    const fail = (text: string) => {
      if (!active) return;
      setMessage("Не удалось открыть кабинет: " + text);
      setStatus("error");
    };

    const load = async () => {
      const role = await supabase.rpc("is_teacher");
      if (role.error) return fail(role.error.message);
      if (role.data === true) {
        if (active) setStatus("teacher");
        return;
      }

      // Если профиля ещё нет, создаём его. Существующий не меняется
      const created = await supabase.from("student_profiles").upsert(
        {
          id: user.id,
          full_name: String(user.user_metadata?.full_name ?? "").slice(0, 100),
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
      if (created.error) return fail(created.error.message);

      const profile = await supabase
        .from("student_profiles")
        .select("full_name")
        .eq("id", user.id)
        .single();
      if (profile.error) return fail(profile.error.message);
      if (!active) return;

      setName(profile.data.full_name ?? "");
      setSavedName(profile.data.full_name ?? "");
      setStatus("student");
    };

    load();
    return () => {
      active = false;
    };
  }, [user.id]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();

    const value = name.trim();
    if (
      !value ||
      !window.confirm(
        `Сохранить имя «${value}»? Потом изменить его будет нельзя.`
      )
    ) {
      return;
    }

    setBusy(true);
    setMessage("");
    const { error } = await supabase
      .from("student_profiles")
      .update({ full_name: value })
      .eq("id", user.id)
      .select()
      .single();

    if (error) {
      setMessage("Не удалось сохранить имя: " + error.message);
    } else {
      setName(value);
      setSavedName(value);
      setMessage("Имя сохранено.");
    }
    setBusy(false);
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordMessage("");

    if (password !== passwordRepeat) {
      setPasswordMessage("Пароли не совпадают.");
      return;
    }

    setPasswordBusy(true);
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      setPasswordMessage(
        "Пароль не изменён: " +
          error.message +
          ". Если ошибка повторяется, выйдите, войдите снова и попробуйте ещё раз."
      );
    } else {
      setPassword("");
      setPasswordRepeat("");
      setPasswordMessage("Пароль изменён. В следующий раз входите с новым.");
    }
    setPasswordBusy(false);
  };

  return (
    <>
      {status === "loading" && <p>Открываем кабинет…</p>}

      {status === "teacher" && (
        <>
          <h1 style={styles.title}>Вы вошли как учитель</h1>
          <p>
            <a className="button-gold" href="?admin=1">
              Открыть панель учителя
            </a>
          </p>
        </>
      )}

      {status === "student" && (
        <>
          <h1 style={styles.title}>Здравствуйте{savedName ? `, ${savedName}` : ""}!</h1>
          <p>{user.email}</p>

          <button
            className="button-gold"
            onClick={() => setChatOpen((open) => !open)}
            aria-expanded={chatOpen}
          >
            {chatOpen ? "Закрыть чат" : "Чат с учителем"}
          </button>

          {chatOpen && (
            <>
              <h2 style={styles.heading}>Чат с учителем</h2>
              <Chat studentId={user.id} userId={user.id} />
            </>
          )}

          {/* Имя задаётся один раз, после этого форма не нужна */}
          {!savedName.trim() && (
            <>
              <h2 style={styles.heading}>Ваше имя</h2>
              <p>Укажите имя внимательно: изменить его потом нельзя.</p>
              <form onSubmit={saveName}>
                <input
                  style={styles.input}
                  placeholder="Ваше имя"
                  aria-label="Ваше имя"
                  autoComplete="name"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                <button
                  className="button-outline"
                  disabled={busy || !name.trim()}
                >
                  {busy ? "Сохраняем…" : "Сохранить имя"}
                </button>
              </form>
            </>
          )}

          <h2 style={styles.heading}>Смена пароля</h2>
          <form onSubmit={changePassword}>
            <input
              style={styles.input}
              type="password"
              placeholder="Новый пароль (не короче 8 знаков)"
              aria-label="Новый пароль"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <input
              style={styles.input}
              type="password"
              placeholder="Повторите новый пароль"
              aria-label="Повторите новый пароль"
              autoComplete="new-password"
              value={passwordRepeat}
              onChange={(e) => setPasswordRepeat(e.target.value)}
              required
            />
            <button
              className="button-outline"
              disabled={passwordBusy || !password || !passwordRepeat}
            >
              {passwordBusy ? "Меняем…" : "Изменить пароль"}
            </button>
          </form>
          {passwordMessage && <p role="status">{passwordMessage}</p>}

          <h2 style={styles.heading}>Расписание и материалы</h2>
          <p>Скоро появятся здесь.</p>
        </>
      )}

      {message && <p role="status">{message}</p>}

      <button className="button-quiet" onClick={onLogout}>
        Выйти
      </button>
    </>
  );
}

const styles = {
  title: {
    fontSize: 30,
    lineHeight: 1.2,
    margin: "18px 0",
    letterSpacing: 0,
    overflowWrap: "anywhere" as const,
  },
  heading: { fontSize: 20, margin: "30px 0 12px" },
  input: {
    display: "block",
    width: "100%",
    padding: 13,
    marginBottom: 12,
    fontSize: 16,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
  },
};
