import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export interface ScheduleOption {
  id: number;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  place: string;
  /** Room name only, e.g. "Evidence Hall". */
  hall?: string;
}

interface SchedulePickerProps {
  id?: string;
  schedules: ScheduleOption[];
  /** Selected schedule id, or "" when none is selected. */
  value: string;
  onChange: (id: string) => void;
  loading?: boolean;
  /** Text shown when no session is selected. */
  placeholder?: string;
}

const PANEL_MAX_HEIGHT = 420;
const GAP = 6;
const EDGE = 12;

// "09:00:00" -> "9:00 AM"
const formatTime = (time: string): string => {
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

// "2027-01-01" -> "Fri, 1 Jan" (or "Fri, 1 Jan 2027")
const formatDate = (date: string, withYear = false): string => {
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date || "Date not set";
  return parsed.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
};

const formatTimeRange = (s: ScheduleOption): string =>
  [s.startTime, s.endTime].filter(Boolean).map(formatTime).join(" – ");

/** Searchable session dropdown, grouped by day. Rendered in a portal so modals do not clip it. */
export default function SchedulePicker({
  id = "schedule_picker",
  schedules,
  value,
  onChange,
  loading = false,
  placeholder = "Select a session",
}: SchedulePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = schedules.find((s) => String(s.id) === value);
  const days = useMemo(() => Array.from(new Set(schedules.map((s) => s.date))), [schedules]);

  const filtered = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return schedules.filter((s) => {
      if (day && s.date !== day) return false;
      const text = `${s.title} ${s.place} ${formatTimeRange(s)} ${formatDate(s.date, true)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [schedules, query, day]);

  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const openPanel = () => {
    setQuery("");
    setDay("");
    setActiveIndex(Math.max(0, schedules.findIndex((s) => String(s.id) === value)));
    setOpen(true);
  };

  const select = (s: ScheduleOption) => {
    onChange(String(s.id));
    close();
  };

  // Keep the panel attached to the trigger, opening upwards when there is more room above
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - GAP - EDGE;
      const above = rect.top - GAP - EDGE;
      const openUp = below < 300 && above > below;
      const width = Math.min(Math.max(rect.width, 460), window.innerWidth - EDGE * 2);
      setPanelStyle({
        width,
        left: Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE)),
        maxHeight: Math.min(PANEL_MAX_HEIGHT, openUp ? above : below),
        ...(openUp
          ? { bottom: window.innerHeight - rect.top + GAP }
          : { top: rect.bottom + GAP }),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Keep the highlighted row visible
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, panelStyle.maxHeight]);

  const handleSearchKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIndex]) select(filtered[activeIndex]);
    }
  };

  const chipClass = (isActive: boolean) =>
    `px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
      isActive
        ? "bg-[#AA2D7B] text-white"
        : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-[#AA2D7B]/10 hover:text-[#AA2D7B]"
    }`;

  const listId = `${id}_list`;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : openPanel())}
        className={`w-full flex items-center gap-3 text-left bg-gray-50 dark:bg-gray-800/80 border rounded-xl pl-3 py-2.5 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#AA2D7B]/30 focus:border-[#AA2D7B] ${
          value ? "pr-20" : "pr-10"
        } ${open ? "border-[#AA2D7B] ring-2 ring-[#AA2D7B]/30" : "border-gray-200 dark:border-gray-700"}`}
      >
        <svg className="w-5 h-5 shrink-0 text-[#AA2D7B] dark:text-[#D85A9A]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M8 7V3m8 4V3M4 11h16M6 5h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z" />
        </svg>
        {selected ? (
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-gray-900 dark:text-white break-words">
              {selected.title}
            </span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {[formatDate(selected.date, true), formatTimeRange(selected), selected.place]
                .filter(Boolean)
                .join(" • ")}
            </span>
          </span>
        ) : (
          <span className="text-sm text-gray-500 dark:text-gray-400">
            {value ? `Schedule #${value}` : loading ? "Loading schedules..." : placeholder}
          </span>
        )}
      </button>

      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            close();
          }}
          aria-label="Clear selected session"
          className="absolute right-10 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
      <svg
        className={`absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none transition-transform ${open ? "rotate-180" : ""}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
      </svg>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            style={panelStyle}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              } else if (e.key === "Tab" && e.target instanceof HTMLInputElement && e.shiftKey) {
                e.preventDefault();
                close();
              }
            }}
            className="fixed z-[100000] flex flex-col bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="p-3 space-y-2.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
              <div className="relative">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  autoFocus
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-activedescendant={
                    filtered[activeIndex] ? `${id}_option_${filtered[activeIndex].id}` : undefined
                  }
                  aria-label="Search sessions"
                  autoComplete="off"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search by title, hall or time"
                  className="w-full text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl pl-9 pr-3 py-2 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#AA2D7B]/30 focus:border-[#AA2D7B]"
                />
              </div>
              {days.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {["", ...days].map((d, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={day === d}
                      onClick={() => {
                        setDay(d);
                        setActiveIndex(0);
                      }}
                      className={chipClass(day === d)}
                    >
                      {i === 0 ? "All days" : formatDate(d)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Sessions"
              className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pb-2 scroll-pt-9"
            >
              {filtered.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  {loading
                    ? "Loading schedules..."
                    : schedules.length === 0
                    ? "No schedules found."
                    : "No sessions match your search."}
                </p>
              )}
              {filtered.map((s, index) => {
                const isSelected = String(s.id) === value;
                const startsDay = index === 0 || filtered[index - 1].date !== s.date;
                return (
                  <div key={s.id} role="presentation" className="contents">
                    {startsDay && (
                      <div
                        role="presentation"
                        className="sticky top-0 z-10 px-4 py-2 bg-white dark:bg-gray-900 text-xs font-bold text-[#AA2D7B] dark:text-[#D85A9A]"
                      >
                        {formatDate(s.date, true)}
                      </div>
                    )}
                    <div
                      id={`${id}_option_${s.id}`}
                      data-index={index}
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => select(s)}
                      onMouseMove={() => index !== activeIndex && setActiveIndex(index)}
                      className={`mx-2 px-2.5 py-2 rounded-xl flex items-start gap-3 cursor-pointer ${
                        isSelected
                          ? "bg-[#AA2D7B]/10"
                          : index === activeIndex
                          ? "bg-gray-100 dark:bg-gray-800"
                          : ""
                      } ${isSelected && index === activeIndex ? "ring-1 ring-inset ring-[#AA2D7B]/40" : ""}`}
                    >
                      <span className="w-[4.5rem] shrink-0 text-xs leading-5 tabular-nums">
                        <span className="block font-semibold text-gray-800 dark:text-gray-200">
                          {s.startTime ? formatTime(s.startTime) : "No time"}
                        </span>
                        {s.endTime && (
                          <span className="block text-gray-500 dark:text-gray-400">
                            {formatTime(s.endTime)}
                          </span>
                        )}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm leading-5 font-medium text-gray-900 dark:text-white break-words">
                          {s.title}
                        </span>
                        {s.place && (
                          <span className="block text-xs leading-5 text-gray-500 dark:text-gray-400 truncate">
                            {s.place}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <svg className="w-4 h-4 mt-0.5 shrink-0 text-[#AA2D7B] dark:text-[#D85A9A]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
