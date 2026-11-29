import { useState, type FormEvent } from "react";
import { supabase } from "./supabase";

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

type Created = { id: string; email: string; password: string; warning: string };

/** Цифры, пробелы, скобки, дефисы и плюс в начале */
export const isPhone = (value: string) => {
  const digits = value.replace(/\D/g, "").length;
  return /^\+?[\d\s()-]+$/.test(value.trim()) && digits >= 6 && digits <= 15;
};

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
  const invite = `Кабинет ученика: ${cabinetAddress()}\nEmail: ${email}\nПароль: ${password}\nПосле входа смените пароль в разделе «Профиль».`;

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
      <p>Отправьте эти данные ученику. Позже пароль здесь посмотреть нельзя.</p>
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
}: {
  onAdded: () => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState(newPassword);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const reset = () => {
    setName("");
    setEmail("");
    setPhone("");
    setPassword(newPassword());
    setMessage("");
    setCreated(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!isPhone(phone)) {
      setMessage("Проверьте номер телефона.");
      return;
    }

    setBusy(true);
    setMessage("");

    const { data, error } = await supabase.functions.invoke("add-student", {
      body: {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      },
    });

    if (error) {
      setMessage("Ученик не добавлен: " + (await errorText(error)));
    } else {
      await onAdded();
      setCreated({ ...(data as Omit<Created, "password">), password });
    }
    setBusy(false);
  };

  if (created) {
    return (
      <Credentials
        heading="Ученик добавлен"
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
      <label style={styles.label}>
        Email
        <input
          style={styles.input}
          type="email"
          value={email}
          autoComplete="off"
          autoCapitalize="none"
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      <label style={styles.label}>
        Телефон
        <input
          style={styles.input}
          type="tel"
          value={phone}
          maxLength={30}
          placeholder="+49 151 23456789"
          autoComplete="off"
          onChange={(e) => setPhone(e.target.value)}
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
