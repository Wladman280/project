import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./supabase";
import Avatar from "./Avatar";
import { styles } from "./AddStudent";
import { PresenceBadge, usePresence } from "./presence";

type Student = {
  id: string;
  full_name: string | null;
  email: string;
};

/** Изменение имени */
function EditStudent({
  student,
  onSaved,
  onClose,
}: {
  student: Student;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(student.full_name ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setMessage("");

    // select().single() даст ошибку, если база не изменила ни одной строки
    const profile = await supabase
      .from("student_profiles")
      .update({ full_name: name.trim() })
      .eq("id", student.id)
      .select()
      .single();

    if (profile.error) {
      setMessage("Не сохранено: " + profile.error.message);
      setBusy(false);
    } else {
      await onSaved();
      onClose();
    }
  };

  return (
    <form onSubmit={save}>
      <label style={styles.label}>
        Имя ученика
        <input
          style={styles.input}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </label>
      <div style={styles.row}>
        <button style={styles.main} disabled={busy}>
          {busy ? "Сохраняем…" : "Сохранить"}
        </button>
        <button
          type="button"
          style={styles.plain}
          disabled={busy}
          onClick={onClose}
        >
          Отмена
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

/** Вкладка «Ученики»: список с контактами */
export default function Students({
  teacherId,
  active,
}: {
  teacherId: string;
  active: boolean;
}) {
  const [students, setStudents] = useState<Student[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const presence = usePresence(active);

  const load = useCallback(async () => {
    const [profiles, contacts] = await Promise.all([
      supabase
        .from("student_profiles")
        .select("id, full_name")
        .neq("id", teacherId),
      supabase.from("student_contacts").select("student_id, email"),
    ]);

    // Без контактов список всё равно показываем
    const failed = profiles.error ?? contacts.error;
    setError(failed ? "Не удалось загрузить: " + failed.message : "");

    if (!profiles.error) {
      const byId = new Map(
        (
          (contacts.data ?? []) as {
            student_id: string;
            email: string | null;
          }[]
        ).map((c) => [c.student_id, c])
      );
      setStudents(
        ((profiles.data ?? []) as { id: string; full_name: string | null }[])
          .map((p) => ({
            ...p,
            email: byId.get(p.id)?.email ?? "",
          }))
          .sort((a, b) =>
            (a.full_name ?? "").localeCompare(b.full_name ?? "", "ru")
          )
      );
    }
    setLoading(false);
  }, [teacherId]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  return (
    <section style={styles.box}>
      <h2 style={styles.heading}>
        Ученики{!loading && ` (${students.length})`}
      </h2>
      {error && <p role="alert">{error}</p>}
      {loading && <p>Загружаем учеников…</p>}
      {!loading && !error && !students.length && (
        <p>Учеников пока нет. Добавьте их во вкладке «Регистрация».</p>
      )}

      {students.map((student) => {
        const name = student.full_name?.trim() || "Без имени";
        return (
          <article key={student.id} style={styles.student}>
            <div style={styles.person}>
              <Avatar
                userId={student.id}
                name={student.full_name?.trim() || "?"}
                size={44}
              />
              <div style={styles.info}>
                <strong>{name}</strong>
                <PresenceBadge people={presence} userId={student.id} />
                <div style={styles.contact}>{student.email || "E-Mail —"}</div>
              </div>
            </div>
            {editing === student.id ? (
              <EditStudent
                student={student}
                onSaved={load}
                onClose={() => setEditing(null)}
              />
            ) : (
              <button
                type="button"
                style={styles.plain}
                onClick={() => setEditing(student.id)}
              >
                Изменить
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
