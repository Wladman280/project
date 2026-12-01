import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { styles } from "./AddStudent";
import { formatBytes, pathLabel, PROVIDERS, type Path } from "./callPath";

// История трафика звонков. База: 10_call_traffic.sql

type Row = Path & {
  call_id: string;
  student_id: string;
  started_at: string;
  seconds: number;
  bytes: number;
};

/** Бесплатные объёмы подключённых сервисов */
const LIMITS: Record<string, string> = {
  "Свой сервер": "по тарифу сервера",
  ExpressTURN: "1000 ГБ",
  Metered: "500 МБ",
};

/** Сколько дней показывать сразу */
const DAYS_STEP = 14;
/** Supabase отдаёт не больше стольких строк за раз */
const PAGE = 1000;

const sum = (rows: Row[]) =>
  rows.reduce((total, r) => total + Number(r.bytes), 0);

const length = (seconds: number) =>
  seconds < 60 ? `${seconds} сек.` : `${Math.round(seconds / 60)} мин.`;

const dateTime = (value: string) =>
  new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const dayTitle = (value: string) => {
  const date = new Date(value);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return "Сегодня";
  if (date.toDateString() === yesterday.toDateString()) return "Вчера";
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
};

/** Звонки по дням в часовом поясе устройства, новые сверху */
const byDay = (rows: Row[]) => {
  const days = new Map<string, Row[]>();
  for (const row of rows) {
    const key = new Date(row.started_at).toDateString();
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  return Array.from(days.values());
};

/** «TURN ExpressTURN 300 МБ», «Напрямую 150 МБ» */
const paths = (rows: Row[]) => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const label = pathLabel(row);
    groups.set(label, [...(groups.get(label) ?? []), row]);
  }
  return Array.from(groups, ([label, list]) => ({
    label,
    bytes: sum(list),
  }));
};

