import { useCallback, useEffect, useState } from "react";
import Chat from "./Chat";
import Avatar, { teacherSitePhoto } from "./Avatar";
import { usePresence } from "./Presence";
import { CallButton } from "./Call";
import { ChatRow, GroupChat, GroupRow, useGroups } from "./Groups";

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
  const presence = usePresence(undefined, undefined, false, false);

  return (
    <div>
      {error && <p role="alert">{error}</p>}
      {!loaded && <p>Загружаем чаты…</p>}

      {groups.length > 0 && (
        <div style={styles.list}>
          <ChatRow
            title="Учитель"
            preview={presence.statusOf(teacherId, "teacher") === "busy" ? "Занят звонком" : presence.statusOf(teacherId, "teacher") === "online" ? "Онлайн" : presence.lastSeenOf(teacherId) ? "Офлайн · " + new Date(presence.lastSeenOf(teacherId)!).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : "Личный чат"}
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
