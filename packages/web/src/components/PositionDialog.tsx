"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Centered modal for one position's details. A fixed overlay rather than a native modal
 * <dialog>, so transaction toasts (z-index above it) stay visible while selling or claiming.
 * Escape, the close button and a click on the backdrop close it; focus moves to the close
 * button on open and returns to the opener on close. The body scrolls, the header stays.
 */
export function PositionDialog({
  title,
  eyebrow,
  status,
  onClose,
  children,
}: {
  title: string;
  eyebrow: string;
  status: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // Latest onClose without re-running the open/close effect on every parent render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      opener?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="pd-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="position-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`${eyebrow} ${title}`}
      >
        <header className="pd-head">
          <div>
            <span className="mini-label">{eyebrow}</span>
            <h3 className="num">{title}</h3>
          </div>
          <span className={`state state-${status.toLowerCase()}`}>
            {status}
          </span>
          <button
            ref={closeRef}
            type="button"
            className="pd-close"
            aria-label="Close details"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="pd-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
