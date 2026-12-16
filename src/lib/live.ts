import { finite, record, text } from "./shape";

const LIVE = "wss://auctionhouse.tk.gg/api/live";

/** A house that has new prices, with the time of its snapshot. */
export interface NewSnapshot {
  key: string;
  t: number;
}

export interface LiveHandlers {
  opened(): void;
  snapshot(news: NewSnapshot): void;
  /** The connection ended or never opened. It does not come back by itself. */
  closed(): void;
}

/** Opens a connection and returns the function that ends it, after which no handler runs. */
export type ConnectLive = (handlers: LiveHandlers) => () => void;

/** Reads a message from tk.gg's WebSocket. Messages that announce no snapshot give undefined. */
export function parseNews(data: string): NewSnapshot | undefined {
  const message = record(JSON.parse(data));
  return message.type === "snapshot" ? { key: text(message.key), t: finite(message.t) } : undefined;
}

export const connectLive: ConnectLive = ({ opened, snapshot, closed }) => {
  const socket = new WebSocket(LIVE);
  const ended = new AbortController();
  const { signal } = ended;
  socket.addEventListener("open", opened, { signal });
  socket.addEventListener("close", closed, { signal });
  socket.addEventListener(
    "message",
    ({ data }) => {
      try {
        const news = parseNews(data);
        if (news) snapshot(news);
      } catch (e) {
        console.warn("Ignoring a live message from tk.gg", e);
      }
    },
    { signal },
  );
  return () => {
    ended.abort();
    socket.close();
  };
};
