import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { supabase } from "./supabase";
import Chat from "./Chat";
import Avatar from "./Avatar";
import { CallButton } from "./Call";
import { PresenceBadge, usePresence } from "./presence";
import {
  CreateGroup,
  GroupChat,
  GroupRow,
  GroupSettings,
  useGroups,
} from "./Groups";

// id — диалог (личный чат), peerId — человек, с которым этот диалог
type Student = {
  id: string;
  full_name: string | null;
  peerId?: string;
  kind?: "student" | "teacher" | "admin";
};

type LastMessage = {
  student_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

const studentName = (s: Student) =>
  s.full_name?.trim() || `Без имени (${s.id.slice(0, 4)})`;

/** Форма смены имени ученика */
function RenameStudent({
  student,
  onSaved,
  onClose,
}: {
  student: Student;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(student.full_name ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;

    setBusy(true);
    setMessage("");

    // select().single() даст ошибку, если база не изменила ни одной строки
    const { error } = await supabase
      .from("student_profiles")
      .update({ full_name: value })
      .eq("id", student.id)
      .select()
      .single();

    setBusy(false);
    if (error) {
      setMessage("Имя не изменено: " + error.message);
    } else {
      onSaved();
      onClose();
    }
  };

  return (
    <form onSubmit={save}>
      <input
        style={styles.input}
        aria-label="Новое имя ученика"
        placeholder="Новое имя ученика"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
      />
      <button style={styles.save} disabled={busy || !name.trim()}>
        {busy ? "Сохраняем…" : "Сохранить"}
      </button>{" "}
      <button
        type="button"
        style={styles.back}
        disabled={busy}
        onClick={onClose}
      >
        Отмена
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

/** Учительская панель: список учеников, новые сообщения и диалоги */
export default function TeacherChats({
  teacherId,
  active,
  onUnread,
}: {
  teacherId: string;
  /** Открыта ли вкладка «Сообщения» */
  active: boolean;
  /** Сообщает панели число новых сообщений */
  onUnread: (count: number) => void;
}) {
  const [students, setStudents] = useState<Student[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [last, setLast] = useState<Record<string, LastMessage>>({});
  const [selected, setSelected] = useState<string | null>(null);
  // Что открыто под шапкой личного чата
  const [panel, setPanel] = useState<"rename" | "group" | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const {
    groups,
    error: groupsError,
    reload: reloadGroups,
  } = useGroups();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef(0);
  const presence = usePresence(active);

  const load = useCallback(async () => {
    const request = ++requestRef.current;

    const [profiles, fresh, recent] = await Promise.all([
      supabase.rpc("chat_peers"),
      supabase
        .from("messages")
        .select("student_id")
        .is("read_at", null)
        .neq("sender_id", teacherId),
      supabase
        .from("messages")
        .select("student_id, sender_id, body, created_at, read_at")
        .order("id", { ascending: false })
        .limit(500),
    ]);

    // Пока ждали ответ, мог начаться более новый запрос
    if (request !== requestRef.current) return;

    const failed = profiles.error ?? fresh.error ?? recent.error;
    if (failed) {
      setError("Не удалось загрузить сообщения: " + failed.message);
    } else {
      const counts: Record<string, number> = {};
      for (const m of (fresh.data ?? []) as { student_id: string }[]) {
        counts[m.student_id] = (counts[m.student_id] ?? 0) + 1;
      }

      const latest: Record<string, LastMessage> = {};
      for (const m of (recent.data ?? []) as LastMessage[]) {
        latest[m.student_id] ??= m;
      }

      setError("");
      setStudents(
        (
          (profiles.data ?? []) as {
            dialog_id: string;
            peer_id: string;
            full_name: string | null;
            kind: Student["kind"];
          }[]
        ).map((p) => ({
          id: p.dialog_id,
          peerId: p.peer_id,
          full_name: p.full_name,
          kind: p.kind,
        }))
      );
      setUnread(counts);
      setLast(latest);
    }
    setLoading(false);
  }, [teacherId]);

  useEffect(() => {
    load();

    // Список обновляется при новых и прочитанных сообщениях
    const channel = supabase
      .channel(`teacher:${Math.random()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages" },
        () => {
          load();
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load();
      });

    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      requestRef.current++;
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Подхватывает учеников и имена, изменённые на другой вкладке
  useEffect(() => {
    if (active) load();
  }, [active, load]);

  // Сначала диалоги с новыми сообщениями, затем самые свежие
  const sorted = [...students].sort(
    (a, b) =>
      Number(Boolean(unread[b.id])) - Number(Boolean(unread[a.id])) ||
      (last[b.id]?.created_at ?? "").localeCompare(
        last[a.id]?.created_at ?? ""
      ) ||
      studentName(a).localeCompare(studentName(b), "ru")
  );

  const total =
    Object.values(unread).reduce((sum, n) => sum + n, 0) +
    groups.reduce((sum, g) => sum + g.unread, 0);
  const current = students.find((s) => s.id === selected);
  const group = groups.find((g) => g.id === groupId);
  const candidates = students
    .filter((s) => s.kind === "student")
    .map((s) => ({ id: s.id, name: studentName(s) }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));

  // Удаляет всю переписку в открытом личном чате
  const clearDialog = async (target: Student) => {
    if (
      !window.confirm(
        `Удалить все сообщения в чате «${studentName(target)}»? Это действие необратимо.`
      )
    ) {
      return;
    }
    const { error: failed } = await supabase
      .from("messages")
      .delete()
      .eq("student_id", target.id);
    if (failed) {
      setError("Сообщения не удалены: " + failed.message);
      return;
    }
    setError("");
    setSelected(null);
    setPanel(null);
    load();
  };

  const openGroup = (id: number) => {
    setSelected(null);
    setPanel(null);
    setCreating(false);
    setGroupId(id);
    reloadGroups();
  };

  const closeGroup = () => {
    setGroupId(null);
    setPanel(null);
    reloadGroups();
  };

  useEffect(() => {
    onUnread(total);
  }, [total, onUnread]);

  return (
    <section style={styles.box}>
      <h2 style={styles.title}>
        Сообщения учеников
        {total > 0 && <span style={styles.badge}>{total}</span>}
      </h2>

      {error && <p role="alert">{error}</p>}

      {group ? (
        <GroupChat
          key={group.id}
          group={group}
          userId={teacherId}
          teacherId={teacherId}
          visible={active}
          onBack={closeGroup}
          action={
            <button
              type="button"
              style={styles.headerButton}
              onClick={() => setPanel(panel ? null : "group")}
            >
              {panel ? "Закрыть" : "Участники"}
            </button>
          }
          panel={(people, reloadPeople) =>
            panel && (
              <GroupSettings
                key={group.id}
                group={group}
                teacherId={teacherId}
                people={people}
                candidates={candidates}
                onChanged={async () => {
                  await Promise.all([reloadPeople(), reloadGroups()]);
                }}
                onDeleted={closeGroup}
              />
            )
          }
        />
      ) : current ? (
        <Chat
          key={current.id}
          studentId={current.id}
          userId={teacherId}
          visible={active}
          title={studentName(current)}
          subtitle={
            <PresenceBadge people={presence} userId={current.peerId ?? current.id} />
          }
          peerId={current.peerId ?? current.id}
          teacherId={teacherId}
          onBack={() => {
            setSelected(null);
            setPanel(null);
            load();
          }}
          action={
            <>
              <CallButton
                studentId={current.id}
                peerId={current.peerId ?? current.id}
                name={studentName(current)}
              />
              <button
                type="button"
                style={{ ...styles.headerButton, color: "#ff9d9d" }}
                aria-label="Удалить все сообщения"
                title="Удалить все сообщения"
                onClick={() => clearDialog(current)}
              >
                🗑
              </button>
              {current.kind !== "admin" && (
              <button
                type="button"
                style={styles.headerButton}
                aria-label="Изменить имя"
                onClick={() =>
                  setPanel(panel === "rename" ? null : "rename")
                }
              >
                ✎
              </button>
              )}
              {current.kind === "student" && (
              <button
                type="button"
                style={styles.headerButton}
                aria-label="Добавить участника"
                title="Добавить участника"
                onClick={() => setPanel(panel === "group" ? null : "group")}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  style={{ display: "block" }}
                >
                  <path
                    d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M19 8v6M16 11h6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              )}
            </>
          }
          panel={
            panel === "rename" ? (
              <RenameStudent
                key={current.id}
                student={current}
                onSaved={load}
                onClose={() => setPanel(null)}
              />
            ) : panel === "group" ? (
              <CreateGroup
                key={current.id}
                candidates={candidates}
                first={{ id: current.id, name: studentName(current) }}
                onCreated={openGroup}
                onCancel={() => setPanel(null)}
              />
            ) : null
          }
        />
      ) : (
        <>
          <h3 style={styles.section}>Общие чаты</h3>
          {groupsError && <p role="alert">{groupsError}</p>}
          {creating ? (
            <CreateGroup
              candidates={candidates}
              onCreated={openGroup}
              onCancel={() => setCreating(false)}
            />
          ) : (
            <>
              <div style={styles.list}>
                {groups.map((item) => (
                  <GroupRow
                    key={item.id}
                    group={item}
                    userId={teacherId}
                    onClick={() => openGroup(item.id)}
                  />
                ))}
              </div>
              <button
                type="button"
                style={styles.back}
                onClick={() => setCreating(true)}
              >
                + Общий чат
              </button>
            </>
          )}

          <h3 style={styles.section}>Личные чаты</h3>
          {loading && <p>Загружаем учеников…</p>}
          {!loading && !error && !students.length && <p>Учеников пока нет.</p>}

          <div style={styles.list}>
            {sorted.map((student) => {
              const message = last[student.id];
              return (
                <button
                  type="button"
                  key={student.id}
                  style={styles.student}
                  onClick={() => {
                    setPanel(null);
                    setSelected(student.id);
                  }}
                >
                  <Avatar
                    userId={student.peerId ?? student.id}
                    name={student.full_name?.trim() || "?"}
                    size={44}
                  />
                  <span style={styles.info}>
                    <strong>{studentName(student)}</strong>
                    {student.kind === "admin" && <small> · Администратор</small>}
                    {student.kind === "teacher" && <small> · Учитель</small>}
                    <PresenceBadge
                      people={presence}
                      userId={student.peerId ?? student.id}
                    />
                    <small style={styles.preview}>
                      {message
                        ? (message.sender_id === teacherId
                            ? (message.read_at ? "✓✓ " : "✓ ") + "Вы: "
                            : "") + message.body
                        : "Сообщений пока нет"}
                    </small>
                  </span>
                  {unread[student.id] > 0 && (
                    <span style={styles.badge}>{unread[student.id]}</span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            style={styles.back}
            onClick={() => {
              load();
              reloadGroups();
            }}
          >
            Обновить список
          </button>
        </>
      )}
    </section>
  );
}

const styles = {
  box: {
    padding: 16,
    borderRadius: 12,
    background: "var(--panel)",
    color: "#f3f1ec",
  },
  title: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    margin: "0 0 14px",
    fontSize: 20,
  },
  section: { margin: "16px 0 8px", fontSize: 16 },
  headerButton: {
    flexShrink: 0,
    minWidth: 38,
    height: 36,
    padding: "0 9px",
    fontSize: 13,
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box" as const,
    padding: 12,
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  save: {
    marginTop: 10,
    padding: "10px 14px",
    color: "#111720",
    background: "var(--gold)",
    border: 0,
    borderRadius: 8,
  },
  list: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
    maxHeight: 380,
    overflowY: "auto" as const,
  },
  student: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexShrink: 0,
    width: "100%",
    padding: 12,
    textAlign: "left" as const,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  info: { flex: 1, minWidth: 0 },
  preview: {
    display: "block",
    marginTop: 4,
    color: "var(--muted)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  badge: {
    minWidth: 24,
    padding: "2px 7px",
    borderRadius: 12,
    fontSize: 13,
    textAlign: "center" as const,
    background: "var(--gold)",
    color: "#111720",
  },
  back: {
    marginTop: 10,
    padding: "10px 14px",
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
};
