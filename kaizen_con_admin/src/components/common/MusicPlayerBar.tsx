import { useMusic } from "../../context/MusicContext";

/** Small fixed bar shown while session code or poll music is active. */
export default function MusicPlayerBar() {
  const { source, isPlaying, isBlocked, volume, setVolume, enableSound, stop } = useMusic();

  if (!source) return null;

  return (
    <div
      role="region"
      aria-label="Background music"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[999998] flex items-center gap-3 max-w-[calc(100%-2rem)] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2.5 shadow-2xl text-xs print:hidden"
    >
      <span
        className={`w-2 h-2 rounded-full shrink-0 ${isPlaying ? "bg-emerald-500 animate-pulse" : "bg-gray-400"}`}
      />
      <span className="font-semibold text-gray-800 dark:text-gray-100 whitespace-nowrap">
        {source === "attendance" ? "Session code music" : "Poll music"}
      </span>
      {isBlocked && (
        <button
          type="button"
          onClick={enableSound}
          className="px-3 py-1.5 rounded-lg bg-[#AA2D7B] hover:bg-[#8e2466] text-white font-semibold whitespace-nowrap transition cursor-pointer"
        >
          Enable sound
        </button>
      )}
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onChange={(e) => setVolume(Number(e.target.value))}
        aria-label="Music volume"
        className="w-20 sm:w-28 min-w-0 accent-[#AA2D7B] cursor-pointer"
      />
      <button
        type="button"
        onClick={stop}
        title="Stops the music only"
        className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold transition cursor-pointer"
      >
        Stop
      </button>
    </div>
  );
}
