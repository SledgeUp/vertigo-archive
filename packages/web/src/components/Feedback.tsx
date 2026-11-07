"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
type Message = {
  id: string;
  title: string;
  kind?: "progress" | "success" | "error";
  hash?: string;
};
const Context = createContext<(message: Message) => void>(() => {});
export const useFeedback = () => useContext(Context);
export function Feedback({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dismiss = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setMessages((old) => old.filter((m) => m.id !== id));
  }, []);
  const notify = useCallback(
    (message: Message) => {
      clearTimeout(timers.current.get(message.id));
      setMessages((old) =>
        [...old.filter((m) => m.id !== message.id), message].slice(-4),
      );
      if (message.kind !== "progress")
        timers.current.set(
          message.id,
          setTimeout(
            () => dismiss(message.id),
            message.kind === "error" ? 18000 : 10000,
          ),
        );
    },
    [dismiss],
  );
  useEffect(
    () => () => {
      for (const t of timers.current.values()) clearTimeout(t);
    },
    [],
  );
  return (
    <Context.Provider value={notify}>
      {children}
      <div className="feedback-stack" aria-label="Updates">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`feedback-toast ${m.kind || "success"}`}
            role={m.kind === "error" ? "alert" : "status"}
          >
            <span className="feedback-symbol" aria-hidden="true">
              {m.kind === "progress" ? "◌" : m.kind === "error" ? "!" : "✓"}
            </span>
            <div>
              <p>{m.title}</p>
              {m.hash && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`https://sepolia.etherscan.io/tx/${m.hash}`}
                >
                  View transaction ↗
                </a>
              )}
            </div>
            <button aria-label="Dismiss update" onClick={() => dismiss(m.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
