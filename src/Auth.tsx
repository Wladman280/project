import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, SUPABASE_URL } from "./supabase";
import Cabinet from "./Cabinet";
import { toAuthEmail } from "./login";

// Замените на true, когда будет настроена отправка писем
const SIGNUP_OPEN: boolean = false;

export default function Auth() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Срабатывает сразу (текущая сессия) и при каждом входе или выходе
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUser(session?.user ?? null)
    );
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({
        email: toAuthEmail(email),
        password,
      });
      if (error)
        setMessage(
          "Ошибка входа: " + error.message +
            " (канал: " + SUPABASE_URL.replace("https://", "") + ")"
        );
      else setPassword("");
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          // База копирует имя в профиль ученика
          data: { full_name: fullName.trim() },
          // Куда вернуть человека после подтверждения почты
          emailRedirectTo: `${window.location.origin}${window.location.pathname}?auth=1`,
        },
      });
      if (error) {
        setMessage("Ошибка регистрации: " + error.message);
      } else {
        setPassword("");
        if (!data.session) {
          setMessage("Проверьте почту и подтвердите регистрацию по ссылке.");
        }
      }
    }

    setBusy(false);
  };

  const logout = async () => {
    const { error } = await supabase.auth.signOut();
    setMessage(error ? "Ошибка выхода: " + error.message : "");
  };

  const switchMode = () => {
    setMode(mode === "login" ? "signup" : "login");
    setMessage("");
  };

  return (
    <main style={styles.page}>
      <section style={styles.panel}>
        <div className="section-label">DEUTSCH · STUDIO</div>

        {user ? (
          <Cabinet key={user.id} user={user} onLogout={logout} />
        ) : (
          <>
            <h1>{mode === "login" ? "Вход" : "Регистрация"}</h1>
            <form onSubmit={submit}>
              {mode === "signup" && (
                <input
                  style={styles.input}
                  type="text"
                  placeholder="Имя ученика"
                  aria-label="Имя ученика"
                  autoComplete="name"
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              )}
              <input
                style={styles.input}
                type={mode === "login" ? "text" : "email"}
                placeholder={mode === "login" ? "Логин" : "E-Mail"}
                aria-label={mode === "login" ? "Логин" : "E-Mail"}
                autoComplete={mode === "login" ? "username" : "email"}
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
                aria-label="Пароль"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={mode === "signup" ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button className="button-gold" disabled={busy}>
                {busy
                  ? "Подождите…"
                  : mode === "login"
                    ? "Войти"
                    : "Зарегистрироваться"}
              </button>
            </form>
            {SIGNUP_OPEN ? (
              <button
                className="button-quiet"
                onClick={switchMode}
                disabled={busy}
              >
                {mode === "login"
                  ? "Нет аккаунта? Зарегистрироваться"
                  : "Уже есть аккаунт? Войти"}
              </button>
            ) : (
              <p>
                Логин и пароль выдаёт преподаватель. Если забыли пароль,
                обратитесь к нему.
              </p>
            )}
          </>
        )}

        {message && <p role="status">{message}</p>}
        <p>
          <a href="./">← Вернуться на сайт</a>
        </p>
      </section>
    </main>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    padding: 17,
  },
  panel: {
    width: "100%",
    maxWidth: 420,
    padding: 24,
    background: "var(--panel)",
    border: "1px solid var(--line)",
  },
  input: {
    display: "block",
    width: "100%",
    padding: 13,
    marginBottom: 12,
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
  },
};
