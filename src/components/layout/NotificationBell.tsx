"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { BellIcon } from "@/components/ui/Icons";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { formatNotificationTime } from "@/lib/notifications/format";
import styles from "./NotificationBell.module.css";

const POLL_INTERVAL_MS = 60_000;

const notificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  href: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

const feedSchema = z.object({
  ok: z.literal(true),
  data: z.object({
    items: z.array(notificationSchema),
    unreadCount: z.number().int().nonnegative(),
  }),
});

type NotificationItem = z.infer<typeof notificationSchema>;

interface NotificationBellProps {
  csrfToken: string;
}

/**
 * FR-100/FR-101 in-app notifications. The feed is scoped to the signed-in
 * user and active workspace on the server.
 */
export function NotificationBell({ csrfToken }: NotificationBellProps) {
  const router = useRouter();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const loadFeed = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const response = await fetch("/api/notifications", {
        signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Notifications request failed with ${response.status}`);
      }
      const payload: unknown = await response.json();
      const parsed = feedSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error("Notification feed shape was not recognized.");
      }
      setItems(parsed.data.data.items);
      setUnreadCount(parsed.data.data.unreadCount);
      setError(null);
      setNow(Date.now());
    } catch {
      if (signal?.aborted) {
        return;
      }
      setError("Notifications could not be loaded.");
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadFeed(controller.signal);
    const interval = window.setInterval(() => {
      void loadFeed();
    }, POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [loadFeed]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleFocusIn(event: FocusEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function post(path: string): Promise<boolean> {
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: {
          accept: "application/json",
          [CSRF_HEADER_NAME]: csrfToken,
        },
        cache: "no-store",
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async function handleItemActivate(item: NotificationItem) {
    if (!item.readAt) {
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? { ...entry, readAt: new Date().toISOString() }
            : entry
        )
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      const ok = await post(`/api/notifications/${encodeURIComponent(item.id)}/read`);
      if (!ok) {
        void loadFeed();
      }
    }

    setOpen(false);

    if (item.href && item.href.startsWith("/")) {
      router.push(item.href);
    }
  }

  async function handleMarkAllRead() {
    const previous = items;
    const previousCount = unreadCount;
    const readAt = new Date().toISOString();
    setItems((current) =>
      current.map((entry) => ({ ...entry, readAt: entry.readAt ?? readAt }))
    );
    setUnreadCount(0);

    const ok = await post("/api/notifications/read-all");
    if (!ok) {
      setItems(previous);
      setUnreadCount(previousCount);
      setError("Notifications could not be updated.");
    }
  }

  const label =
    unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : "Notifications, no unread items";

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            void loadFeed();
          }
        }}
      >
        <BellIcon />
        {unreadCount > 0 ? (
          <span className={styles.badge} aria-hidden="true">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={`${panelId}-title`}
          className={styles.panel}
        >
          <div className={styles.header}>
            <p id={`${panelId}-title`} className={styles.title}>
              Notifications
            </p>
            <button
              type="button"
              className={styles.markAll}
              onClick={() => void handleMarkAllRead()}
              disabled={unreadCount === 0}
            >
              Mark all read
            </button>
          </div>

          <div role="status" aria-live="polite" className={styles.status}>
            {loading && items.length === 0
              ? "Loading notifications..."
              : error ?? ""}
          </div>

          {items.length === 0 && !loading ? (
            <p className={styles.empty}>No notifications yet.</p>
          ) : (
            <ul className={styles.list}>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={
                      item.readAt ? styles.item : `${styles.item} ${styles.unread}`
                    }
                    onClick={() => void handleItemActivate(item)}
                  >
                    <span className={styles.itemTitleRow}>
                      <span className={styles.itemTitle}>{item.title}</span>
                      {!item.readAt ? (
                        <span className={styles.unreadDot} aria-label="Unread" />
                      ) : null}
                    </span>
                    {item.body ? (
                      <span className={styles.itemBody}>{item.body}</span>
                    ) : null}
                    <span className={styles.itemTime}>
                      {formatNotificationTime(item.createdAt, now)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