async function loadCalls() {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("call_traffic")
      .select("*")
      .order("started_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

/** Вкладка «Трафик»: счётчики со сбросом и история по дням */
export default function Traffic({ active }: { active: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [resets, setResets] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [days, setDays] = useState(DAYS_STEP);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [calls, marks, profiles] = await Promise.all([
        loadCalls(),
        supabase.from("call_traffic_reset").select("*"),
        supabase.from("student_profiles").select("id, full_name"),
      ]);
      if (marks.error) throw new Error(marks.error.message);
      setRows(calls);
      setResets(
        Object.fromEntries(
          ((marks.data ?? []) as { counter: string; reset_at: string }[]).map(
            (m) => [m.counter, m.reset_at]
          )
        )
      );
      setNames(
        Object.fromEntries(
          (
            (profiles.data ?? []) as { id: string; full_name: string | null }[]
          ).map((p) => [p.id, p.full_name?.trim() || "Без имени"])
        )
      );
      setError("");
    } catch (e) {
      setError("Не удалось загрузить: " + (e as Error).message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const reset = async (counter: string, title: string) => {
    const question = `Сбросить счётчик «${title}» до нуля? История по дням сохранится.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    const { error } = await supabase
      .from("call_traffic_reset")
      .upsert({ counter, reset_at: new Date().toISOString() });
    if (error) setError("Не удалось сбросить: " + error.message);
    else await load();
    setBusy(false);
  };

  const relayed = (r: Row) => r.route === "relay";
  const counters = [
    ...PROVIDERS.map((name) => ({
      key: name,
      title: `TURN ${name}`,
      limit: LIMITS[name],
      match: (r: Row) => relayed(r) && r.providers.includes(name),
    })),
    {
      key: "unknown",
      title: "TURN (сервер не определён)",
      limit: "",
      match: (r: Row) => relayed(r) && !r.providers,
    },
    {
      key: "direct",
      title: "Напрямую",
      limit: "",
      match: (r: Row) => r.route === "direct",
    },
  ]
    // Строка про неизвестный сервер нужна, только если такие звонки были
    .filter((c) => c.key !== "unknown" || rows.some(c.match));

  const history = byDay(rows);

  return (
    <section style={styles.box}>
      <h2 style={styles.heading}>Трафик звонков</h2>
      {error && <p role="alert">{error}</p>}
      {loading && <p>Загружаем историю…</p>}

      {!loading && (
        <>
          <h3 style={local.subheading}>Счётчики</h3>
          {counters.map((c) => {
            const since = resets[c.key];
            const bytes = sum(
              rows.filter(
                (r) =>
                  c.match(r) &&
                  (!since || new Date(r.started_at) > new Date(since))
              )
            );
            return (
              <div key={c.key} style={local.counter}>
                <div style={local.grow}>
                  {c.title}
                  <small style={local.note}>
                    {since ? `с ${dateTime(since)}` : "за всё время"}
                    {c.limit && ` · бесплатно ${c.limit}`}
                  </small>
                </div>
                <strong style={local.value}>{formatBytes(bytes)}</strong>
                <button
                  type="button"
                  style={local.reset}
                  disabled={busy}
                  aria-label={`Сбросить: ${c.title}`}
                  onClick={() => reset(c.key, c.title)}
                >
                  Сбросить
                </button>
              </div>
            );
          })}
          <p style={local.note}>
            Это оценка по данным вашего устройства, сервис может считать иначе.
            Когда сервис обновит лимит, нажмите «Сбросить».
          </p>

          <h3 style={local.subheading}>По дням</h3>
          {!history.length && !error && <p>Записей пока нет.</p>}
          {history.slice(0, days).map((calls, i) => (
            <details
              key={new Date(calls[0].started_at).toDateString()}
              style={local.day}
              open={i === 0}
            >
              <summary style={local.summary}>
                <strong>{dayTitle(calls[0].started_at)}</strong> ·{" "}
                {formatBytes(sum(calls))}
                <small style={local.note}>
                  Звонков: {calls.length} ·{" "}
                  {length(calls.reduce((n, r) => n + r.seconds, 0))}
                </small>
                {paths(calls).map((p) => (
                  <small key={p.label} style={local.note}>
                    {p.label}: {formatBytes(p.bytes)}
                  </small>
                ))}
              </summary>
              {calls.map((r) => (
                <div key={r.call_id} style={local.call}>
                  {names[r.student_id] ?? "Ученик"}
                  <small style={local.note}>
                    {new Date(r.started_at).toLocaleTimeString("ru-RU", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · {length(r.seconds)}
                  </small>
                  <small style={local.note}>
                    {pathLabel(r)} · {formatBytes(Number(r.bytes))}
                  </small>
                </div>
              ))}
            </details>
          ))}
          {history.length > days && (
            <button
              type="button"
              style={styles.plain}
              onClick={() => setDays(days + DAYS_STEP)}
            >
              Показать ещё
            </button>
          )}{" "}
        </>
      )}

      <button type="button" style={styles.plain} onClick={load}>
        Обновить
      </button>
    </section>
  );
}

const local = {
  subheading: { margin: "16px 0 8px", fontSize: 16 },
  counter: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap" as const,
    gap: 10,
    padding: "8px 0",
    borderBottom: "1px solid var(--line)",
  },
  grow: { flex: "1 1 120px", minWidth: 0 },
  value: { whiteSpace: "nowrap" as const },
  reset: {
    padding: "6px 10px",
    fontSize: 12,
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
    borderRadius: 8,
    cursor: "pointer",
  },
  note: { display: "block", fontSize: 12, color: "var(--muted)" },
  day: { borderBottom: "1px solid var(--line)", padding: "8px 0" },
  summary: { cursor: "pointer", overflowWrap: "anywhere" as const },
  call: {
    margin: "8px 0 0 6px",
    paddingLeft: 10,
    borderLeft: "2px solid var(--line)",
    overflowWrap: "anywhere" as const,
  },
};
