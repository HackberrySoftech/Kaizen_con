import { formatSpeakerFullName } from "./MultiSelectSpeakers";
import type { SpeakerOption } from "./MultiSelectSpeakers";

interface SpeakerRankListProps {
  speakers: SpeakerOption[];
  /** Selected speaker ids in display order: position 0 is rank 1. */
  selectedIds: number[];
  onChange: (ids: number[]) => void;
}

/** Sets the display rank of the selected speakers. Moving one renumbers the rest, so ranks stay 1..n. */
export default function SpeakerRankList({ speakers, selectedIds, onChange }: SpeakerRankListProps) {
  if (selectedIds.length === 0) return null;

  const move = (from: number, to: number) => {
    const next = [...selectedIds];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const arrowClass =
    "p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-[#AA2D7B] hover:bg-[#AA2D7B]/10 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer";

  return (
    <div>
      <p className="text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300">Speaker Rank</p>
      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-1.5">
        Rank 1 is shown first. Pick a rank or use the arrows to reorder.
      </p>
      <ol className="border border-gray-200 dark:border-gray-700 rounded-xl divide-y divide-gray-100 dark:divide-gray-700 bg-white dark:bg-gray-800 shadow-2xs">
        {selectedIds.map((id, index) => {
          const speaker = speakers.find((s) => Number(s.id) === Number(id));
          const name = speaker ? formatSpeakerFullName(speaker) : `Speaker #${id}`;
          return (
            <li key={id} className="flex items-center gap-3 px-3 py-2">
              <select
                value={index}
                onChange={(e) => move(index, Number(e.target.value))}
                aria-label={`Rank of ${name}`}
                className="w-16 shrink-0 px-2 py-1.5 text-xs sm:text-sm font-semibold text-[#AA2D7B] dark:text-[#f0c3df] border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 focus:outline-none focus:border-[#AA2D7B] focus:ring-2 focus:ring-[#AA2D7B]/20 cursor-pointer"
              >
                {selectedIds.map((_, i) => (
                  <option key={i} value={i}>
                    {i + 1}
                  </option>
                ))}
              </select>
              <span className="flex-1 min-w-0 text-xs sm:text-sm font-medium text-gray-900 dark:text-gray-100 break-words">
                {name}
              </span>
              <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400 tabular-nums">ID {id}</span>
              <span className="flex shrink-0">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                  aria-label={`Move ${name} up`}
                  className={arrowClass}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={index === selectedIds.length - 1}
                  onClick={() => move(index, index + 1)}
                  aria-label={`Move ${name} down`}
                  className={arrowClass}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
