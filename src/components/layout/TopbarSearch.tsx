"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { z } from "zod";
import { SearchIcon } from "@/components/ui/Icons";
import { PROJECT_SEARCH_MIN_LENGTH } from "@/lib/validation/project-search";
import styles from "./TopbarSearch.module.css";

const DEBOUNCE_MS = 250;

const projectSearchItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  sourceType: z.string(),
  status: z.string(),
  sourceAuthor: z.string().nullable(),
  sourcePlatform: z.string().nullable(),
  createdAt: z.string(),
});

const projectSearchResponseSchema = z.object({
  ok: z.literal(true),
  data: z.object({ items: z.array(projectSearchItemSchema) }),
});

type ProjectSearchItem = z.infer<typeof projectSearchItemSchema>;
type SearchState = "idle" | "loading" | "ready" | "error";

function getProjectHref(projectId: string): string {
  return `/dashboard#project-${projectId}`;
}

function getItemMeta(item: ProjectSearchItem): string {
  return [item.sourceType, item.status, item.sourceAuthor]
    .filter((value): value is string => Boolean(value))
    .join(" · ");
}

/**
 * FR-090 project search. Results are workspace scoped on the server; this
 * component only renders what the API returns.
 */
export function TopbarSearch() {
  const router = useRouter();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProjectSearchItem[]>([]);
  const [state, setState] = useState<SearchState>("idle");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const term = query.trim();
  const panelOpen = open && term.length >= PROJECT_SEARCH_MIN_LENGTH;

  useEffect(() => {
    if (term.length < PROJECT_SEARCH_MIN_LENGTH) {
      setState("idle");
      setResults([]);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setState("loading");

    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/projects/search?q=${encodeURIComponent(term)}`,
          {
            signal: controller.signal,
            headers: { accept: "application/json" },
            cache: "no-store",
          }
        );

        if (!response.ok) {
          throw new Error(`Search request failed with ${response.status}`);
        }

        const payload: unknown = await response.json();
        const parsed = projectSearchResponseSchema.safeParse(payload);
        if (!parsed.success) {
          throw new Error("Search response shape was not recognized.");
        }

        setResults(parsed.data.data.items);
        setState("ready");
        setActiveIndex(-1);
      } catch {
        if (controller.signal.aborted) {
          return;
        }
        setResults([]);
        setState("error");
      }
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [term]);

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

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [open]);

  function selectItem(item: ProjectSearchItem) {
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    router.push(getProjectHref(item.id));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) =>
        Math.min(current + 1, results.length - 1)
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, -1));
      return;
    }

    if (event.key === "Enter") {
      const item = results[activeIndex];
      if (item) {
        event.preventDefault();
        selectItem(item);
      }
      return;
    }

    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  function getOptionId(index: number): string {
    return `${listId}-option-${index}`;
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <div className={styles.searchWrap}>
        <SearchIcon />
        <input
          ref={inputRef}
          id="workspace-search"
          type="search"
          role="combobox"
          aria-expanded={panelOpen}
          aria-controls={panelOpen ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            panelOpen && activeIndex >= 0 ? getOptionId(activeIndex) : undefined
          }
          aria-label="Search projects by title, source URL, or author"
          placeholder="Search projects by title, URL, or author..."
          className={styles.input}
          value={query}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />
      </div>

      {panelOpen ? (
        <div className={styles.panel}>
          <div role="status" aria-live="polite" className={styles.status}>
            {state === "loading"
              ? "Searching projects..."
              : state === "error"
                ? "Project search is unavailable. Try again."
                : state === "ready" && results.length === 0
                  ? `No projects match "${term}".`
                  : ""}
          </div>

          {results.length > 0 ? (
            <div
              id={listId}
              role="listbox"
              aria-label="Project search results"
              className={styles.listbox}
            >
              {results.map((item, index) => (
                <button
                  key={item.id}
                  id={getOptionId(index)}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  tabIndex={-1}
                  className={
                    index === activeIndex
                      ? `${styles.option} ${styles.optionActive}`
                      : styles.option
                  }
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectItem(item)}
                >
                  <span className={styles.optionTitle}>{item.title}</span>
                  <span className={styles.optionMeta}>{getItemMeta(item)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
