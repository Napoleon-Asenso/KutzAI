"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./TopbarAvatarMenu.module.css";

interface TopbarAvatarMenuProps {
  imageUrl: string | null;
  initials: string;
  displayName: string;
  availableCredits: number;
}

export function TopbarAvatarMenu({
  imageUrl,
  initials,
  displayName,
  availableCredits,
}: TopbarAvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Open account menu. ${availableCredits} credits available`}
        title={`Signed in as ${displayName}. ${availableCredits} credits available`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.avatarWrap}>
          <span
            className={[styles.avatar, imageUrl ? styles.avatarPhoto : "", styles.avatarOnline]
              .filter(Boolean)
              .join(" ")}
            aria-hidden="true"
            style={imageUrl ? { backgroundImage: `url(${JSON.stringify(imageUrl)})` } : undefined}
          >
            {imageUrl ? null : initials}
          </span>
        </span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Account"
          className={styles.panel}
        >
          <div className={styles.panelHeader}>
            <p className={styles.panelName}>{displayName}</p>
            <p className={styles.panelSub}>Workspace account</p>
          </div>

          <div className={styles.creditBlock}>
            <span className={styles.creditLabel}>Available credits</span>
            <span className={styles.creditValue}>{availableCredits}</span>
          </div>

          <nav aria-label="Account links" className={styles.links}>
            <Link className={styles.link} href="/pricing" onClick={() => setOpen(false)}>
              Pricing
            </Link>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
