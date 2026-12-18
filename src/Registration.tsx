import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./supabase";
import AddStudent, {
  Credentials,
  errorText,
  newPassword,
  styles,
} from "./AddStudent";
import { displayLogin } from "./login";
import { useIsAdmin } from "./useIsAdmin";

type Choice = { id: string; name: string; email: string };

type Done = { name: string; email: string; password: string };

/** Учитель задаёт ученику новый пароль для входа */
function ResetPassword({ students }: { students: Choice[] }) {
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState(newPassword);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const student = students.find((s) => s.id === studentId);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !student) return;
    if (
      !window.confirm(
        `Задать новый пароль для «${student.name}»? Старый перестанет работать.`
      )
    ) {
      return;
    }

    setBusy(true);
    setMessage("");

    const { data, error } = await supabase.functions.invoke("add-student", {
      body: { action: "reset_password", student_id: student.id, password },
    });

    if (error) {
      const text = await errorText(error);
      // Старая версия функции понимает только регистрацию и просит имя
      setMessage(
        text.startsWith("Укажите имя")
          ? "Пароль не изменён: обновите код функции add-student в Supabase."
          : "Пароль не изменён: " + text
      );
    } else if (!(data as { reset?: boolean })?.reset) {
      setMessage("Пароль не изменён: неожиданный ответ функции add-student.");
    } else {
      setDone({
        name: student.name,
        email: (data as { email: string }).email,
        password,
      });
    }
    setBusy(false);
  };

  if (done) {
    return (
      <Credentials
        heading={`Пароль изменён: ${done.name}`}
        email={done.email}
        password={done.password}
        againLabel="Сбросить другому"
        onAgain={() => {
          setDone(null);
          setStudentId("");
          setPassword(newPassword());
        }}
      />
    );
  }

  return (
    <form onSubmit={save} style={styles.card}>
      <label style={styles.label}>
        Ученик
        <select
          style={styles.input}
          value={studentId}
          disabled={busy}
          onChange={(e) => {
            setStudentId(e.target.value);
            setMessage("");
          }}
          required
        >
          <option value="">Выберите ученика</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.email && ` (${displayLogin(s.email)})`}
            </option>
          ))}
        </select>
      </label>
      <label style={styles.label}>
        Новый пароль (не короче 8 знаков)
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
      <button
        style={{ ...styles.main, opacity: student ? 1 : 0.45 }}
        disabled={busy || !student}
      >
        {busy ? "Меняем…" : "Сбросить пароль"}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

/** Вкладка «Регистрация»: новый ученик и сброс пароля */
export default function Registration({
  teacherId,
  active,
}: {
  teacherId: string;
  active: boolean;
}) {
  const isAdmin = useIsAdmin();
  const [students, setStudents] = useState<Choice[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [profiles, contacts] = await Promise.all([
      supabase
        .from("student_profiles")
        .select("id, full_name")
        .neq("id", teacherId),
      supabase.from("student_contacts").select("student_id, email"),
    ]);

    if (profiles.error) {
      setError("Не удалось загрузить учеников: " + profiles.error.message);
      return;
    }
    setError("");

    // Без email список всё равно пригоден: выбирают по имени
    const emails = new Map(
      (
        (contacts.data ?? []) as { student_id: string; email: string | null }[]
      ).map((c) => [c.student_id, c.email ?? ""])
    );
    setStudents(
      ((profiles.data ?? []) as { id: string; full_name: string | null }[])
        .map((p) => ({
          id: p.id,
          name: p.full_name?.trim() || `Без имени (${p.id.slice(0, 4)})`,
          email: emails.get(p.id) ?? "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    );
  }, [teacherId]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  return (
    <section style={styles.box}>
      <h2 style={styles.heading}>{isAdmin ? "Регистрация учителя или ученика" : "Регистрация ученика"}</h2>
      <AddStudent onAdded={load} isAdmin={isAdmin} />

      <h2 style={styles.heading}>Сброс пароля</h2>
      {error && <p role="alert">{error}</p>}
      <ResetPassword students={students} />
    </section>
  );
}
