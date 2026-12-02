import { useCallback, useEffect, useState } from "react";
import Chat from "./Chat";
import Avatar, { teacherSitePhoto } from "./Avatar";
import { CallButton } from "./Call";
import { PresenceBadge, usePresence } from "./presence";
import { ChatRow, GroupChat, GroupRow, useGroups } from "./Groups";
import { SUPABASE_URL, resetRoute } from "./supabase";

/** Чаты ученика: личный с учителем и общие */
export default function StudentChats({
  userId,
  teacherId,
  myName,
  visible,
  onUnread,
  onExit,
}: {
  userId: string;
  teacherId: string;
  myName: string;
  /** Открыт ли раздел «Чат» */
  visible: boolean;
  onUnread: (count: number) => void;
  /** Выход из раздела чата */
  onExit: () => void;
}) {
  const { groups, loaded, error, reload } = useGroups();
  const [open, setOpen] = useState<"personal" | number | null>(null);
  const [personal, setPersonal] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (loaded) {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 10000);
    return () => window.clearTimeout(t);
  }, [loaded]);
  const presence = usePresence(visible);
  const teacherStatus = (
    <PresenceBadge people={presence} userId={teacherId} />
  );

  const total = personal + groups.reduce((sum, g) => sum + g.unread, 0);
  useEffect(() => {
    onUnread(total);
  }, [total, onUnread]);

  // Ученика убрали из открытого общего чата или чат удалили
  useEffect(() => {
    if (typeof open === "number" && !groups.some((g) => g.id === open)) {
      setOpen(null);
    }
  }, [groups, open]);

  // Без общих чатов сразу открываем переписку с учителем
  useEffect(() => {
    if (visible && loaded && !groups.length && open === null) {
      setOpen("personal");
    }
  }, [visible, loaded, groups.length, open]);

  const back = useCallback(() => {
    setOpen(null);
    if (groups.length) reload();
    else onExit();
  }, [groups.length, reload, onExit]);

  const current = groups.find((g) => g.id === open);

  return (
    <div>
      {error && <p role="alert">{error}</p>}
      {!loaded && <p>Загружаем чаты…</p>}
      {!loaded && slow && (
        <p role="status" style={{ fontSize: 13, opacity: 0.8 }}>
          Долго грузится (канал: {SUPABASE_URL.replace("https://", "")}).{" "}
          <button
            type="button"
            onClick={() => {
              resetRoute();
              window.location.reload();
            }}
          >
            Повторить
          </button>{" "}
          Проверка связи: добавьте ?diag=1 к адресу сайта.
        </p>
      )}

      {groups.length > 0 && (
        <div style={styles.list}>
          <ChatRow
            title="Учитель"
            status={teacherStatus}
            preview="Личный чат"
            unread={personal}
            avatar={
              <Avatar
                userId={teacherId}
                name="Учитель"
                fallback={teacherSitePhoto()}
                size={44}
              />
            }
            onClick={() => setOpen("personal")}
          />
          {groups.map((group) => (
            <GroupRow
              key={group.id}
              group={group}
              userId={userId}
              onClick={() => setOpen(group.id)}
            />
          ))}
        </div>
      )}

      {/* Личный чат всегда подключён, чтобы считать новые сообщения */}
      <div hidden={open !== "personal"}>
        <Chat
          studentId={userId}
          userId={userId}
          visible={visible && open === "personal"}
          onUnread={setPersonal}
          title="Учитель"
          subtitle={teacherStatus}
          peerId={teacherId}
          teacherId={teacherId}
          myName={myName}
          onBack={back}
          action={
            <CallButton studentId={userId} peerId={teacherId} name="Учитель" />
          }
        />
      </div>

      {current && (
        <GroupChat
          key={current.id}
          group={current}
          userId={userId}
          teacherId={teacherId}
          myName={myName}
          visible={visible}
          onBack={back}
        />
      )}
    </div>
  );
}

const styles = {
  list: { display: "flex", flexDirection: "column" as const, gap: 8 },
};
