import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getAdminPolls, getMusicFileUrl, getPollWsUrl } from "../api/ApiPath";
import { isAuthenticated } from "../services/sessionManager";

export type MusicSource = "attendance" | "poll" | null;

interface AttendanceMusic {
  musicUrl: string | null | undefined;
  createdAt: string;
  expiresAt: string;
}

interface PollMusic {
  pollId: string | number;
  musicUrl: string | null | undefined;
}

interface MusicContextType {
  playAttendance: (music: AttendanceMusic) => void;
  playPoll: (music: PollMusic) => void;
  /** Stops the music only. The poll stays open and the code stays valid. */
  stop: () => void;
  /** Calls play() again after the browser blocked autoplay. Must run inside a click. */
  enableSound: () => void;
  isPlaying: boolean;
  source: MusicSource;
  isBlocked: boolean;
  volume: number;
  setVolume: (volume: number) => void;
}

interface StoredAttendance {
  music_url: string;
  expires_at: string;
  /** Server time minus this computer's time, so a wrong local clock does not matter after a refresh. */
  clock_offset_ms: number;
}

const ATTENDANCE_KEY = "kaizen_attendance_music";
const VOLUME_KEY = "kaizen_music_volume";
const DEFAULT_VOLUME = 0.7;
const RECONNECT_DELAY_MS = 3000;

const readStorage = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorage = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is unavailable: the music still works, it just cannot resume after a refresh
  }
};

const readVolume = () => {
  const raw = readStorage(VOLUME_KEY);
  const value = raw === null ? NaN : Number(raw);
  return value >= 0 && value <= 1 ? value : DEFAULT_VOLUME;
};

/** Saved attendance music that is still valid, with the time it has left. */
const readStoredAttendance = () => {
  try {
    const stored: StoredAttendance | null = JSON.parse(readStorage(ATTENDANCE_KEY) || "null");
    if (!stored?.music_url) return null;
    const serverNow = Date.now() + (Number(stored.clock_offset_ms) || 0);
    const remainingMs = new Date(stored.expires_at).getTime() - serverNow;
    return remainingMs > 0 ? { musicUrl: stored.music_url, remainingMs } : null;
  } catch {
    return null;
  }
};

const MusicContext = createContext<MusicContextType | undefined>(undefined);

