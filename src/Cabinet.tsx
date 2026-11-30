import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import StudentChats from "./StudentChats";
import { CallProvider } from "./Call";
import { AvatarUpload } from "./Avatar";
import PushSettings, { AppBadge } from "./push";

const TABS = [
  { id: "chat", label: "Чат" },
  { id: "tasks", label: "Задания" },
  { id: "materials", label: "Материалы" },
  { id: "profile", label: "Профиль" },
] as const;

type Tab = (typeof TABS)[number]["id"];

// Открытая вкладка хранится в адресе и не сбрасывается при обновлении
const tabFromAddress = (): Tab =>
  TABS.find((t) => "#" + t.id === window.location.hash)?.id ?? "tasks";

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
  const [tab, setTab] = useState<Tab>(tabFromAddress);
  const [unread, setUnread] = useState(0);
  // Раздел, в который возвращает кнопка «Назад» из чата
  const [lastTab, setLastTab] = useState<Tab>(() => {
    const start = tabFromAddress();
    return start === "chat" ? "tasks" : start;
  });
  const [teacherId, setTeacherId] = useState("");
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

      // Нужен для аватара учителя. Без него чат тоже работает
      const teacher = await supabase.rpc("teacher_id");
      if (!active) return;
      setTeacherId(typeof teacher.data === "string" ? teacher.data : "");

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

  const openTab = (next: Tab) => {
    setTab(next);
    if (next !== "chat") setLastTab(next);
    setMessage("");
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search + "#" + next
    );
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
        <CallProvider userId={user.id} isTeacher={false}>
          <h1 style={styles.title}>Здравствуйте{savedName ? `, ${savedName}` : ""}!</h1>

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

          <PushSettings />
          <AppBadge count={unread} />

          <nav style={styles.tabs} aria-label="Разделы кабинета">
            {TABS.map((item) => (
              <button
                type="button"
                key={item.id}
                style={tab === item.id ? styles.tabActive : styles.tab}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => openTab(item.id)}
              >
                {item.label}
                {item.id === "chat" && unread > 0 && (
                  <span style={styles.badge}>{unread}</span>
                )}
              </button>
            ))}
          </nav>

          {/* Разделы только скрываются, поэтому набранный текст не теряется */}
          <div hidden={tab !== "chat"}>
            {tab === "chat" && <h2 style={styles.heading}>Чаты</h2>}
            <StudentChats
              userId={user.id}
              teacherId={teacherId}
              myName={savedName}
              visible={tab === "chat"}
              onUnread={setUnread}
              onExit={() => openTab(lastTab)}
            />
          </div>

          <div hidden={tab !== "tasks"}>
            <h2 style={styles.heading}>Задания</h2>
            <p>Здесь появятся домашние задания.</p>
          </div>

          <div hidden={tab !== "materials"}>
            <h2 style={styles.heading}>Материалы</h2>
            <p>Здесь появятся учебные материалы.</p>
          </div>

          <div hidden={tab !== "profile"}>
            <h2 style={styles.heading}>Профиль</h2>
            <p>{user.email}</p>

            <h2 style={styles.heading}>Аватар</h2>
            <p>Его видите вы и преподаватель.</p>
            <AvatarUpload userId={user.id} name={savedName || "Я"} />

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
          </div>
        </CallProvider>
      )}

      {message && <p role="status">{message}</p>}

      <button
        className="button-quiet"
        style={{ display: "block", marginTop: 24 }}
        onClick={onLogout}
      >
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
  heading: { fontSize: 20, margin: "22px 0 12px" },
  tabs: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 8,
    marginTop: 8,
  },
  tab: {
    position: "relative" as const,
    padding: "13px 6px",
    fontSize: 15,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
  },
  tabActive: {
    position: "relative" as const,
    padding: "13px 6px",
    fontSize: 15,
    fontWeight: 700,
    color: "#111720",
    background: "var(--gold)",
    border: "1px solid var(--gold)",
  },
  badge: {
    position: "absolute" as const,
    top: -7,
    right: -4,
    minWidth: 20,
    padding: "1px 6px",
    borderRadius: 10,
    fontSize: 12,
    background: "#b3352f",
    color: "#fff",
  },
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
