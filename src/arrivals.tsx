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

/**
 * Сигнал в виде WAV: три коротких восходящих тона, не спутать со звонком.
 * Обычное аудио, в отличие от AudioContext, iPhone проигрывает надёжно
 */
const chimeFile = () => {
  const rate = 22050;
  const samples = Math.round(rate * 0.75);
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));

  word(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  word(8, "WAVE");
  word(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // без сжатия
  view.setUint16(22, 1, true); // один канал
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, samples * 2, true);

  for (let n = 0; n < samples; n++) {
    let value = 0;
    [660, 880, 1320].forEach((frequency, i) => {
      const t = n / rate - i * 0.18;
      if (t < 0 || t > 0.36) return;
      // Плавное начало и затухание, чтобы не было щелчков
      const volume = Math.min(t / 0.02, 1) * Math.min((0.36 - t) / 0.2, 1);
      value += 0.45 * volume * Math.sin(2 * Math.PI * frequency * t);
    });
    view.setInt16(44 + n * 2, Math.max(-1, Math.min(1, value)) * 32767, true);
  }
  return URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
};

// Один проигрыватель на всю страницу: разрешение браузер даёт именно ему
let player: HTMLAudioElement | undefined;
let allowed = false;
const getPlayer = () => (player ??= new Audio(chimeFile()));

/** Браузер разрешает звук только после нажатия: тихо пробуем проигрыватель */
const unlock = () => {
  if (allowed) return;
  const audio = getPlayer();
  audio.muted = true;
  audio
    .play()
    .then(() => {
      allowed = true;
      // Если тем временем начался настоящий сигнал, не прерываем его
      if (!audio.muted) return;
      audio.pause();
      audio.currentTime = 0;
      audio.muted = false;
    })
    .catch(() => {
      // Попробуем при следующем нажатии
    });
};

/** Играет сигнал. Возвращает "" или причину, по которой звука нет */
const chime = async () => {
  (
    navigator as Navigator & { vibrate?: (time: number) => boolean }
  ).vibrate?.(200);
  try {
    const audio = getPlayer();
    audio.muted = false;
    audio.currentTime = 0;
    await audio.play();
    allowed = true;
    return "";
  } catch (error) {
    return (error as Error).name || "ошибка";
  }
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
  // Подсказка после проверки звука
  const [hint, setHint] = useState("");
  // Читается в момент сигнала, проверка при переключении не начинается заново
  const mayPlay = useRef<() => boolean>(() => false);
  mayPlay.current = () => sound && !inCall();

  // Любое нажатие на странице разрешает звук. Только события, которые
  // Safari тоже считает настоящим нажатием
  useEffect(() => {
    const events = ["touchend", "click", "keydown"];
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
        // Проверки не ждут, пока доиграет или не запустится звук
        if (mayPlay.current()) {
          chime().then((problem) => {
            if (!active) return;
            setHint(
              problem ? "Звук ещё не включён: нажмите «Проверить звук»." : ""
            );
          });
        }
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

  const test = async () => {
    const problem = await chime();
    setHint(
      problem
        ? `Браузер не включил звук (${problem}). Обновите страницу и нажмите ещё раз.`
        : "Сигнал проигран. Не слышно? Прибавьте громкость."
    );
  };

  const toggle = () => {
    setSound(!sound);
    setHint("");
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
            onClick={test}
          >
            Проверить звук
          </button>
        )}
        {hint && <small style={styles.hint}>{hint}</small>}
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
  hint: { flexBasis: "100%", fontSize: 12, color: "#6b6357" },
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