export const useMusic = (): MusicContextType => {
  const context = useContext(MusicContext);
  if (!context) {
    throw new Error("useMusic must be used within a MusicProvider");
  }
  return context;
};

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [source, setSource] = useState<MusicSource>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [volume, setVolumeState] = useState(readVolume);
  const [isSignedIn, setIsSignedIn] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sourceRef = useRef<MusicSource>(null);
  const volumeRef = useRef(volume);
  const expiryTimerRef = useRef<number | undefined>(undefined);
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const socketRef = useRef<WebSocket | null>(null);
  // Goes up each time the music starts or stops. A late event that holds an older number is ignored.
  const runRef = useRef(0);

  const changeSource = useCallback((next: MusicSource) => {
    sourceRef.current = next;
    setSource(next);
  }, []);

  /** Tears down the audio, both timers and the socket. */
  const release = useCallback(() => {
    runRef.current += 1;
    window.clearTimeout(expiryTimerRef.current);
    window.clearTimeout(reconnectTimerRef.current);

    const socket = socketRef.current;
    socketRef.current = null;
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
    }

    const audio = audioRef.current;
    if (audio) {
      audio.onplaying = null;
      audio.onpause = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }

    changeSource(null);
    setIsPlaying(false);
    setIsBlocked(false);
  }, [changeSource]);

  const stop = useCallback(() => {
    release();
    writeStorage(ATTENDANCE_KEY, null);
  }, [release]);

  const attemptPlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !sourceRef.current) return;
    const run = runRef.current;
    audio.play().then(
      () => {
        if (runRef.current === run) setIsBlocked(false);
      },
      (err: unknown) => {
        if (runRef.current !== run) return;
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError") {
          setIsBlocked(true);
        } else if (name !== "AbortError") {
          console.error("Background music could not be played:", err);
          release();
        }
      }
    );
  }, [release]);

  /** Starts looping a file and returns the run number that identifies it. */
  const startAudio = useCallback(
    (nextSource: "attendance" | "poll", musicUrl: string) => {
      release();
      const run = runRef.current;
      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.loop = true;
      audio.volume = volumeRef.current;
      audio.onplaying = () => setIsPlaying(true);
      audio.onpause = () => setIsPlaying(false);
      audio.onerror = () => {
        if (runRef.current !== run) return;
        console.error("Background music failed to load:", audio.error?.message || audio.src);
        release();
      };
      audio.src = getMusicFileUrl(musicUrl);
      changeSource(nextSource);
      attemptPlay();
      return run;
    },
    [attemptPlay, changeSource, release]
  );

  const startAttendance = useCallback(
    (musicUrl: string, durationMs: number) => {
      const run = startAudio("attendance", musicUrl);
      expiryTimerRef.current = window.setTimeout(() => {
        if (runRef.current === run) stop();
      }, durationMs);
    },
    [startAudio, stop]
  );

  const playAttendance = useCallback(
    ({ musicUrl, createdAt, expiresAt }: AttendanceMusic) => {
      if (!musicUrl) {
        // The new code has no music: end the old code's music, leave poll music alone
        if (sourceRef.current !== "poll") stop();
        return;
      }
      const createdMs = new Date(createdAt).getTime();
      const durationMs = new Date(expiresAt).getTime() - createdMs;
      if (!(durationMs > 0)) {
        console.error("Attendance music not started, invalid times:", createdAt, expiresAt);
        return;
      }
      const stored: StoredAttendance = {
        music_url: musicUrl,
        expires_at: expiresAt,
        clock_offset_ms: createdMs - Date.now(),
      };
      writeStorage(ATTENDANCE_KEY, JSON.stringify(stored));
      startAttendance(musicUrl, durationMs);
    },
    [startAttendance, stop]
  );

  const playPoll = useCallback(
    ({ pollId, musicUrl }: PollMusic) => {
      if (!musicUrl) {
        // The new live poll has no music: end the old poll's music, leave attendance music alone
        if (sourceRef.current !== "attendance") stop();
        return;
      }
      writeStorage(ATTENDANCE_KEY, null);
      const run = startAudio("poll", musicUrl);
      const isCurrent = () => runRef.current === run;

      const scheduleReconnect = () => {
        reconnectTimerRef.current = window.setTimeout(async () => {
          try {
            const polls = await getAdminPolls();
            if (!isCurrent()) return;
            const isLive = polls.some((p) => String(p.id) === String(pollId) && p.is_active === true);
            if (isLive) connect();
            else stop();
          } catch {
            // getAdminPolls already logged the error
            if (isCurrent()) scheduleReconnect();
          }
        }, RECONNECT_DELAY_MS);
      };

      const connect = () => {
        const socket = new WebSocket(getPollWsUrl(pollId));
        socketRef.current = socket;
        socket.onmessage = (event) => {
          if (!isCurrent()) return;
          try {
            const data = JSON.parse(event.data);
            if (data?.type === "poll_deleted" || (data?.type === "poll_update" && data.is_active === false)) {
              stop();
            }
          } catch {
            // ignore non-json messages
          }
        };
        // A failed connection also ends in onclose
        socket.onclose = () => {
          if (!isCurrent()) return;
          socketRef.current = null;
          scheduleReconnect();
        };
      };

      connect();
    },
    [startAudio, stop]
  );

  const setVolume = useCallback((next: number) => {
    const value = Math.min(1, Math.max(0, next));
    volumeRef.current = value;
    if (audioRef.current) audioRef.current.volume = value;
    setVolumeState(value);
    writeStorage(VOLUME_KEY, String(value));
  }, []);

  // Follow the admin session, so public pages never play music
  useEffect(() => {
    const syncSession = () => setIsSignedIn(isAuthenticated());
    syncSession();
    window.addEventListener("ignito_session_change", syncSession);
    window.addEventListener("storage", syncSession);
    return () => {
      window.removeEventListener("ignito_session_change", syncSession);
      window.removeEventListener("storage", syncSession);
    };
  }, []);

  // Resume after a page refresh or sign in; clean up on sign out and unmount
  useEffect(() => {
    if (!isSignedIn) return;
    let isCancelled = false;

    const stored = readStoredAttendance();
    if (stored) {
      startAttendance(stored.musicUrl, stored.remainingMs);
    } else {
      writeStorage(ATTENDANCE_KEY, null);
      const run = runRef.current;
      getAdminPolls()
        .then((polls) => {
          // Skip when the admin started other music while this request was running
          if (isCancelled || runRef.current !== run) return;
          const livePoll = polls.find((p) => p.is_active === true);
          if (livePoll) playPoll({ pollId: livePoll.id, musicUrl: livePoll.music_url });
        })
        .catch(() => {
          // getAdminPolls already logged the error
        });
    }

    return () => {
      isCancelled = true;
      release();
    };
  }, [isSignedIn, playPoll, release, startAttendance]);

  const value = useMemo(
    () => ({
      playAttendance,
      playPoll,
      stop,
      enableSound: attemptPlay,
      isPlaying,
      source,
      isBlocked,
      volume,
      setVolume,
    }),
    [playAttendance, playPoll, stop, attemptPlay, isPlaying, source, isBlocked, volume, setVolume]
  );

  return <MusicContext.Provider value={value}>{children}</MusicContext.Provider>;
};
