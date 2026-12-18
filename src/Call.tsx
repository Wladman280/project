import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type VideoHTMLAttributes,
  type ReactNode,
} from "react";
import { supabase } from "./supabase";
import Avatar, { teacherSitePhoto } from "./Avatar";
import { usePresenceHeartbeat } from "./presence";
import { notify } from "./push";
import {
  describePath,
  formatBytes,
  pathLabel,
  PROVIDERS,
  readStats,
  type PathStats,
  type PeerPath,
} from "./callPath";

// Видеозвонок один на один. Видео и звук идут напрямую между устройствами,
// через таблицу call_signals передаются только служебные сигналы

// Серверы, которые помогают устройствам найти друг друга
// STUN — для определения публичного адреса
// TURN — запасной ретранслятор, если прямое P2P соединение невозможно
// Расход трафика виден в личных кабинетах expressturn.com и dashboard.metered.ca

// Основной: ExpressTURN
const EXPRESS_USER = "000000002111369573";
const EXPRESS_PASSWORD = "tngEpcOKF0ScXbpkkIKf26jqfhM=";

// Запасной: Metered
const TURN_USER = "7d34b7487387b95f71bf2b14";
const TURN_PASSWORD = "RTmXMzUEkGepjOhy";

// Свой сервер (coturn на том же VPS, что и прокси). Первый в списке
const OWN_USER = "dsstudio";
const OWN_PASSWORD = "Nl2LdL3nTKkjkSl8A7akNo8P";

const ICE_SERVERS: RTCIceServer[] = [
  // Москва (основной)
  { urls: "stun:191.44.62.231:3478" },
  {
    urls: [
      "turn:191.44.62.231:3478",
      "turn:191.44.62.231:3478?transport=tcp",
      "turns:turn.de29.ru:443?transport=tcp", // порт 443: проходит там, где закрыто остальное
    ],
    username: OWN_USER,
    credential: OWN_PASSWORD,
  },
  { urls: "stun:stun.cloudflare.com:3478" },
  {
    urls: [
      "turn:free.expressturn.com:3478",
      "turn:free.expressturn.com:3478?transport=tcp",
    ],
    username: EXPRESS_USER,
    credential: EXPRESS_PASSWORD,
  },
  { urls: "stun:stun.relay.metered.ca:80" },
  {
    urls: "turn:global.relay.metered.ca:80",
    username: TURN_USER,
    credential: TURN_PASSWORD,
  },
  {
    urls: "turn:global.relay.metered.ca:80?transport=tcp",
    username: TURN_USER,
    credential: TURN_PASSWORD,
  },
  {
    urls: "turn:global.relay.metered.ca:443",
    username: TURN_USER,
    credential: TURN_PASSWORD,
  },
  {
    urls: "turns:global.relay.metered.ca:443?transport=tcp",
    username: TURN_USER,
    credential: TURN_PASSWORD,
  },
];

const RING_TIME = 90000;
const CONNECT_TIME = 30000;
const LOST_TIME = 15000;
const MISSED_TEXT = "📹 Пропущенный видеозвонок";
const NO_CONNECTION =
  "Не удалось соединиться. Возможно, сеть не позволяет прямое соединение. Попробуйте другую сеть: Wi-Fi вместо мобильной или наоборот.";

type Peer = { id: string; name: string };

type Signal = {
  id: number;
  student_id: string;
  sender_id: string;
  call_id: string;
  kind: "invite" | "accept" | "offer" | "answer" | "ice" | "hangup";
  data: {
    device?: string;
    to?: string;
    reason?: string;
    sdp?: string;
    candidate?: RTCIceCandidateInit;
  };
};

type Phase = "starting" | "outgoing" | "incoming" | "connecting" | "active";

type Session = {
  id: string;
  studentId: string;
  peer: Peer;
  phase: Phase;
  caller: boolean;
  /** Устройство собеседника, с которым идёт разговор */
  peerDevice: string;
  pc?: RTCPeerConnection;
  local?: MediaStream;
  remote?: MediaStream;
  screen?: MediaStreamTrack;
  videoSender?: RTCRtpSender;
  /** Адреса, пришедшие раньше описания соединения */
  candidates: RTCIceCandidateInit[];
  startedAt: number;
  connectedAt: number;
  unstable: boolean;
  /** Как идёт разговор у этого устройства и у собеседника */
  stats?: PathStats;
  peerPath?: PeerPath;
  /** Канал, по которому устройства сообщают друг другу о своём пути */
  channel?: RTCDataChannel;
  /** Какой TURN выдал адрес */
  relayUrls: Map<string, string>;
  /** Передано и получено, в байтах по парам адресов */
  traffic: Map<string, number>;
  polls: number;
  mic: boolean;
  camera: boolean;
  facing: "user" | "environment";
  cameras: number;
  warning: string;
  timer?: number;
};

const uuid = () =>
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (
      Number(c) ^
      (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))
    ).toString(16)
  );

const mediaError = (error: unknown) => {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError") {
    return "Нет доступа к камере и микрофону. Разрешите доступ в настройках браузера и позвоните снова.";
  }
  if (name === "Unsupported") {
    return "Этот браузер не поддерживает видеозвонки. Откройте сайт в Safari или Chrome.";
  }
  return "Микрофон не найден или занят другой программой.";
};

const totalBytes = (s: Session) =>
  Array.from(s.traffic.values()).reduce((sum, n) => sum + n, 0);

