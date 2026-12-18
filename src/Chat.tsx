import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { supabase } from "./supabase";
import { notify } from "./push";
import Avatar, { teacherSitePhoto } from "./Avatar";

type Message = {
  id: number;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
  edited_at?: string | null;
};

// Объединяет списки без повторов и сортирует по порядку отправки
const merge = (a: Message[], b: Message[]) =>
  Array.from(new Map([...a, ...b].map((m) => [m.id, m])).values()).sort(
    (x, y) => x.id - y.id
  );

/** Как часто проверяем, кто прочитал общий чат */
const READS_TIME = 5000;

type GroupRead = { user_id: string; last_read_id: number };

/**
 * Кто до какого сообщения дочитал общий чат. Список получает только учитель.
 * База: 11_read_receipts.sql, без неё отметок в общем чате нет
 */
function useGroupReads(groupId: number | undefined, enabled: boolean) {
  const [reads, setReads] = useState<GroupRead[]>([]);

  useEffect(() => {
    if (groupId === undefined || !enabled) return;
    let active = true;
    let latest = 0;

    const load = async () => {
      if (document.hidden) return;
      const request = ++latest;
      const { data, error } = await supabase.rpc("group_reads", {
        p_chat: groupId,
      });
      if (!active || request !== latest) return;

      setReads(
        error
          ? []
          : ((data ?? []) as GroupRead[]).map((r) => ({
              user_id: r.user_id,
              last_read_id: Number(r.last_read_id),
            }))
      );
    };

    load();
    const timer = window.setInterval(load, READS_TIME);
    document.addEventListener("visibilitychange", load);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [groupId, enabled]);

  return reads;
}

/**
 * Переписка на весь экран. Личный диалог: studentId (чей диалог),
 * общий чат: groupId. userId: кто сейчас пишет
 */
export default function Chat({
  studentId = "",
  groupId,
  names = {},
  subtitle,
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
  studentId?: string;
  groupId?: number;
  /** Имена участников общего чата по их id */
  names?: Record<string, string>;
  /** Вторая строка в шапке */
  subtitle?: ReactNode;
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
  const isGroup = groupId !== undefined;
  const table = isGroup ? "group_messages" : "messages";
  const column = isGroup ? "group_id" : "student_id";
  const chatId: string | number = groupId ?? studentId;
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Что пришло и что удалено, пока чат открыт: чтобы запоздавший ответ
  // сервера не потерял новое сообщение и не вернул удалённое
  const addedRef = useRef<Message[]>([]);
  const removedRef = useRef(new Set<number>());
  const changedRef = useRef<Partial<Message>[]>([]);
  // Сообщение с открытыми действиями и сообщение, которое редактируется
  const [menu, setMenu] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  // Недописанный текст, пока учитель правит старое сообщение
  const draftRef = useRef("");
  // До какого сообщения общего чата уже отмечено прочтение
  const readRef = useRef(0);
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

  const keyboardOpen = Boolean(
    screen && window.innerHeight - screen.height > 120
  );
  const panelLift =
    keyboardOpen && /iPhone|iPad|iPod/.test(navigator.userAgent) ? 56 : 0;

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

  const drop = useCallback((id: number) => {
    removedRef.current.add(id);
    setMessages((old) => old.filter((m) => m.id !== id));
  }, []);

  const change = useCallback((next: Partial<Message>) => {
    changedRef.current.push(next);
    setMessages((old) =>
      old.map((m) => (m.id === next.id ? { ...m, ...next } : m))
    );
  }, []);

  useEffect(() => {
    let active = true;
    let latest = 0;

    const add = (message: Message) => {
      addedRef.current.push(message);
      setMessages((old) => merge(old, [message]));
    };

    const load = async () => {
      const request = ++latest;
      const since = addedRef.current.length;
      const changedSince = changedRef.current.length;
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .eq(column, chatId)
        .order("id", { ascending: false })
        .limit(200);

      // Пока ждали ответ, мог начаться более новый запрос
      if (!active || request !== latest) return;

      if (error) {
        setLoadError("Не удалось загрузить сообщения: " + error.message);
      } else {
        setLoadError("");
        // Список с сервера заменяет старый: так исчезают удалённые
        const changes = changedRef.current.slice(changedSince);
        setMessages(
          merge((data ?? []) as Message[], addedRef.current.slice(since))
            .filter((m) => !removedRef.current.has(m.id))
            .map((m) =>
              changes
                .filter((c) => c.id === m.id)
                .reduce<Message>((full, c) => ({ ...full, ...c }), m)
            )
        );
      }
      setLoading(false);
    };

    load();

    // Новые сообщения приходят сразу, без обновления страницы
    const channel = supabase
      .channel(`chat:${chatId}:${Math.random()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table,
          filter: `${column}=eq.${chatId}`,
        },
        (payload) => {
          if (active) add(payload.new as Message);
        }
      )
      // Исправленный текст и отметки о прочтении
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table,
          filter: `${column}=eq.${chatId}`,
        },
        (payload) => {
          if (active) change(payload.new as Message);
        }
      )
      // Удаления Supabase не умеет отбирать по чату, приходит только id
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table },
        (payload) => {
          const id = (payload.old as { id?: number }).id;
          if (active && id !== undefined) drop(id);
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
  }, [table, column, chatId, drop, change]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, visible, screen?.height]);

  const unreadCount = isGroup
    ? 0
    : messages.filter((m) => m.sender_id !== userId && !m.read_at).length;

  useEffect(() => {
    onUnread?.(unreadCount);
  }, [unreadCount, onUnread]);

  // В общем чате каждый запоминает, до какого сообщения дочитал
  useEffect(() => {
    const newest = messages.length ? messages[messages.length - 1].id : 0;
    if (!isGroup || !visible || document.hidden) return;
    if (newest <= readRef.current) return;

    readRef.current = newest;
    supabase
      .from("group_members")
      .update({ last_read_id: newest })
      .eq("group_id", chatId)
      .eq("user_id", userId)
      .then(({ error }) => {
        // Не получилось: попробуем при следующем обновлении
        if (error) readRef.current = 0;
      });
  }, [messages, isGroup, chatId, userId, visible]);

  // Отмечаем входящие личные сообщения прочитанными
  useEffect(() => {
    if (isGroup) return;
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
  }, [messages, isGroup, userId, visible]);

  const stopEdit = useCallback(() => {
    setEditing(null);
    setText(draftRef.current);
    setSendError("");
  }, []);

  const startEdit = (message: Message) => {
    if (editing === null) draftRef.current = text;
    setEditing(message.id);
    setText(message.body);
    setMenu(null);
    setSendError("");
    // Сразу из нажатия: так iPhone открывает клавиатуру
    inputRef.current?.focus();
  };

  // Редактируемое сообщение могли удалить с другого устройства
  useEffect(() => {
    if (editing !== null && !messages.some((m) => m.id === editing)) {
      stopEdit();
    }
  }, [messages, editing, stopEdit]);

  const saveEdit = async (id: number, body: string) => {
    if (messages.find((m) => m.id === id)?.body === body) {
      stopEdit();
      return;
    }

    setBusy(true);
    setSendError("");

    const { data, error } = await supabase.rpc(
      isGroup ? "edit_group_message" : "edit_message",
      { message_id: id, new_body: body }
    );

    if (error) {
      setSendError("Изменение не сохранено: " + error.message);
    } else {
      change(data as Message);
      stopEdit();
    }
    setBusy(false);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    if (editing !== null) return saveEdit(editing, body);

    setBusy(true);
    setSendError("");

    const { data, error } = await supabase
      .from(table)
      .insert({ [column]: chatId, body })
      .select()
      .single();

    if (error) {
      setSendError("Сообщение не отправлено: " + error.message);
    } else {
      addedRef.current.push(data as Message);
      notify({ kind: isGroup ? "group" : "message", id: (data as Message).id });
      setMessages((old) => merge(old, [data as Message]));
      setText("");
    }
    setBusy(false);
  };

  const teacherIsMe = userId === teacherId;
  const reads = useGroupReads(groupId, teacherIsMe && visible);

  // Отметка под сообщением учителя. Ученикам не показывается
  const receipt = (m: Message) => {
    if (!teacherIsMe || m.sender_id !== userId) return null;
    const unread = { read: false, text: "✓ не прочитано" };
    if (!isGroup) {
      return m.read_at ? { read: true, text: "✓✓ прочитано" } : unread;
    }
    if (!reads.length) return null;
    const readers = reads.filter((r) => r.last_read_id >= m.id);
    if (!readers.length) return unread;
    return {
      read: true,
      text:
        readers.length === reads.length
          ? "✓✓ прочитали все"
          : "✓✓ прочитали: " +
            readers.map((r) => names[r.user_id] || "Участник").join(", "),
    };
  };

  const remove = async (id: number) => {
    setMenu(null);
    if (
      !window.confirm(
        isGroup
          ? "Удалить это сообщение? Оно исчезнет у всех участников."
          : "Удалить это сообщение? Оно исчезнет и у вас, и у ученика."
      )
    ) {
      return;
    }
    setSendError("");

    // select() покажет, действительно ли база удалила строку
    const { data, error } = await supabase
      .from(table)
      .delete()
      .eq("id", id)
      .select("id");

    if (error || !data?.length) {
      setSendError(
        "Сообщение не удалено: " +
          (error?.message ?? "нет права на удаление или его уже нет")
      );
    } else {
      drop(id);
    }
  };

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
        <div style={styles.heading}>
          <strong style={styles.title}>{title}</strong>
          {subtitle && <small style={styles.subtitle}>{subtitle}</small>}
        </div>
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
            const mark = receipt(m);
            const name = mine
              ? teacherIsMe
                ? "Учитель"
                : myName || "Я"
              : !isGroup
                ? title
                : m.sender_id === teacherId
                  ? "Учитель"
                  : names[m.sender_id] || "Участник";
            return (
              <div key={m.id}>
                <div
                  style={{
                    ...styles.row,
                    flexDirection: mine ? "row-reverse" : "row",
                  }}
                >
                  {avatar(m.sender_id, name)}
                  <div
                    style={{
                      ...styles.bubble,
                      // Учителю нужно место для кнопки действий
                      maxWidth: `calc(100% - ${teacherIsMe ? 116 : 80}px)`,
                      background: mine ? "var(--gold)" : "var(--panel2)",
                      color: mine ? "#111720" : "#f3f1ec",
                      outline:
                        editing === m.id ? "2px solid #fff" : undefined,
                    }}
                  >
                    {isGroup && !mine && (
                      <span style={styles.author}>{name}</span>
                    )}
                    {m.body}
                    <small style={styles.time}>
                      {m.edited_at && "изменено · "}
                      {new Date(m.created_at).toLocaleString("ru-RU", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                    {mark && (
                      <small style={mark.read ? styles.read : styles.time}>
                        {mark.text}
                      </small>
                    )}
                  </div>
                  {teacherIsMe && (
                    <button
                      type="button"
                      style={styles.more}
                      aria-label="Действия с сообщением"
                      aria-expanded={menu === m.id}
                      onClick={() => setMenu(menu === m.id ? null : m.id)}
                    >
                      ⋯
                    </button>
                  )}
                </div>
                {menu === m.id && (
                  <div
                    // Меню у нижнего края сразу прокручивается в видимую часть
                    ref={showMenu}
                    style={{
                      ...styles.menu,
                      justifyContent: mine ? "flex-end" : "flex-start",
                    }}
                  >
                    <button
                      type="button"
                      style={styles.action}
                      disabled={busy}
                      onClick={() => startEdit(m)}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      style={{ ...styles.action, color: "#ff9d9d" }}
                      disabled={busy}
                      onClick={() => remove(m.id)}
                    >
                      Удалить
                    </button>
                  </div>
                )}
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

      {editing !== null && (
        <div style={styles.editing}>
          <span>Редактирование сообщения</span>
          <button
            type="button"
            style={styles.action}
            disabled={busy}
            onClick={stopEdit}
          >
            Отмена
          </button>
        </div>
      )}

      <form
        onSubmit={send}
        style={{
          ...styles.composer,
          // На iPhone над клавиатурой висит системная панель со стрелками и
          // галочкой: поднимаем поле ввода выше неё
          ...(panelLift ? { paddingBottom: 8 + panelLift } : {}),
        }}
      >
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
          aria-label={editing !== null ? "Сохранить" : "Отправить"}
          disabled={busy || !text.trim()}
          // Клавиатура телефона не закрывается после отправки
          onPointerDown={(e) => e.preventDefault()}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={
                editing !== null
                  ? "M5 12.5l4.5 4.5L19 7.5"
                  : "M12 19V5M5 12l7-7 7 7"
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
            />
          </svg>
        </button>
      </form>
    </div>
  );
}

const showMenu = (element: HTMLDivElement | null) =>
  element?.scrollIntoView({ block: "nearest" });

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
    gap: 8,
    padding: "8px 10px",
    paddingTop: "max(8px, env(safe-area-inset-top))",
    background: "var(--panel)",
    borderBottom: "1px solid var(--line)",
  },
  heading: { flex: 1, minWidth: 0 },
  title: {
    display: "block",
    fontSize: 17,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  subtitle: {
    display: "block",
    fontSize: 12,
    color: "var(--muted)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  author: {
    display: "block",
    marginBottom: 2,
    fontSize: 13,
    fontWeight: 700,
    color: "var(--gold)",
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
    flexShrink: 0,
    maxHeight: "65%",
    overflowY: "auto" as const,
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
  // Тёмно-синий хорошо виден на золотом фоне своих сообщений
  read: {
    display: "block",
    fontSize: 11,
    fontWeight: 700,
    color: "#0a4a8f",
    textAlign: "right" as const,
  },
  more: {
    alignSelf: "center",
    flexShrink: 0,
    width: 32,
    height: 36,
    padding: 0,
    fontSize: 22,
    color: "var(--muted)",
    background: "transparent",
    border: 0,
  },
  menu: { display: "flex", gap: 8, padding: "6px 40px 0" },
  action: {
    padding: "8px 14px",
    fontSize: 14,
    color: "#f3f1ec",
    background: "var(--panel)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  editing: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    width: "100%",
    maxWidth: 760,
    margin: "0 auto",
    padding: "6px 12px 0",
    fontSize: 14,
    color: "var(--gold)",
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
