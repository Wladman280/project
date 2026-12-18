import { useState, type FormEvent } from "react";
import { supabase } from "./supabase";
import { displayLogin } from "./login";

// Без похожих знаков (0 и O, 1 и l), чтобы пароль было легко переписать
const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const newPassword = () =>
  Array.from(
    crypto.getRandomValues(new Uint32Array(10)),
    (n) => LETTERS[n % LETTERS.length]
  ).join("");

const cabinetAddress = () =>
  window.location.origin + window.location.pathname + "?auth=1";

// Достаёт из ответа функции понятный текст ошибки
export async function errorText(error: { message: string; context?: unknown }) {
  const response = error.context;
  if (!(response instanceof Response)) {
    return "нет связи с функцией add-student. Проверьте, что она создана в Supabase.";
  }
  const body = await response.json().catch(() => null);
  if (body?.error) return body.error;
  if (response.status === 404) {
    return "функция add-student не найдена в Supabase.";
  }
  if (response.status === 401) {
    return "Supabase отклонил запрос. Отключите у функции «Verify JWT with legacy secret».";
  }
  return body?.message ?? body?.msg ?? error.message;
}

type Role = "student" | "teacher";
type Created = { id: string; email: string; password: string; warning: string; role: Role };

/** Данные для входа, которые учитель передаёт ученику */
export function Credentials({
  heading,
  warning,
  email,
  password,
  againLabel,
  onAgain,
}: {
  heading: string;
  warning?: string;
  email: string;
  password: string;
  againLabel: string;
  onAgain: () => void;
}) {
  const [message, setMessage] = useState("");
  const invite = `Кабинет: ${cabinetAddress()}\nЛогин: ${displayLogin(email)}\nПароль: ${password}\nПосле входа смените пароль в разделе «Профиль».`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      setMessage("Скопировано.");
    } catch {
      setMessage("Не удалось скопировать. Выделите текст вручную.");
    }
  };

  return (
    <div style={styles.card}>
      <strong style={{ display: "block", marginTop: 12 }}>{heading}</strong>
      {warning && <p role="alert">{warning}</p>}
      <p>Отправьте эти данные пользователю. Позже пароль здесь посмотреть нельзя.</p>
      <p style={styles.invite}>{invite}</p>
      <div style={styles.row}>
        <button type="button" style={styles.main} onClick={copy}>
          Скопировать
        </button>
        <button type="button" style={styles.plain} onClick={onAgain}>
          {againLabel}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

/** Форма регистрации нового ученика */
export default function AddStudent({
  onAdded,
  isAdmin = false,
}: {
  onAdded: () => Promise<void> | void;
  isAdmin?: boolean;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [password, setPassword] = useState(newPassword);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const reset = () => {
    setName("");
    setEmail("");
    setRole("student");
    setPassword(newPassword());
    setMessage("");
    setCreated(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");

    const { data, error } = await supabase.functions.invoke("add-student", {
      body: {
        name: name.trim(),
        login: email.trim(),
        password,
        role: isAdmin ? role : "student",
      },
    });

    if (error) {
      setMessage((role === "teacher" ? "Учитель" : "Ученик") + " не добавлен: " + (await errorText(error)));
    } else {
      await onAdded();
      const result = data as Omit<Created, "password">;
      if (result.role !== role) {
        setMessage("Сервер не подтвердил выбранную роль. Проверьте список кабинетов и сначала обновите Edge Function add-student в Supabase.");
      } else {
        setCreated({ ...result, password });
      }
    }
    setBusy(false);
  };

  if (created) {
    return (
      <Credentials
        heading={created.role === "teacher" ? "Учитель добавлен" : "Ученик добавлен"}
        warning={created.warning}
        email={created.email}
        password={created.password}
        againLabel="Добавить ещё"
        onAgain={reset}
      />
    );
  }

  return (
    <form onSubmit={save} style={styles.card}>
      <label style={styles.label}>
        Имя
        <input
          style={styles.input}
          value={name}
          maxLength={100}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
          required
        />
      </label>
      {isAdmin && (
        <label style={styles.label}>
          Роль
          <select style={styles.input} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="student">Ученик</option>
            <option value="teacher">Учитель</option>
          </select>
        </label>
      )}
      <label style={styles.label}>
        Логин (латиница, цифры, . _ -)
        <input
          style={styles.input}
          type="text"
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
          title="3–32 знака: латиница, цифры, точка, дефис, подчёркивание"
          value={email}
          autoComplete="off"
          autoCapitalize="none"
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      <label style={styles.label}>
        Пароль (не короче 8 знаков)
        {/* Виден открыто: учителю нужно передать его ученику */}
        <input
          style={styles.input}
          type="text"
          value={password}
          minLength={8}
          maxLength={72}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      <button style={styles.main} disabled={busy}>
        {busy ? "Создаём…" : "Зарегистрировать"}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

const button = { padding: "10px 14px", borderRadius: 8 };

export const styles = {
  box: {
    padding: 16,
    borderRadius: 12,
    background: "var(--panel)",
    color: "#f3f1ec",
  },
  heading: { margin: "0 0 14px", fontSize: 20 },
  student: {
    marginBottom: 8,
    padding: "12px 12px 0",
    background: "var(--bg)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  person: { display: "flex", gap: 12, marginBottom: 10 },
  info: { flex: 1, minWidth: 0, overflowWrap: "anywhere" as const },
  contact: { marginTop: 4, fontSize: 14, color: "var(--muted)" },
  main: {
    ...button,
    marginBottom: 12,
    color: "#111720",
    background: "var(--gold)",
    border: 0,
  },
  plain: {
    ...button,
    marginBottom: 12,
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
  },
  card: {
    marginBottom: 22,
    padding: "2px 14px",
    border: "1px solid var(--gold)",
    borderRadius: 8,
  },
  label: { display: "block", margin: "12px 0", fontSize: 14 },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box" as const,
    marginTop: 6,
    padding: 12,
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  row: { display: "flex", flexWrap: "wrap" as const, gap: 8 },
  invite: {
    padding: 12,
    background: "var(--bg)",
    borderRadius: 8,
    whiteSpace: "pre-wrap" as const,
    overflowWrap: "anywhere" as const,
    userSelect: "text" as const,
  },
};
