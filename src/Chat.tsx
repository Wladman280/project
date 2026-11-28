import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { supabase } from "./supabase";
import Avatar, { teacherSitePhoto } from "./Avatar";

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
  title,
  peerId,
  teacherId,
  myName = "",
  onBack,
  action,
  panel,
}: {
  studentId: string;
  userId: string;
  /** false, когда чат скрыт на другой вкладке */
  visible?: boolean;
  /** Сообщает число непрочитанных входящих сообщений */
  onUnread?: (count: number) => void;
  /** Имя собеседника и его id (для аватара) */
  title: string;
  peerId: string;
  teacherId: string;
  myName?: string;
  onBack: () => void;
  /** Дополнительная кнопка в шапке и блок под ней */
  action?: ReactNode;
  panel?: ReactNode;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Видимая часть экрана: уменьшается, когда открыта клавиатура телефона
  const [screen, setScreen] = useState<{ top: number; height: number } | null>(
    null
  );

  useEffect(() => {
    const view = window.visualViewport;
    if (!visible || !view) return;

    const update = () =>
      setScreen({ top: view.offsetTop, height: view.height });
    update();
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => {
      view.removeEventListener("resize", update);
      view.removeEventListener("scroll", update);
    };
  }, [visible]);

  // Пока чат открыт, страница под ним не прокручивается
  useEffect(() => {
    if (!visible) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [visible]);

  // Поле ввода растёт вместе с текстом
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    if (input.scrollHeight) input.style.height = input.scrollHeight + 2 + "px";
  }, [text, visible]);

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
  }, [messages.length, visible, screen?.height]);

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

  const teacherIsMe = userId === teacherId;

  const avatar = (id: string, name: string) => (
    <Avatar
      userId={id}
      name={name}
      fallback={id === teacherId ? teacherSitePhoto() : ""}
      size={32}
    />
  );

  return (
    <div
      style={{
        ...styles.screen,
        ...(screen ? { top: screen.top, height: screen.height } : {}),
      }}
    >
      <header style={styles.header}>
        <button
          type="button"
          style={styles.icon}
          aria-label="Назад"
          onClick={onBack}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" />
          </svg>
        </button>
        <Avatar
          userId={peerId}
          name={title}
          fallback={peerId && peerId === teacherId ? teacherSitePhoto() : ""}
          size={40}
        />
        <strong style={styles.title}>{title}</strong>
        {action}
      </header>

      {panel && <div style={styles.panel}>{panel}</div>}

      <div ref={listRef} style={styles.list} aria-live="polite">
        <div style={styles.messages}>
          {loading && <p>Загружаем сообщения…</p>}
          {!loading && !loadError && !messages.length && (
            <p>Сообщений пока нет. Напишите первым!</p>
          )}
          {messages.map((m) => {
            const mine = m.sender_id === userId;
            const name = mine
              ? teacherIsMe
                ? "Учитель"
                : myName || "Я"
              : title;
            return (
              <div
                key={m.id}
                style={{
                  ...styles.row,
                  flexDirection: mine ? "row-reverse" : "row",
                }}
              >
                {avatar(m.sender_id, name)}
                <div
                  style={{
                    ...styles.bubble,
                    background: mine ? "var(--gold)" : "var(--panel2)",
                    color: mine ? "#111720" : "#f3f1ec",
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
              </div>
            );
          })}
        </div>
      </div>

      {(loadError || sendError) && (
        <p role="alert" style={styles.alert}>
          {sendError || loadError}
        </p>
      )}

      <form onSubmit={send} style={styles.composer}>
        <textarea
          ref={inputRef}
          style={styles.input}
          rows={1}
          maxLength={2000}
          placeholder="Сообщение"
          aria-label="Ваше сообщение"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          style={{
            ...styles.send,
            opacity: busy || !text.trim() ? 0.45 : 1,
          }}
          aria-label="Отправить"
          disabled={busy || !text.trim()}
          // Клавиатура телефона не закрывается после отправки
          onPointerDown={(e) => e.preventDefault()}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" />
          </svg>
        </button>
      </form>
    </div>
  );
}

const styles = {
  // Чат занимает весь экран поверх остальной страницы
  screen: {
    position: "fixed" as const,
    left: 0,
    right: 0,
    top: 0,
    height: "100%",
    zIndex: 100,
    display: "flex",
    flexDirection: "column" as const,
    background: "var(--bg)",
    color: "#f3f1ec",
    fontFamily: "'DM Sans', Arial, sans-serif",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    paddingTop: "max(8px, env(safe-area-inset-top))",
    background: "var(--panel)",
    borderBottom: "1px solid var(--line)",
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  icon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 40,
    height: 40,
    padding: 0,
    color: "inherit",
    background: "transparent",
    border: 0,
  },
  panel: {
    padding: "10px 12px",
    background: "var(--panel)",
    borderBottom: "1px solid var(--line)",
  },
  list: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column" as const,
    overflowY: "auto" as const,
    overscrollBehavior: "contain" as const,
  },
  // marginTop: auto прижимает короткую переписку к полю ввода
  messages: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 10,
    width: "100%",
    maxWidth: 760,
    margin: "auto auto 0",
    padding: "14px 12px",
  },
  row: { display: "flex", alignItems: "flex-end", gap: 8 },
  bubble: {
    maxWidth: "calc(100% - 80px)",
    padding: "9px 13px",
    borderRadius: 16,
    fontSize: 16,
    lineHeight: 1.45,
    whiteSpace: "pre-wrap" as const,
    overflowWrap: "anywhere" as const,
  },
  time: {
    display: "block",
    marginTop: 3,
    fontSize: 11,
    opacity: 0.7,
    textAlign: "right" as const,
  },
  alert: { margin: 0, padding: "8px 12px", background: "#5a2323" },
  composer: {
    display: "flex",
    alignItems: "flex-end",
    gap: 8,
    width: "100%",
    maxWidth: 760,
    margin: "0 auto",
    padding: "8px 12px",
    paddingBottom: "max(8px, env(safe-area-inset-bottom))",
  },
  input: {
    flex: 1,
    minWidth: 0,
    maxHeight: 130,
    padding: "11px 16px",
    fontFamily: "inherit",
    // 16px, чтобы iPhone не увеличивал страницу при вводе
    fontSize: 16,
    lineHeight: "22px",
    resize: "none" as const,
    color: "inherit",
    background: "var(--panel)",
    border: "1px solid var(--line)",
    borderRadius: 22,
  },
  send: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: 46,
    height: 46,
    padding: 0,
    color: "#111720",
    background: "var(--gold)",
    border: 0,
    borderRadius: "50%",
  },
};
