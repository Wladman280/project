import { useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "./supabase";

type Message = {
  id: number;
  student_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

// Объединяет списки без повторов и сортирует по порядку отправки
const merge = (a: Message[], b: Message[]) =>
  Array.from(new Map([...a, ...b].map((m) => [m.id, m])).values()).sort(
    (x, y) => x.id - y.id
  );

/** Диалог одного ученика. studentId: чей диалог, userId: кто сейчас пишет */
export default function Chat({
  studentId,
  userId,
  visible = true,
  onUnread,
}: {
  studentId: string;
  userId: string;
  /** false, когда чат скрыт на другой вкладке */
  visible?: boolean;
  /** Сообщает число непрочитанных входящих сообщений */
  onUnread?: (count: number) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("student_id", studentId)
        .order("id", { ascending: false })
        .limit(200);

      if (!active) return;

      if (error) {
        setLoadError("Не удалось загрузить сообщения: " + error.message);
      } else {
        setLoadError("");
        setMessages((old) => merge(old, (data ?? []) as Message[]));
      }
      setLoading(false);
    };

    load();

    // Новые сообщения приходят сразу, без обновления страницы
    const channel = supabase
      .channel(`chat:${studentId}:${Math.random()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `student_id=eq.${studentId}`,
        },
        (payload) => {
          if (active) {
            setMessages((old) => merge(old, [payload.new as Message]));
          }
        }
      )
      .subscribe((status) => {
        // Догружаем то, что пришло до подключения или во время обрыва связи
        if (status === "SUBSCRIBED") load();
      });

    // Телефон может отключать связь в фоне, поэтому проверяем при возврате
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [studentId]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, visible]);

  const unreadCount = messages.filter(
    (m) => m.sender_id !== userId && !m.read_at
  ).length;

  useEffect(() => {
    onUnread?.(unreadCount);
  }, [unreadCount, onUnread]);

  // Отмечаем входящие сообщения прочитанными
  useEffect(() => {
    const ids = messages
      .filter((m) => m.sender_id !== userId && !m.read_at)
      .map((m) => m.id);
    // Скрытый чат не считается прочитанным
    if (!ids.length || !visible || document.hidden) return;

    const readAt = new Date().toISOString();
    supabase
      .from("messages")
      .update({ read_at: readAt })
      .in("id", ids)
      .then(({ error }) => {
        if (error) return;
        setMessages((old) =>
          old.map((m) => (ids.includes(m.id) ? { ...m, read_at: readAt } : m))
        );
      });
  }, [messages, userId, visible]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;

    setBusy(true);
    setSendError("");

    const { data, error } = await supabase
      .from("messages")
      .insert({ student_id: studentId, body })
      .select()
      .single();

    if (error) {
      setSendError("Сообщение не отправлено: " + error.message);
    } else {
      setMessages((old) => merge(old, [data as Message]));
      setText("");
    }
    setBusy(false);
  };

  return (
    <div>
      <div ref={listRef} style={styles.list} aria-live="polite">
        {loading && <p>Загружаем сообщения…</p>}
        {!loading && !loadError && !messages.length && (
          <p>Сообщений пока нет. Напишите первым!</p>
        )}
        {messages.map((m) => {
          const mine = m.sender_id === userId;
          return (
            <div
              key={m.id}
              style={{
                ...styles.bubble,
                alignSelf: mine ? "flex-end" : "flex-start",
                background: mine ? "var(--gold)" : "var(--panel2)",
                color: mine ? "#111720" : "inherit",
              }}
            >
              {m.body}
              <small style={styles.time}>
                {new Date(m.created_at).toLocaleString("ru-RU", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </div>
          );
        })}
      </div>

      {loadError && <p role="alert">{loadError}</p>}

      <form onSubmit={send}>
        <textarea
          style={styles.input}
          rows={3}
          maxLength={2000}
          placeholder="Ваше сообщение"
          aria-label="Ваше сообщение"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="button-gold" disabled={busy || !text.trim()}>
          {busy ? "Отправляем…" : "Отправить"}
        </button>
      </form>

      {sendError && <p role="alert">{sendError}</p>}
    </div>
  );
}

const styles = {
  list: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
    height: 320,
    overflowY: "auto" as const,
    padding: 10,
    marginBottom: 12,
    background: "var(--bg)",
    border: "1px solid var(--line)",
  },
  bubble: {
    maxWidth: "85%",
    flexShrink: 0,
    padding: "9px 12px",
    borderRadius: 10,
    fontSize: 15,
    lineHeight: 1.45,
    whiteSpace: "pre-wrap" as const,
    overflowWrap: "anywhere" as const,
  },
  time: {
    display: "block",
    marginTop: 4,
    fontSize: 11,
    opacity: 0.7,
    textAlign: "right" as const,
  },
  input: {
    display: "block",
    width: "100%",
    padding: 13,
    marginBottom: 12,
    fontFamily: "inherit",
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    resize: "vertical" as const,
    color: "inherit",
    background: "var(--bg)",
    border: "1px solid var(--line)",
  },
};
