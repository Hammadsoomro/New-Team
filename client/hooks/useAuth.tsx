import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AuthApi, clearToken, setToken } from "@/lib/api";
import type { PublicUser } from "@shared/api";

interface AuthContextValue {
  user: PublicUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  adminSetup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const u = await AuthApi.me();
        if (mounted) setUser(u);
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    // Request notification permission early
    try {
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "default"
      ) {
        Notification.requestPermission().catch(() => {});
      }
    } catch {}

    return () => {
      mounted = false;
    };
  }, []);

  // Poll inbox for notifications
  useEffect(() => {
    let t: any;
    let lastCount = 0;

    // Create a short loud beep using WebAudio if available
    let playBeep: () => Promise<void> = async () => {};
    try {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        playBeep = async () => {
          try {
            // Short, punchy percussive beep: sawtooth + fast envelope for loudness
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = "sawtooth";
            o.frequency.value = 1000; // higher frequency for perceived loudness
            g.gain.value = 0.0001; // start near-silent
            o.connect(g);
            g.connect(ctx.destination);
            const now = ctx.currentTime;
            g.gain.cancelScheduledValues(now);
            g.gain.setValueAtTime(0.0001, now);
            // quick attack to a relatively high level
            g.gain.exponentialRampToValueAtTime(0.6, now + 0.01);
            // quick decay to a low sustain
            g.gain.exponentialRampToValueAtTime(0.08, now + 0.08);
            // release
            g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
            o.start(now);
            o.stop(now + 0.55);
          } catch {}
        };
      } else {
        // fallback to short Audio data URL (still quiet in some browsers)
        const beepSrc =
          "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABYAZGF0YQAAAAA=";
        const audio = new Audio(beepSrc);
        playBeep = async () => {
          try {
            await audio.play().catch(() => {});
          } catch {}
        };
      }
    } catch {}

    async function poll() {
      try {
        const res = await (await import("@/lib/api")).InboxApi.get();
        const inbox = (res as any).inbox || [];
        // compute unread count
        const unread = inbox.filter(
          (m: any) => !m.readBy.includes((user as any)?.id),
        ).length;
        if (user && typeof lastCount === "number" && unread > lastCount) {
          const delta = unread - lastCount;
          // pick the newest message by timestamp for preview
          const last = inbox
            .slice()
            .sort((a: any, b: any) => new Date(b.ts).getTime() - new Date(a.ts).getTime())[0];
          try {
            const { toast } = await import("sonner");
            toast(`${delta} new message(s)`);
          } catch {}
          try {
            await playBeep();
          } catch {}
          try {
            if (
              typeof Notification !== "undefined" &&
              Notification.permission === "granted"
            ) {
              new Notification("Team-Work", {
                body: last?.text
                  ? last.text.length > 60
                    ? last.text.slice(0, 57) + "..."
                    : last.text
                  : `${delta} new message(s)`,
                tag: "team-work-inbox",
              });
            }
          } catch {}
        }
        lastCount = unread;
      } catch {
        // ignore
      }
    }
    if (user) {
      poll();
      t = setInterval(poll, 2000);
    }
    return () => clearInterval(t);
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      async login(email, password) {
        const res = await AuthApi.login(email, password);
        setToken(res.token);
        setUser(res.user);
      },
      async adminSetup(name, email, password) {
        const res = await AuthApi.adminSetup(name, email, password);
        setToken(res.token);
        setUser(res.user);
      },
      logout() {
        clearToken();
        setUser(null);
      },
      async refresh() {
        const u = await AuthApi.me();
        setUser(u);
      },
    }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