const newSession = (
  id: string,
  studentId: string,
  peer: Peer,
  phase: Phase,
  caller: boolean
): Session => ({
  id,
  studentId,
  peer,
  phase,
  caller,
  peerDevice: "",
  candidates: [],
  startedAt: Date.now(),
  connectedAt: 0,
  unstable: false,
  relayUrls: new Map(),
  traffic: new Map(),
  polls: 0,
  mic: true,
  camera: true,
  facing: "user",
  cameras: 0,
  warning: "",
});

/** Состояние звонка. Экран перерисовывается после каждого changed() */
class Calls {
  session: Session | null = null;
  /** Чем закончился последний звонок */
  note = "";
  readonly device = uuid();
  private seen = new Set<number>();
  private closed = new Set<string>();
  private incoming: Promise<unknown> = Promise.resolve();
  private outgoing: Promise<unknown> = Promise.resolve();
  private saving: Promise<unknown> = Promise.resolve();
  private userId: string;
  readonly isTeacher: boolean;
  private changed: () => void;

  constructor(userId: string, isTeacher: boolean, changed: () => void) {
    this.userId = userId;
    this.isTeacher = isTeacher;
    this.changed = changed;
  }

  /** Подключается к вызовам. Возвращает функцию отключения */
  listen() {
    const channel = supabase
      .channel(`calls:${this.userId}:${Math.random()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "call_signals",
          ...(this.isTeacher
            ? {}
            : { filter: `student_id=eq.${this.userId}` }),
        },
        (payload) => this.receive(payload.new as Signal)
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") this.catchUp();
      });

    // Запасной путь на случай, если мгновенная связь с базой оборвалась
    let ticks = 0;
    const poll = window.setInterval(() => {
      const s = this.session;
      if (s && (s.phase !== "active" || ++ticks % 4 === 0)) this.refresh(s.id);
      // Во время разговора считаем трафик и следим за путём соединения
      if (s?.phase === "active") {
        this.checkPath(s);
        // Примерно раз в полминуты, чтобы запись не пропала при обрыве
        if (++s.polls % 12 === 1) this.saveTraffic(s);
      }
    }, 2500);

    const onVisible = () => {
      if (!document.hidden) this.catchUp();
    };
    const onLeave = () => this.end();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onLeave);

    return () => {
      this.end();
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onLeave);
      supabase.removeChannel(channel);
    };
  }

  /** Звонок собеседнику. studentId: в чьём личном чате */
  async start(studentId: string, peer: Peer) {
    if (this.session) return;
    const s = newSession(uuid(), studentId, peer, "starting", true);
    this.session = s;
    this.note = "";
    this.changed();

    try {
      if (!(await this.openMedia(s))) return;
    } catch (error) {
      this.close(s, mediaError(error));
      return;
    }

    // Старые сигналы больше не нужны
    supabase
      .from("call_signals")
      .delete()
      .lt("created_at", new Date(Date.now() - 3600000).toISOString())
      .then(() => {});

    s.phase = "outgoing";
    s.startedAt = Date.now();
    this.changed();
    const error = await this.send(s, "invite");
    if (this.session !== s || s.phase !== "outgoing") return;
    if (error) {
      this.close(s, "Не удалось позвонить: " + error);
      return;
    }
    // Если сайт собеседника закрыт, ему придёт уведомление
    notify({ kind: "call", callId: s.id });
    this.wait(s, RING_TIME, () => {
      this.send(s, "hangup", { reason: "cancel" });
      this.missed(s);
      this.close(s, "Нет ответа.");
    });
  }

  /** Ответ на входящий звонок */
  async accept() {
    const s = this.session;
    if (!s || s.phase !== "incoming") return;
    window.clearTimeout(s.timer);
    s.phase = "connecting";
    this.changed();

    try {
      if (!(await this.openMedia(s))) return;
    } catch (error) {
      this.send(s, "hangup", { reason: "media", to: s.peerDevice });
      this.close(s, mediaError(error));
      return;
    }

    this.wait(s, CONNECT_TIME, () => this.fail(s, NO_CONNECTION));
    this.connect(s);
    const error = await this.send(s, "accept", { to: s.peerDevice });
    if (error && this.session === s) {
      this.close(s, "Не удалось ответить: " + error);
    }
  }

  /** Отменить, отклонить или завершить */
  end() {
    const s = this.session;
    if (!s) return;
    if (s.phase !== "starting") {
      const reason =
        s.phase === "incoming"
          ? "decline"
          : s.phase === "outgoing"
            ? "cancel"
            : "end";
      this.send(s, "hangup", { reason, to: s.peerDevice || undefined });
      // Случайное нажатие сразу после звонка не считается пропущенным
      if (reason === "cancel" && Date.now() - s.startedAt > 5000) {
        this.missed(s);
      }
    }
    this.close(s, "");
  }

  clearNote() {
    this.note = "";
    this.changed();
  }

  toggleMic() {
    const s = this.session;
    if (!s) return;
    s.mic = !s.mic;
    s.local?.getAudioTracks().forEach((t) => (t.enabled = s.mic));
    this.changed();
  }

  toggleCamera() {
    const s = this.session;
    if (!s) return;
    s.camera = !s.camera;
    s.local?.getVideoTracks().forEach((t) => (t.enabled = s.camera));
    this.changed();
  }

  /** Передняя или задняя камера телефона */
  async flip() {
    const s = this.session;
    if (!s?.local) return;
    const next = s.facing === "user" ? "environment" : "user";
    // iPhone не даёт включить вторую камеру, пока работает первая
    s.local.getVideoTracks().forEach((t) => t.stop());

    let stream: MediaStream;
    let facing: Session["facing"] = next;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: next },
      });
      s.warning = "";
    } catch {
      facing = s.facing;
      s.warning = "Не удалось переключить камеру.";
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing },
        });
      } catch {
        this.changed();
        return;
      }
    }

    const track = stream.getVideoTracks()[0];
    if (this.session !== s || !s.local) {
      track.stop();
      return;
    }
    track.enabled = s.camera;
    s.facing = facing;
    s.local = new MediaStream([...s.local.getAudioTracks(), track]);
    if (!s.screen) await s.videoSender?.replaceTrack(track);
    this.changed();
  }

  /** Показ экрана вместо камеры */
  async share() {
    const s = this.session;
    if (!s) return;
    if (s.screen) return this.stopShare(s);

    let track: MediaStreamTrack;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
      });
      track = stream.getVideoTracks()[0];
    } catch {
      // Выбор экрана отменён или телефон этого не умеет
      return;
    }
    if (this.session !== s) {
      track.stop();
      return;
    }
    s.screen = track;
    track.onended = () => this.stopShare(s);
    await s.videoSender?.replaceTrack(track);
    this.changed();
  }

  private async stopShare(s: Session) {
    s.screen?.stop();
    s.screen = undefined;
    if (this.session !== s) return;
    await s.videoSender?.replaceTrack(s.local?.getVideoTracks()[0] ?? null);
    this.changed();
  }

  /** false: звонок закончили, пока браузер спрашивал разрешение */
  private async openMedia(s: Session) {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      throw Object.assign(new Error(), { name: "Unsupported" });
    }
    const audio = { echoCancellation: true, noiseSuppression: true };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio,
        video: { facingMode: "user" },
      });
    } catch (error) {
      if ((error as Error).name === "NotAllowedError") throw error;
      // Камеры нет или она занята: говорим только с микрофоном
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    }
    if (this.session !== s) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    s.local = stream;
    s.camera = stream.getVideoTracks().length > 0;
    navigator.mediaDevices
      .enumerateDevices?.()
      .then((list) => {
        s.cameras = list.filter((d) => d.kind === "videoinput").length;
        this.changed();
      })
      .catch(() => {});
    this.changed();
    return true;
  }

  private connect(s: Session) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    s.pc = pc;
    // Служебный канал есть у обеих сторон с заранее заданным номером
    const channel = pc.createDataChannel("path", { negotiated: true, id: 0 });
    s.channel = channel;
    channel.onopen = () => this.tellPeer(s);
    channel.onmessage = (e) => this.heardPeer(s, e.data);
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        const url: string | undefined =
          (e as any).url ?? (e.candidate as any).url;
        if (e.candidate.type === "relay" && url) {
          s.relayUrls.set(`${e.candidate.address}:${e.candidate.port}`, url);
        }
        this.send(s, "ice", {
          to: s.peerDevice,
          candidate: e.candidate.toJSON(),
        });
      }
    };
    pc.ontrack = (e) => {
      const others = (s.remote?.getTracks() ?? []).filter(
        (t) => t.id !== e.track.id
      );
      s.remote = new MediaStream([...others, e.track]);
      // Дорожка оживает, когда по ней пошли данные
      e.track.onmute = e.track.onunmute = () => this.changed();
      this.changed();
    };
    pc.onconnectionstatechange = () => {
      if (this.session !== s) return;
      const state = pc.connectionState;
      if (state === "connected") {
        window.clearTimeout(s.timer);
        s.phase = "active";
        s.unstable = false;
        s.connectedAt ||= Date.now();
        this.checkPath(s);
      } else if (state === "disconnected") {
        s.unstable = true;
        this.wait(s, LOST_TIME, () => this.fail(s, "Связь прервалась."));
      } else if (state === "failed") {
        this.fail(s, s.connectedAt ? "Связь прервалась." : NO_CONNECTION);
        return;
      }
      this.changed();
    };
    return pc;
  }

  private async checkPath(s: Session) {
    const report = await s.pc?.getStats().catch(() => undefined);
    if (!report || this.session !== s) return;
    const stats = readStats(report, s.relayUrls);
    if (!stats) return;
    const first = !s.stats;
    s.stats = stats;
    stats.pairs.forEach((bytes, id) => s.traffic.set(id, bytes));
    this.tellPeer(s);
    if (first) this.saveTraffic(s);
    this.changed();
  }

  private tellPeer(s: Session) {
    if (s.channel?.readyState !== "open" || !s.stats) return;
    const { relay, provider } = s.stats;
    s.channel.send(JSON.stringify({ relay, provider }));
  }

  private heardPeer(s: Session, text: unknown) {
    try {
      const { relay, provider } = JSON.parse(String(text));
      s.peerPath = {
        relay: relay === true,
        provider: PROVIDERS.includes(provider) ? provider : "",
      };
      this.changed();
    } catch {
      // Непонятное сообщение не мешает разговору
    }
  }

  /** Запись в историю трафика. Ведёт только учитель */
  private saveTraffic(s: Session) {
    if (!this.isTeacher || !s.connectedAt || !s.stats) return;
    const row = {
      call_id: s.id,
      student_id: s.studentId,
      started_at: new Date(s.connectedAt).toISOString(),
      seconds: Math.max(0, Math.round((Date.now() - s.connectedAt) / 1000)),
      bytes: Math.round(totalBytes(s)),
      ...describePath(s.stats, s.peerPath),
    };
    // По очереди, чтобы старая запись не заменила новую
    this.saving = this.saving.then(async () => {
      try {
        const { error } = await supabase.from("call_traffic").upsert(row);
        if (error) console.warn("traffic", error.message);
      } catch (error) {
        console.warn("traffic", error);
      }
    });
  }

  private outgoingTrack(s: Session, kind: string) {
    if (kind === "audio") return s.local?.getAudioTracks()[0] ?? null;
    return s.screen ?? s.local?.getVideoTracks()[0] ?? null;
  }

  private receive(signal: Signal) {
    if (this.seen.has(signal.id)) return;
    this.seen.add(signal.id);
    // Сигналы обрабатываются строго по одному
    this.incoming = this.incoming
      .then(() => this.handle(signal))
      .catch((error) => {
        console.warn("call", error);
        const s = this.session;
        if (s && s.id === signal.call_id) this.fail(s, NO_CONNECTION);
      });
  }

  private async handle(signal: Signal) {
    const data = signal.data ?? {};
    if (data.device === this.device) return;
    if (!this.isTeacher && signal.student_id !== this.userId) return;
    const s = this.session?.id === signal.call_id ? this.session : null;

    // Второе устройство того же человека: например, телефон и компьютер
    if (signal.sender_id === this.userId) {
      if (
        s?.phase === "incoming" &&
        (signal.kind === "accept" || signal.kind === "hangup")
      ) {
        this.close(s, "");
      }
      return;
    }

    if (signal.kind === "invite") return this.invited(signal);
    if (!s || (data.to && data.to !== this.device)) return;
    if (s.peerDevice && data.device !== s.peerDevice) {
      // Ответили со второго устройства, когда разговор уже идёт
      if (signal.kind === "accept") {
        this.send(s, "hangup", { reason: "taken", to: data.device });
      }
      return;
    }

    if (signal.kind === "hangup") {
      const texts: Record<string, string> = {
        decline: "Собеседник отклонил вызов.",
        busy: "Собеседник сейчас на другом звонке.",
        media: "У собеседника не включились камера и микрофон.",
        error: "Связь прервалась.",
        taken: "Звонок принят на другом устройстве.",
        cancel: s.caller ? "Звонок отменён." : "Пропущенный видеозвонок.",
      };
      // Занятый собеседник увидит в чате, что ему звонили
      if (data.reason === "busy" && s.caller) this.missed(s);
      this.close(s, texts[data.reason ?? ""] ?? "Звонок завершён.");
      return;
    }

    if (signal.kind === "accept") {
      if (!s.caller || s.phase !== "outgoing") return;
      s.peerDevice = data.device ?? "";
      s.phase = "connecting";
      this.wait(s, CONNECT_TIME, () => this.fail(s, NO_CONNECTION));
      this.changed();

      const pc = this.connect(s);
      for (const kind of ["audio", "video"] as const) {
        const track = this.outgoingTrack(s, kind);
        const transceiver = pc.addTransceiver(track ?? kind, {
          direction: "sendrecv",
        });
        if (kind === "video") s.videoSender = transceiver.sender;
      }
      await pc.setLocalDescription(await pc.createOffer());
      this.send(s, "offer", {
        to: s.peerDevice,
        sdp: pc.localDescription?.sdp,
      });
      return;
    }

    const pc = s.pc;
    if (signal.kind === "offer") {
      if (!pc || s.caller) return;
      await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
      for (const transceiver of pc.getTransceivers()) {
        const kind = transceiver.receiver.track.kind;
        transceiver.direction = "sendrecv";
        await transceiver.sender.replaceTrack(this.outgoingTrack(s, kind));
        if (kind === "video") s.videoSender = transceiver.sender;
      }
      await pc.setLocalDescription(await pc.createAnswer());
      this.send(s, "answer", {
        to: s.peerDevice,
        sdp: pc.localDescription?.sdp,
      });
      await this.addCandidates(s);
    } else if (signal.kind === "answer") {
      if (!pc || !s.caller) return;
      await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
      await this.addCandidates(s);
    } else if (signal.kind === "ice" && data.candidate) {
      s.candidates.push(data.candidate);
      await this.addCandidates(s);
    }
  }

  private async addCandidates(s: Session) {
    if (!s.pc?.remoteDescription) return;
    for (const candidate of s.candidates.splice(0)) {
      // Один неподходящий адрес не мешает остальным
      await s.pc.addIceCandidate(candidate).catch(() => {});
    }
  }

  private invited(signal: Signal) {
    // Диалог мой (ученик, либо учитель, которому звонит администратор),
    // либо звонит ученик учителю
    const fromPeer =
      signal.student_id === this.userId ||
      (this.isTeacher && signal.sender_id === signal.student_id);
    if (!fromPeer || this.closed.has(signal.call_id)) return;

    const current = this.session;
    if (current) {
      if (current.id === signal.call_id) return;
      // Позвонили друг другу одновременно: остаётся звонок учителя
      const crossed =
        current.caller &&
        current.studentId === signal.student_id &&
        (current.phase === "starting" || current.phase === "outgoing");
      if (!crossed) {
        this.closed.add(signal.call_id);
        this.sendSignal(signal.student_id, signal.call_id, "hangup", {
          reason: "busy",
          to: signal.data.device,
        });
        return;
      }
      if (this.isTeacher) return;
      if (current.phase === "outgoing") {
        this.send(current, "hangup", { reason: "cancel" });
      }
      this.release(current);
    }

    const s = newSession(
      signal.call_id,
      signal.student_id,
      { id: signal.sender_id, name: this.isTeacher ? "Ученик" : "Учитель" },
      "incoming",
      false
    );
    s.peerDevice = signal.data.device ?? "";
    this.session = s;
    this.note = "";
    // Закрываем клавиатуру, чтобы вызов был виден целиком
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.wait(s, RING_TIME + 5000, () =>
      this.close(s, "Пропущенный видеозвонок.")
    );
    this.changed();

    // Имя берётся из профиля, а не из самого сигнала
    if (this.isTeacher) {
      supabase
        .from("student_profiles")
        .select("full_name")
        .eq(
          "id",
          signal.student_id === this.userId ? signal.sender_id : signal.student_id
        )
        .single()
        .then(({ data }) => {
          const name = (data as { full_name?: string } | null)?.full_name;
          if (name?.trim()) {
            s.peer = { ...s.peer, name: name.trim() };
            this.changed();
          }
        });
    }
  }

  /** Догоняет пропущенное: после открытия сайта или возврата на вкладку */
  private async catchUp() {
    if (this.session) return this.refresh(this.session.id);

    let query = supabase
      .from("call_signals")
      .select("*")
      .gt("created_at", new Date(Date.now() - RING_TIME).toISOString());
    if (!this.isTeacher) query = query.eq("student_id", this.userId);
    const { data } = await query.order("id", { ascending: true });
    if (this.session) return;

    const rows = (data ?? []) as Signal[];
    const answered = new Set(
      rows
        .filter((r) => r.kind === "accept" || r.kind === "hangup")
        .map((r) => r.call_id)
    );
    const waiting = rows
      .filter(
        (r) =>
          r.kind === "invite" &&
          r.sender_id !== this.userId &&
          !answered.has(r.call_id)
      )
      .pop();
    if (waiting) this.receive(waiting);
  }

  private async refresh(callId: string) {
    const { data } = await supabase
      .from("call_signals")
      .select("*")
      .eq("call_id", callId)
      .order("id", { ascending: true });
    ((data ?? []) as Signal[]).forEach((signal) => this.receive(signal));
  }

  private send(s: Session, kind: Signal["kind"], data: Signal["data"] = {}) {
    return this.sendSignal(s.studentId, s.id, kind, data);
  }

  /** Отправляет по порядку. Возвращает текст ошибки или пустую строку */
  private sendSignal(
    studentId: string,
    callId: string,
    kind: Signal["kind"],
    data: Signal["data"]
  ): Promise<string> {
    const result = this.outgoing.then(async () => {
      try {
        const { error } = await supabase.from("call_signals").insert({
          student_id: studentId,
          call_id: callId,
          kind,
          data: { ...data, device: this.device },
        });
        return error ? error.message : "";
      } catch (error) {
        return String(error);
      }
    });
    this.outgoing = result;
    return result;
  }

  /** Отметка в личном чате, чтобы собеседник увидел звонок позже */
  private missed(s: Session) {
    supabase
      .from("messages")
      .insert({ student_id: s.studentId, body: MISSED_TEXT })
      .select("id")
      .single()
      .then(({ data }) => {
        const id = (data as { id?: number } | null)?.id;
        if (id) notify({ kind: "message", id });
      });
  }

  private wait(s: Session, time: number, then: () => void) {
    window.clearTimeout(s.timer);
    s.timer = window.setTimeout(() => {
      if (this.session === s) then();
    }, time);
  }

  private fail(s: Session, text: string) {
    if (this.session !== s) return;
    this.send(s, "hangup", { reason: "error", to: s.peerDevice || undefined });
    this.close(s, text);
  }

  /** Выключает камеру, микрофон и соединение */
  private release(s: Session) {
    this.closed.add(s.id);
    window.clearTimeout(s.timer);
    this.saveTraffic(s);
    if (s.channel) s.channel.onopen = s.channel.onmessage = null;
    if (s.pc) {
      s.pc.onconnectionstatechange = null;
      s.pc.onicecandidate = null;
      s.pc.ontrack = null;
      s.pc.close();
    }
    s.local?.getTracks().forEach((t) => t.stop());
    s.screen?.stop();
    if (this.session === s) this.session = null;
  }

  private close(s: Session, note: string) {
    if (this.session !== s) return;
    this.release(s);
    this.note = note;
    this.changed();
  }
}

const CallContext = createContext<Calls | null>(null);

/** Принимает и показывает звонки на всех вкладках кабинета */
export function CallProvider({
  userId,
  isTeacher,
  children,
}: {
  userId: string;
  isTeacher: boolean;
  children: ReactNode;
}) {
  const [, setVersion] = useState(0);
  const calls = useMemo(
    () => new Calls(userId, isTeacher, () => setVersion((v) => v + 1)),
    [userId, isTeacher]
  );

  useEffect(() => calls.listen(), [calls]);

  // Занят: звонит сам или разговаривает. Входящий без ответа не считается
  usePresenceHeartbeat(
    userId,
    calls.device,
    () => calls.session !== null && calls.session.phase !== "incoming"
  );

  return (
    <CallContext.Provider value={calls}>
      {children}
      <CallScreen calls={calls} />
    </CallContext.Provider>
  );
}

/** Проверка «идёт ли свой звонок», чтобы сигналы не мешали уроку */
export function useCallCheck() {
  const calls = useContext(CallContext);
  return () => {
    const session = calls?.session;
    return Boolean(session) && session?.phase !== "incoming";
  };
}

/** Кнопка видеозвонка в шапке личного чата */
export function CallButton({
  studentId,
  peerId,
  name,
}: {
  studentId: string;
  peerId: string;
  name: string;
}) {
  const calls = useContext(CallContext);
  if (!calls) return null;

  return (
    <button
      type="button"
      style={styles.button}
      aria-label="Видеозвонок"
      title="Видеозвонок"
      onClick={() => calls.start(studentId, { id: peerId, name })}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M3 7.5A1.5 1.5 0 014.5 6h9A1.5 1.5 0 0115 7.5v9a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 013 16.5zM15 10.5l6-3.5v10l-6-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

// Телефон разрешает звук только после нажатия на странице
let sound: AudioContext | undefined;
const unlockSound = () => {
  try {
    sound ??= new AudioContext();
    sound.resume().catch(() => {});
  } catch {
    // Без звука вызов всё равно виден на экране
  }
};

const ring = () => {
  // До первого нажатия на странице браузер не даст ни звука, ни вибрации
  if (!sound) return;
  (
    navigator as Navigator & { vibrate?: (time: number) => boolean }
  ).vibrate?.(300);
  if (sound.state !== "running") return;
  for (const start of [0, 0.35]) {
    const tone = sound.createOscillator();
    const volume = sound.createGain();
    tone.frequency.value = 740;
    volume.gain.value = 0.12;
    tone.connect(volume).connect(sound.destination);
    tone.start(sound.currentTime + start);
    tone.stop(sound.currentTime + start + 0.25);
  }
};

type DragHandlers = Pick<
  VideoHTMLAttributes<HTMLVideoElement>,
  "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel"
>;

function Video({
  stream,
  muted = false,
  style,
  label,
  onBlocked,
  videoRef,
  onClick,
  drag,
}: {
  onClick?: (event: MouseEvent<HTMLVideoElement>) => void;
  drag?: DragHandlers;
  stream?: MediaStream;
  muted?: boolean;
  style: CSSProperties;
  label: string;
  onBlocked?: () => void;
  videoRef?: { current: HTMLVideoElement | null };
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = muted;
    if (video.srcObject === (stream ?? null)) return;
    video.srcObject = stream ?? null;
    if (stream) {
      video.play().catch((error) => {
        if (error.name === "NotAllowedError") onBlocked?.();
      });
    }
  }, [stream, muted, onBlocked]);

  return (
    <video
      ref={(element: HTMLVideoElement | null) => {
        ref.current = element;
        if (videoRef) videoRef.current = element;
      }}
      style={style}
      onClick={onClick}
      {...drag}
      aria-label={label}
      autoPlay
      playsInline
      muted={muted}
    />
  );
}

const duration = (since: number) => {
  const total = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  return (
    (hours ? hours + ":" : "") +
    two(Math.floor(total / 60) % 60) +
    ":" +
    two(total % 60)
  );
};

function CallScreen({ calls }: { calls: Calls }) {
  const s = calls.session;
  const [small, setSmall] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // Мессенджер: свои и чужие окна меняются местами по нажатию на маленькое окно
  const [swapped, setSwapped] = useState(false);
  // Кнопки скрываются во время разговора; нажатие на экран показывает их
  const [shown, setShown] = useState(true);
  const [tick, setTick] = useState(0);
  const [ratio, setRatio] = useState(0);
  // Положение маленького окна: null — исходный угол, иначе где его оставили
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    id: number;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);
  const [, setSecond] = useState(0);
  const remoteRef = useRef<HTMLVideoElement | null>(null);
  const block = useRef(() => setBlocked(true)).current;

  useEffect(() => {
    document.addEventListener("pointerdown", unlockSound);
    return () => document.removeEventListener("pointerdown", unlockSound);
  }, []);

  useEffect(() => {
    setSmall(false);
    setBlocked(false);
    setSwapped(false);
    setShown(true);
    setPipPos(null);
  }, [s?.id]);

  // После поворота экрана окно возвращается в угол, чтобы не уйти за край
  useEffect(() => {
    const reset = () => setPipPos(null);
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);

  const ringing = s?.phase === "incoming";
  useEffect(() => {
    if (!ringing) return;
    ring();
    const timer = window.setInterval(ring, 1800);
    return () => window.clearInterval(timer);
  }, [ringing]);

  const active = s?.phase === "active";
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setSecond((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!active || !shown) return;
    const timer = window.setTimeout(() => setShown(false), 4000);
    return () => window.clearTimeout(timer);
  }, [active, shown, tick]);

  // Пропорции видео собеседника: решают, заполнять экран или вписывать
  useEffect(() => {
    const video = remoteRef.current;
    if (!video) return;
    const update = () =>
      setRatio(video.videoHeight ? video.videoWidth / video.videoHeight : 0);
    video.addEventListener("resize", update);
    video.addEventListener("loadedmetadata", update);
    update();
    return () => {
      video.removeEventListener("resize", update);
      video.removeEventListener("loadedmetadata", update);
    };
  }, [s?.id, active]);

  if (!s) {
    if (!calls.note) return null;
    return (
      <div style={styles.shade}>
        <div style={styles.card} role="alertdialog" aria-label="Видеозвонок">
          <p style={{ margin: "0 0 16px" }}>{calls.note}</p>
          <button
            type="button"
            style={styles.control}
            onClick={() => calls.clearNote()}
          >
            Закрыть
          </button>
        </div>
      </div>
    );
  }

  const status = {
    starting: "Разрешите доступ к камере и микрофону…",
    outgoing: "Вызываем…",
    incoming: "Входящий видеозвонок",
    connecting: "Соединяем…",
    active: s.unstable ? "Связь пропала, восстанавливаем…" : "",
  }[s.phase];
  const talking = s.phase === "connecting" || s.phase === "active";
  // У собеседника без камеры видеодорожка так и остаётся пустой
  const hasPicture =
    active && Boolean(s.remote?.getVideoTracks().some((t) => !t.muted));
  const preview = s.screen ? undefined : s.local;
  const showPreview = Boolean(preview?.getVideoTracks().length) && s.camera;
  const mini = small && talking;
  const visible = mini || !active || shown;
  const swap = swapped && hasPicture && showPreview && !mini;
  // Картинка заполняет экран; если пропорции сильно отличаются
  // (например, показ экрана), вписываем целиком, чтобы ничего не обрезалось
  const screenRatio = window.innerWidth / Math.max(1, window.innerHeight);
  const fit: CSSProperties["objectFit"] =
    ratio && Math.abs(Math.log(ratio / screenRatio)) < 0.45
      ? "cover"
      : "contain";
  const mirror = s.facing === "user" ? "scaleX(-1)" : undefined;
  // Маленькое окно можно перетащить в любое место; короткое нажатие
  // меняет окна местами
  const drag: DragHandlers = {
    onPointerDown: (e) => {
      e.stopPropagation();
      const box = e.currentTarget.getBoundingClientRect();
      dragRef.current = {
        id: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        ox: box.left,
        oy: box.top,
        moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      const d = dragRef.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 8) return;
      d.moved = true;
      const maxX = window.innerWidth - e.currentTarget.offsetWidth;
      const maxY = window.innerHeight - e.currentTarget.offsetHeight;
      setPipPos({
        x: Math.min(Math.max(0, d.ox + dx), Math.max(0, maxX)),
        y: Math.min(Math.max(0, d.oy + dy), Math.max(0, maxY)),
      });
      setTick((n) => n + 1);
    },
    onPointerUp: (e) => {
      const d = dragRef.current;
      dragRef.current = null;
      e.stopPropagation();
      if (d && !d.moved && hasPicture) {
        setSwapped((v) => !v);
        setTick((n) => n + 1);
      }
    },
    onPointerCancel: () => {
      dragRef.current = null;
    },
  };
  const stopClick = (event: MouseEvent<HTMLVideoElement>) =>
    event.stopPropagation();
  const pipStyle: CSSProperties = pipPos
    ? { ...styles.pip, top: pipPos.y, left: pipPos.x, right: "auto" }
    : styles.pip;

  return (
    <div
      style={mini ? styles.mini : styles.screen}
      role="dialog"
      aria-label="Видеозвонок"
    >
      <div
        style={mini ? styles.miniStage : styles.stage}
        onClick={() => {
          if (active && !mini) setShown((v) => !v);
        }}
      >
        <Video
          stream={s.remote}
          label="Видео собеседника"
          videoRef={remoteRef}
          onBlocked={block}
          onClick={swap ? stopClick : undefined}
          drag={swap ? drag : undefined}
          style={
            swap
              ? { ...pipStyle, cursor: "grab" }
              : { ...styles.remote, objectFit: fit, opacity: hasPicture ? 1 : 0 }
          }
        />

        {(!hasPicture || status) && (
          <div style={styles.center}>
            {!mini && !hasPicture && (
              <Avatar
                userId={s.peer.id}
                name={s.peer.name}
                fallback={calls.isTeacher ? "" : teacherSitePhoto()}
                size={96}
              />
            )}
            {!mini && <strong style={styles.name}>{s.peer.name}</strong>}
            <span role="status">{status}</span>
          </div>
        )}

        {showPreview && (
          <Video
            stream={preview}
            muted
            label="Ваше видео"
            onClick={mini || swap ? undefined : stopClick}
            drag={mini || swap ? undefined : drag}
            style={
              swap
                ? { ...styles.remote, objectFit: "cover", transform: mirror }
                : {
                    ...pipStyle,
                    cursor: "grab",
                    display: mini ? "none" : "block",
                    // Передняя камера показывается как зеркало
                    transform: mirror,
                  }
            }
          />
        )}

        {!mini && active && (
          <div
            style={{
              ...styles.top,
              opacity: visible ? 1 : 0,
              pointerEvents: "none",
            }}
          >
            {s.peer.name} · {duration(s.connectedAt)}
            {s.stats && (
              <div style={styles.traffic}>
                {pathLabel(describePath(s.stats, s.peerPath))} ·{" "}
                {formatBytes(totalBytes(s))}
              </div>
            )}
          </div>
        )}
      </div>

      {((s.warning && !mini) || blocked) && (
        <div style={mini ? styles.miniNotices : styles.notices}>
          {s.warning && !mini && <p style={styles.warning}>{s.warning}</p>}
          {blocked && (
            <button
              type="button"
              style={styles.sound}
              onClick={() => {
                remoteRef.current?.play().catch(() => {});
                setBlocked(false);
              }}
            >
              Включить звук
            </button>
          )}
        </div>
      )}

      {mini ? (
        <div style={styles.miniControls}>
          <button
            type="button"
            style={styles.control}
            onClick={() => setSmall(false)}
          >
            Развернуть
          </button>
          <button type="button" style={styles.red} onClick={() => calls.end()}>
            Завершить
          </button>
        </div>
      ) : (
        <div
          style={{
            ...styles.overlay,
            opacity: visible ? 1 : 0,
            pointerEvents: visible ? "auto" : "none",
          }}
          onClickCapture={() => setTick((n) => n + 1)}
        >
        <div style={styles.controls}>
          {talking && (
            <div style={styles.grid}>
              <button
                type="button"
                style={s.mic ? styles.control : styles.off}
                aria-pressed={!s.mic}
                onClick={() => calls.toggleMic()}
              >
                {s.mic ? "Микрофон вкл." : "Микрофон выкл."}
              </button>
              {Boolean(s.local?.getVideoTracks().length) && (
                <button
                  type="button"
                  style={s.camera ? styles.control : styles.off}
                  aria-pressed={!s.camera}
                  onClick={() => calls.toggleCamera()}
                >
                  {s.camera ? "Камера вкл." : "Камера выкл."}
                </button>
              )}
              {s.cameras > 1 && (
                <button
                  type="button"
                  style={styles.control}
                  onClick={() => calls.flip()}
                >
                  Перевернуть
                </button>
              )}
              {"getDisplayMedia" in (navigator.mediaDevices ?? {}) &&
                !/Android|iPhone|iPad/i.test(navigator.userAgent) && (
                  <button
                    type="button"
                    style={s.screen ? styles.off : styles.control}
                    onClick={() => calls.share()}
                  >
                    {s.screen ? "Убрать экран" : "Показать экран"}
                  </button>
                )}
              <button
                type="button"
                style={styles.control}
                onClick={() => setSmall(true)}
              >
                Свернуть
              </button>
            </div>
          )}

          <div style={styles.main}>
            <button
              type="button"
              style={styles.red}
              onClick={() => calls.end()}
            >
              {s.phase === "incoming"
                ? "Отклонить"
                : talking
                  ? "Завершить"
                  : "Отменить"}
            </button>
            {s.phase === "incoming" && (
              <button
                type="button"
                style={styles.green}
                onClick={() => calls.accept()}
              >
                Принять
              </button>
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  );
}

const control: CSSProperties = {
  minHeight: 44,
  padding: "10px 12px",
  fontSize: 14,
  color: "#f3f1ec",
  background: "#2a3342",
  border: "1px solid #465166",
  borderRadius: 10,
};

const big: CSSProperties = {
  ...control,
  flex: 1,
  minHeight: 52,
  fontSize: 17,
  fontWeight: 700,
  border: 0,
};

const base: CSSProperties = {
  position: "fixed",
  zIndex: 200,
  display: "flex",
  flexDirection: "column",
  background: "#0b0f15",
  color: "#f3f1ec",
  fontFamily: "'DM Sans', Arial, sans-serif",
};

const styles = {
  button: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: 38,
    height: 36,
    padding: 0,
    color: "inherit",
    background: "transparent",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  screen: { ...base, top: 0, right: 0, bottom: 0, left: 0 },
  // Маленькое окно: чатом можно пользоваться во время разговора
  mini: {
    ...base,
    top: "calc(64px + env(safe-area-inset-top))",
    right: 8,
    width: 156,
    overflow: "hidden",
    border: "1px solid #465166",
    borderRadius: 12,
    boxShadow: "0 8px 30px rgba(0,0,0,.5)",
  },
  // Видео на весь экран; кнопки лежат поверх и скрываются
  stage: {
    position: "absolute" as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    touchAction: "none" as const,
  },
  overlay: {
    position: "absolute" as const,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 5,
    paddingTop: 48,
    background: "linear-gradient(transparent, rgba(0,0,0,.75))",
    transition: "opacity .25s",
  },
  notices: {
    position: "absolute" as const,
    top: "calc(56px + env(safe-area-inset-top))",
    left: 12,
    maxWidth: "52%",
    zIndex: 6,
  },
  miniNotices: { padding: "0 6px 6px" },
  miniStage: { position: "relative" as const, height: 190 },
  remote: {
    position: "absolute" as const,
    width: "100%",
    height: "100%",
    objectFit: "contain" as const,
  },
  center: {
    zIndex: 2,
    position: "absolute" as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    display: "flex",
    flexDirection: "column" as const,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 16,
    textAlign: "center" as const,
    textShadow: "0 1px 4px #000",
  },
  name: { fontSize: 24, overflowWrap: "anywhere" as const },
  // Маленькое окно в углу, как в мессенджерах: в 1,5 раза больше прежнего
  pip: {
    position: "absolute" as const,
    top: "max(12px, env(safe-area-inset-top))",
    right: 12,
    zIndex: 7,
    touchAction: "none" as const,
    width: "42%",
    maxWidth: 330,
    maxHeight: "60%",
    objectFit: "cover" as const,
    background: "#000",
    border: "1px solid #465166",
    borderRadius: 14,
    boxShadow: "0 4px 18px rgba(0,0,0,.5)",
  },
  top: {
    position: "absolute" as const,
    top: "max(10px, env(safe-area-inset-top))",
    left: 12,
    zIndex: 4,
    transition: "opacity .25s",
    maxWidth: "calc(58% - 12px)",
    padding: "6px 12px",
    fontSize: 14,
    background: "rgba(0,0,0,.55)",
    borderRadius: 14,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  traffic: { fontSize: 11, opacity: 0.75 },
  warning: { margin: 0, padding: "6px 12px", textAlign: "center" as const },
  controls: {
    width: "100%",
    maxWidth: 620,
    margin: "0 auto",
    boxSizing: "border-box" as const,
    padding: 12,
    paddingBottom: "max(12px, env(safe-area-inset-bottom))",
  },
  grid: {
    display: "flex",
    flexWrap: "wrap" as const,
    justifyContent: "center",
    gap: 8,
    marginBottom: 10,
  },
  main: { display: "flex", gap: 12 },
  miniControls: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 6,
    padding: 6,
  },
  control,
  off: { ...control, color: "#111720", background: "#f3f1ec" },
  red: { ...big, background: "#c0392b", color: "#fff" },
  green: { ...big, background: "#2e8b57", color: "#fff" },
  sound: { ...control, margin: "6px 12px 0", background: "#2e8b57" },
  shade: {
    position: "fixed" as const,
    zIndex: 200,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    background: "rgba(0,0,0,.65)",
    fontFamily: "'DM Sans', Arial, sans-serif",
  },
  card: {
    maxWidth: 360,
    padding: 22,
    textAlign: "center" as const,
    lineHeight: 1.5,
    color: "#f3f1ec",
    background: "#1a212c",
    border: "1px solid #465166",
    borderRadius: 14,
  },
};
