"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SquadOption {
  id: string;
  name: string;
  /** Short secondary label, e.g. "Public pool". */
  note?: string;
}

/**
 * Squad selector styled like the rest of the app (the native select renders the OS menu).
 * A listbox popover with type-to-filter, arrow-key navigation, Enter to choose and Escape to
 * close; clicking outside closes it.
 */
export function SquadPicker({
  options,
  value,
  onChange,
  disabled,
}: {
  options: SquadOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = options.find((o) => o.id === value);
  const shown = useMemo(
    () => options.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase())),
    [options, query],
  );

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
    requestAnimationFrame(() => search.current?.focus());
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, options, value]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(shown.length - 1);
    } else if (e.key === "Enter" && shown[active]) {
      e.preventDefault();
      choose(shown[active].id);
    }
  };

  return (
    <div className="squad-picker" ref={root}>
      <button
        type="button"
        className="squad-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Selected squad: ${current?.name ?? "none"}`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="squad-picker-value">{current?.name ?? "Choose a squad"}</span>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <div className="squad-picker-panel" onKeyDown={onKey}>
          {options.length > 6 && (
            <input
              ref={search}
              type="search"
              className="squad-picker-search"
              placeholder="Find a squad…"
              aria-label="Find a squad"
              aria-controls={listId}
              aria-activedescendant={shown[active] ? `${listId}-${shown[active].id}` : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
            />
          )}
          <ul ref={list} id={listId} role="listbox" aria-label="Squads" tabIndex={-1}>
            {shown.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${o.id}`}
                data-index={i}
                role="option"
                aria-selected={o.id === value}
                className={i === active ? "is-active" : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o.id)}
              >
                <span className="squad-picker-initial" aria-hidden="true">
                  {o.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="squad-picker-name">
                  {o.name}
                  {o.note && <small>{o.note}</small>}
                </span>
                {o.id === value && (
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                )}
              </li>
            ))}
            {shown.length === 0 && <li className="squad-picker-empty">No squad matches “{query}”.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
