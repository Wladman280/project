import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { supabase } from "./supabase";
import Chat from "./Chat";
import Avatar from "./Avatar";

export type Group = {
  id: number;
  title: string;
  unread: number;
  last_body: string | null;
  last_sender: string | null;
  last_at: string | null;
};

export type Person = { user_id: string; name: string };

export type Candidate = { id: string; name: string };

/** Мои общие чаты. Список обновляется сам */
export function useGroups() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    const { data, error } = await supabase.rpc("my_group_chats");

    // Пока ждали ответ, мог начаться более новый запрос
    if (request !== requestRef.current) return;

    if (error) {
      setError("Не удалось загрузить общие чаты: " + error.message);
    } else {
      setError("");
      setGroups(
        ((data ?? []) as Group[]).map((g) => ({
          ...g,
          unread: Number(g.unread),
        }))
      );
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    reload();

    const changed = () => {
      reload();
    };
    const channel = supabase
      .channel(`groups:${Math.random()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_messages" },
        changed
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_members" },
        changed
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") reload();
      });

    const onVisible = () => {
      if (!document.hidden) reload();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      requestRef.current++;
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [reload]);

  return { groups, loaded, error, reload };
}

/** Строка в списке чатов */
export function ChatRow({
  title,
  status,
  preview,
  unread,
  avatar,
  onClick,
}: {
  title: string;
  /** Онлайн ли собеседник */
  status?: ReactNode;
  preview: string;
  unread: number;
  avatar: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" style={styles.rowButton} onClick={onClick}>
      {avatar}
      <span style={styles.info}>
        <strong>{title}</strong>
        {status}
        <small style={styles.preview}>{preview}</small>
      </span>
      {unread > 0 && <span style={styles.badge}>{unread}</span>}
    </button>
  );
}

export function GroupRow({
  group,
  userId,
  onClick,
}: {
  group: Group;
  userId: string;
  onClick: () => void;
}) {
  return (
    <ChatRow
      title={group.title}
      preview={
        group.last_body
          ? (group.last_sender === userId ? "Вы: " : "") + group.last_body
          : "Сообщений пока нет"
      }
      unread={group.unread}
      avatar={<Avatar userId="" name={group.title} size={44} />}
      onClick={onClick}
    />
  );
}

/** Переписка общего чата */
export function GroupChat({
  group,
  userId,
  teacherId,
  myName,
  visible,
  onBack,
  action,
  panel,
}: {
  group: Group;
  userId: string;
  teacherId: string;
  myName?: string;
  visible: boolean;
  onBack: () => void;
  action?: ReactNode;
  panel?: (people: Person[], reload: () => Promise<void>) => ReactNode;
}) {
  const [people, setPeople] = useState<Person[]>([]);

  const loadPeople = useCallback(async () => {
    const { data } = await supabase.rpc("group_people", { chat_id: group.id });
    if (data) setPeople(data as Person[]);
  }, [group.id]);

  // Обновляем имена и при новом сообщении: мог появиться новый участник
  useEffect(() => {
    loadPeople();
  }, [loadPeople, group.last_at]);

  return (
    <Chat
      groupId={group.id}
      names={Object.fromEntries(people.map((p) => [p.user_id, p.name]))}
      userId={userId}
      teacherId={teacherId}
      myName={myName}
      visible={visible}
      title={group.title}
      // Все участники должны видеть, кто читает переписку
      subtitle={people.map((p) => p.name).join(", ")}
      peerId=""
      onBack={onBack}
      action={action}
      panel={panel?.(people, loadPeople)}
    />
  );
}

function Picker({
  candidates,
  selected,
  locked,
  onChange,
}: {
  candidates: Candidate[];
  selected: string[];
  /** Этого участника нельзя снять */
  locked?: string;
  onChange: (ids: string[]) => void;
}) {
  return (
    <div style={styles.picker}>
      {candidates.map((c) => (
        <label key={c.id} style={styles.option}>
          <input
            type="checkbox"
            style={styles.check}
            checked={selected.includes(c.id)}
            disabled={c.id === locked}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...selected, c.id]
                  : selected.filter((id) => id !== c.id)
              )
            }
          />
          {c.name}
        </label>
      ))}
    </div>
  );
}

/** Форма нового общего чата */
export function CreateGroup({
  candidates,
  first,
  onCreated,
  onCancel,
}: {
  candidates: Candidate[];
  /** Ученик, из личного чата которого создаётся общий */
  first?: Candidate;
  onCreated: (id: number) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(first ? [first.id] : []);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || selected.length < 2) return;

    setBusy(true);
    setMessage("");

    const names = candidates
      .filter((c) => selected.includes(c.id))
      .map((c) => c.name)
      .join(", ");
    const { data, error } = await supabase.rpc("create_group_chat", {
      chat_title: (title.trim() || names).slice(0, 80),
      member_ids: selected,
    });

    setBusy(false);
    if (error) {
      setMessage("Чат не создан: " + error.message);
    } else {
      onCreated(Number(data));
    }
  };

  return (
    <form onSubmit={create}>
      <p style={styles.note}>
        {first
          ? `Будет создан новый общий чат. Личная переписка с «${first.name}» останется скрытой.`
          : "Выберите хотя бы двух учеников."}
      </p>
      <Picker
        candidates={candidates}
        selected={selected}
        locked={first?.id}
        onChange={setSelected}
      />
      <input
        style={styles.input}
        aria-label="Название общего чата"
        placeholder="Название (необязательно)"
        maxLength={80}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div style={styles.buttons}>
        <button
          style={{ ...styles.main, opacity: selected.length < 2 ? 0.45 : 1 }}
          disabled={busy || selected.length < 2}
        >
          {busy ? "Создаём…" : "Создать общий чат"}
        </button>
        <button
          type="button"
          style={styles.plain}
          disabled={busy}
          onClick={onCancel}
        >
          Отмена
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

/** Название и участники общего чата (только для учителя) */
export function GroupSettings({
  group,
  teacherId,
  people,
  candidates,
  onChanged,
  onDeleted,
}: {
  group: Group;
  teacherId: string;
  people: Person[];
  candidates: Candidate[];
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const [title, setTitle] = useState(group.title);
  const [adding, setAdding] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const others = candidates.filter(
    (c) => !people.some((p) => p.user_id === c.id)
  );

  // Выполняет действие и показывает ошибку, если база его не приняла
  const run = async (action: () => PromiseLike<any>, done: () => void) => {
    setBusy(true);
    setMessage("");
    const { error } = await action();
    if (error) {
      setMessage("Не получилось: " + error.message);
    } else {
      await onChanged();
      done();
    }
    setBusy(false);
  };

  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    run(
      () =>
        supabase
          .from("group_chats")
          .update({ title: title.trim() })
          .eq("id", group.id)
          .select()
          .single(),
      () => setMessage("Название сохранено.")
    );
  };

  const exclude = (person: Person) => {
    if (!window.confirm(`Убрать «${person.name}» из общего чата?`)) return;
    run(
      () =>
        supabase
          .from("group_members")
          .delete()
          .eq("group_id", group.id)
          .eq("user_id", person.user_id)
          .select()
          .single(),
      () => {}
    );
  };

  const add = () =>
    run(
      () =>
        supabase
          .from("group_members")
          .insert(adding.map((id) => ({ group_id: group.id, user_id: id }))),
      () => setAdding([])
    );

  const destroy = async () => {
    if (
      !window.confirm(
        `Удалить общий чат «${group.title}» и всю его переписку? Вернуть будет нельзя.`
      )
    ) {
      return;
    }
    setBusy(true);
    const { error } = await supabase
      .from("group_chats")
      .delete()
      .eq("id", group.id)
      .select()
      .single();
    if (error) {
      setMessage("Чат не удалён: " + error.message);
      setBusy(false);
    } else {
      onDeleted();
    }
  };

  return (
    <div>
      <form onSubmit={rename} style={styles.line}>
        <input
          style={{ ...styles.input, margin: 0, flex: 1, minWidth: 0 }}
          aria-label="Название чата"
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <button style={styles.main} disabled={busy || !title.trim()}>
          Сохранить
        </button>
      </form>

      <h3 style={styles.subheading}>Участники</h3>
      {people
        .filter((p) => p.user_id !== teacherId)
        .map((p) => (
          <div key={p.user_id} style={styles.member}>
            <Avatar userId={p.user_id} name={p.name} size={32} />
            <span style={styles.info}>{p.name}</span>
            <button
              type="button"
              style={styles.plain}
              disabled={busy}
              aria-label={`Убрать ${p.name}`}
              onClick={() => exclude(p)}
            >
              Убрать
            </button>
          </div>
        ))}

      {others.length > 0 && (
        <>
          <h3 style={styles.subheading}>Добавить в этот чат</h3>
          <p style={styles.note}>
            Новый участник увидит сообщения только с момента добавления.
          </p>
          <Picker candidates={others} selected={adding} onChange={setAdding} />
          <button
            type="button"
            style={{ ...styles.main, opacity: adding.length ? 1 : 0.45 }}
            disabled={busy || !adding.length}
            onClick={add}
          >
            Добавить выбранных
          </button>
        </>
      )}

      {message && <p role="status">{message}</p>}

      <p>
        <button
          type="button"
          style={{ ...styles.plain, color: "#ff9d9d" }}
          disabled={busy}
          onClick={destroy}
        >
          Удалить общий чат
        </button>
      </p>
    </div>
  );
}

const button = { padding: "10px 14px", borderRadius: 8 };

export const styles = {
  rowButton: {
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
  info: { flex: 1, minWidth: 0, overflowWrap: "anywhere" as const },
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
  note: { margin: "4px 0 8px", fontSize: 14, color: "var(--muted)" },
  picker: { maxHeight: 220, overflowY: "auto" as const },
  option: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
    overflowWrap: "anywhere" as const,
  },
  check: { width: 20, height: 20, flexShrink: 0, accentColor: "#c8a96b" },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box" as const,
    margin: "10px 0",
    padding: 12,
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  buttons: { display: "flex", flexWrap: "wrap" as const, gap: 8 },
  line: { display: "flex", gap: 8 },
  subheading: { margin: "16px 0 6px", fontSize: 16 },
  member: { display: "flex", alignItems: "center", gap: 10, marginBottom: 8 },
  main: {
    ...button,
    color: "#111720",
    background: "var(--gold)",
    border: 0,
  },
  plain: {
    ...button,
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
  },
};
