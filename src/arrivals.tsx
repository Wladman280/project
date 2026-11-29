import { useEffect, useRef, useState, type CSSProperties } from "react";
import { supabase } from "./supabase";
import { useCallCheck } from "./Call";
import { PRESENCE_CHANGED } from "./presence";

// Сигнал учителю, когда ученик заходит на сайт. База: 09_presence.sql

/** Как часто проверяем, кто зашёл */
const CHECK_TIME = 5000;
/** Вернулся быстрее: повторного сигнала нет (переключал приложения на телефоне) */
const AWAY_TIME = 3 * 60000;
/** Настройка звука запоминается в этом браузере */
const SETTING = "arrival-sound";

type Arrival = { id: string; name: string; time: string };

// Браузер разрешает звук только после нажатия на странице
let audio: AudioContext | undefined;

const unlock = async () => {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") await audio.resume();
  } catch {
    // Без звука сообщение всё равно появится на экране
  }
};

/** Три коротких восходящих тона: не спутать со звонком */
const chime = () => {
  (
    navigator as Navigator & { vibrate?: (time: number) => boolean }
  ).vibrate?.(200);
  const output = audio;
  if (output?.state !== "running") return;
  [660, 880, 1320].forEach((frequency, i) => {
    const start = output.currentTime + i * 0.18;
    const tone = output.createOscillator();
    const volume = output.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
    tone.connect(volume).connect(output.destination);
    tone.start(start);
    tone.stop(start + 0.36);
  });
};

// Таймер в отдельном потоке: в свёрнутой вкладке компьютера обычный
// таймер браузер замедляет до одного раза в минуту
const every = (time: number, run: () => void) => {
  try {
    const url = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${time})`], {
        type: "text/javascript",
      })
    );
    const worker = new Worker(url);
    worker.onmessage = run;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const timer = window.setInterval(run, time);
    return () => window.clearInterval(timer);
  }
};

const soundSaved = () => {
  try {
    return window.localStorage.getItem(SETTING) !== "off";
  } catch {
    return true;
  }
};

/** Переключатель сигнала и всплывающие сообщения «ученик на сайте» */
export default function StudentArrivals() {
  const [sound, setSound] = useState(soundSaved);
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const inCall = useCallCheck();
  // Читается в момент сигнала, проверка при переключении не начинается заново
  const mayPlay = useRef<() => boolean>(() => false);
  mayPlay.current = () => sound && !inCall();

  // Любое нажатие на странице разрешает звук. iPhone учитывает не все
  // события, поэтому их несколько
  useEffect(() => {
    const events = ["pointerup", "touchend", "click", "keydown"];
    events.forEach((e) => document.addEventListener(e, unlock, true));
    return () =>
      events.forEach((e) => document.removeEventListener(e, unlock, true));
  }, []);

  useEffect(() => {
    let active = true;
    let loading = false;
    // Первая проверка только запоминает, кто уже на сайте
    let first = true;
    let online = new Set<string>();
    // Когда ученика последний раз видели на сайте
    const seen = new Map<string, number>();

    const check = async () => {
      if (loading) return;
      loading = true;
      try {
        const { data, error } = await supabase.rpc("presence_list");
        if (!active || error) return;

        const now = Date.now();
        const current = new Set<string>();
        const came: string[] = [];
        for (const row of (data ?? []) as {
          user_id: string;
          status: string;
          last_seen: string | null;
        }[]) {
          const id = row.user_id;
          if (row.status === "offline") {
            if (first && row.last_seen) seen.set(id, Date.parse(row.last_seen));
            continue;
          }
          current.add(id);
          if (
            !first &&
            !online.has(id) &&
            now - (seen.get(id) ?? 0) > AWAY_TIME
          ) {
            came.push(id);
          }
          seen.set(id, now);
        }
        online = current;
        first = false;
        if (!came.length) return;
        window.dispatchEvent(new Event(PRESENCE_CHANGED));

        const profiles = await supabase
          .from("student_profiles")
          .select("id, full_name")
          .in("id", came);
        if (!active) return;

        const names = new Map(
          ((profiles.data ?? []) as { id: string; full_name: string | null }[])
            .map((p) => [p.id, p.full_name?.trim() ?? ""])
        );
        const time = new Date().toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const fresh = came.map((id) => ({
          id,
          name: names.get(id) || `Ученик (${id.slice(0, 4)})`,
          time,
        }));
        setArrivals((old) => [
          ...old.filter((a) => !came.includes(a.id)),
          ...fresh,
        ]);
        if (mayPlay.current()) chime();
      } finally {
        loading = false;
      }
    };

    check();
    const stop = every(CHECK_TIME, check);
    // Телефон останавливает проверки в фоне: проверяем сразу при возврате
    document.addEventListener("visibilitychange", check);

    return () => {
      active = false;
      stop();
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const toggle = () => {
    setSound(!sound);
    try {
      window.localStorage.setItem(SETTING, sound ? "off" : "on");
    } catch {
      // Настройка просто не запомнится
    }
  };

  return (
    <>
      <div style={styles.bar}>
        <button
          type="button"
          style={styles.button}
          aria-pressed={sound}
          onClick={toggle}
        >
          {sound ? "🔔 Сигнал о входе: вкл." : "🔕 Сигнал о входе: выкл."}
        </button>
        {sound && (
          <button
            type="button"
            style={styles.button}
            onClick={() => unlock().then(chime)}
          >
            Проверить звук
          </button>
        )}
      </div>

      {/* Поверх открытого чата, но под экраном звонка */}
      <div style={styles.notes} role="status">
        {arrivals.map((a) => (
          <button
            type="button"
            key={a.id}
            style={styles.note}
            onClick={() =>
              setArrivals((old) => old.filter((x) => x.id !== a.id))
            }
          >
            <span style={styles.dot} aria-hidden="true" />
            <span style={styles.text}>
              <strong>{a.name}</strong> на сайте с {a.time}
            </span>
            <span aria-label="Закрыть">✕</span>
          </button>
        ))}
      </div>
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  bar: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 },
  button: {
    padding: "9px 12px",
    fontSize: 13,
    color: "#29251f",
    background: "#eee8de",
    border: 0,
    borderRadius: 8,
  },
  notes: {
    position: "fixed",
    top: "calc(env(safe-area-inset-top, 0px) + 68px)",
    left: 12,
    right: 12,
    zIndex: 150,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    maxHeight: "50vh",
    overflowY: "auto",
    pointerEvents: "none",
  },
  note: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    gap: 10,
    width: "100%",
    maxWidth: 420,
    padding: "13px 14px",
    fontSize: 15,
    textAlign: "left",
    color: "#fff",
    background: "#1f5c3d",
    border: "1px solid #35c979",
    borderRadius: 12,
    boxShadow: "0 6px 20px rgba(0,0,0,.35)",
    pointerEvents: "auto",
  },
  dot: {
    width: 10,
    height: 10,
    flexShrink: 0,
    borderRadius: "50%",
    background: "#35c979",
  },
  text: { flex: 1, minWidth: 0, overflowWrap: "anywhere" },
};
