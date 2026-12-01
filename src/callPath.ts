// Как идёт звонок (напрямую или через TURN) и сколько данных передано

/** Идёт ли это устройство через TURN и через чей */
export type PeerPath = { relay: boolean; provider: string };

export type PathStats = PeerPath & {
  /** Собеседник виден как адрес TURN */
  remoteRelay: boolean;
  /** Передано и получено по каждой паре адресов, в байтах */
  pairs: Map<string, number>;
};

export const PROVIDERS = ["Свой сервер", "ExpressTURN", "Metered"];

export const providerName = (url: string) =>
  url.includes("191.44.62.231") || url.includes("185.147.127.121")
    ? "Свой сервер"
    : url.includes("expressturn")
    ? "ExpressTURN"
    : url.includes("metered")
      ? "Metered"
      : "";

/**
 * Разбирает статистику браузера. relayUrls: адреса TURN, запомненные при
 * соединении, на случай если в статистике их нет. null: пока неизвестно
 */
export const readStats = (
  report: RTCStatsReport,
  relayUrls: Map<string, string>
): PathStats | null => {
  const all: any[] = [];
  report.forEach((item) => all.push(item));
  const transport = all.find(
    (r) => r.type === "transport" && r.selectedCandidatePairId
  );
  // В Firefox нет первой записи, выбранная пара отмечена сама
  const pair = transport
    ? report.get(transport.selectedCandidatePairId)
    : all.find(
        (r) =>
          r.type === "candidate-pair" &&
          (r.selected || (r.nominated && r.state === "succeeded"))
      );
  if (!pair) return null;
  const local = report.get(pair.localCandidateId);
  const remote = report.get(pair.remoteCandidateId);
  const relay = local?.candidateType === "relay";
  const remoteRelay = remote?.candidateType === "relay";
  if (!relay && !remoteRelay && !(local && remote)) return null;

  const url: string = relay
    ? local.url ||
      relayUrls.get(`${local.address ?? local.ip}:${local.port}`) ||
      ""
    : "";
  return {
    relay,
    remoteRelay,
    provider: providerName(url),
    pairs: new Map(
      all
        .filter((r) => r.type === "candidate-pair")
        .map((r) => [
          r.id as string,
          (r.bytesSent ?? 0) + (r.bytesReceived ?? 0),
        ])
    ),
  };
};

export type Path = { route: "direct" | "relay"; providers: string };

/** Общий итог: TURN с любой стороны означает разговор через TURN */
export const describePath = (mine: PathStats, peer?: PeerPath): Path => {
  const relay = mine.relay || mine.remoteRelay || Boolean(peer?.relay);
  const names = [
    mine.relay ? mine.provider : "",
    peer?.relay ? peer.provider : "",
  ].filter(Boolean);
  return {
    route: relay ? "relay" : "direct",
    providers: Array.from(new Set(names)).sort().join(" + "),
  };
};

export const pathLabel = ({ route, providers }: Path) =>
  route === "direct"
    ? "Напрямую"
    : providers
      ? "TURN " + providers
      : "Через TURN";

export const formatBytes = (bytes: number) => {
  const mb = bytes / 1e6;
  const show = (value: number, digits: number) =>
    value.toLocaleString("ru-RU", { maximumFractionDigits: digits });
  if (mb >= 1000) return show(mb / 1000, 2) + " ГБ";
  return show(mb, mb < 10 ? 1 : 0) + " МБ";
};
