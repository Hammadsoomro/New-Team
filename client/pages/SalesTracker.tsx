import { useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SalesApi, TeamApi } from "@/lib/api";
import type { SalesForUser } from "@shared/api";
import { useAuth } from "@/hooks/useAuth";

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function SalesTracker() {
  const { user } = useAuth();
  const [sales, setSales] = useState<SalesForUser[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [localCounts, setLocalCounts] = useState<Record<string, any>>({});

  const load = async () => {
    try {
      const res = await SalesApi.list();
      setSales(res.sales || []);
    } catch {
      setSales([]);
    }
  };

  const loadMembers = async () => {
    try {
      const res = await TeamApi.list();
      setMembers(res.members || []);
    } catch {
      setMembers([]);
    }
  };

  useEffect(() => {
    load();
    loadMembers();
  }, []);

  // overall totals across all members
  const overall = sales.reduce(
    (acc, s) => {
      acc.today += s.today || 0;
      acc.week += s.week || 0;
      acc.month += s.month || 0;
      acc.total += s.total || 0;
      return acc;
    },
    { today: 0, week: 0, month: 0, total: 0 },
  );

  const save = async (userId: string) => {
    const input = { userId, counts: localCounts[userId] };
    try {
      await SalesApi.update(input as any);
      setEditing(null);
      await load();
    } catch (e: any) {
      alert(e.message || "Failed to update");
    }
  };

  const tiers = [
    "silver",
    "gold",
    "platinium",
    "diamond",
    "ruby",
    "sapphire",
  ] as const;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">Sales Tracker</h1>
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white/5 p-4 rounded border border-white/10 text-center animate-fade">
          <div className="text-sm text-white/70">Today (All)</div>
          <div className="text-2xl font-extrabold">{overall.today}</div>
        </div>
        <div className="bg-white/5 p-4 rounded border border-white/10 text-center animate-fade delay-75">
          <div className="text-sm text-white/70">This Week (All)</div>
          <div className="text-2xl font-extrabold">{overall.week}</div>
        </div>
        <div className="bg-white/5 p-4 rounded border border-white/10 text-center animate-fade delay-150">
          <div className="text-sm text-white/70">This Month (All)</div>
          <div className="text-2xl font-extrabold">{overall.month}</div>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {sales.map((s) => {
          const member = members.find((m) => m.id === s.userId) || { name: s.name || s.userId, email: "" };
          return (
            <Card
              key={s.userId}
              className="bg-white/5 border-white/10 text-white p-0 overflow-hidden"
            >
              <CardHeader className="p-4 text-center">
                <div className="mx-auto h-20 w-20 rounded-full bg-gradient-to-tr from-primary to-accent grid place-items-center text-2xl font-bold text-white">
                  {(member.name || "?")
                    .split(" ")
                    .map((ss: string) => ss[0])
                    .slice(0, 2)
                    .join("")}
                </div>
                <CardTitle className="mt-3 text-lg">{member.name}</CardTitle>
                <div className="text-white/60 text-sm">{member.email}</div>
              </CardHeader>

              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-white/70">Sales Overview</div>
                    <div className="text-xl font-extrabold">{s.total}</div>
                  </div>
                  <div>
                    {user?.role === "admin" ? (
                      <Button size="sm" variant="ghost" onClick={() => { setEditing(s.userId); setLocalCounts((c) => ({ ...c, [s.userId]: { ...(c[s.userId] || s.counts) } })); }}>
                        Edit
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 space-y-1">
                  {tiers.map((t) => (
                    <div key={t} className="flex items-center justify-between">
                      <div className="capitalize text-sm text-white/80">{capitalize(t)}</div>
                      <div>
                        {editing === s.userId ? (
                          <input
                            type="number"
                            value={(localCounts[s.userId] && localCounts[s.userId][t]) ?? (s.counts as any)[t]}
                            onChange={(e) => setLocalCounts((c) => ({ ...c, [s.userId]: { ...(c[s.userId] || s.counts), [t]: Number(e.target.value) } }))}
                            className="w-24 px-2 py-1 rounded bg-background border border-input text-foreground/90 placeholder:text-muted-foreground"
                          />
                        ) : (
                          <span className="font-mono">{(s.counts as any)[t]}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 text-sm text-white/70">
                  <div>Sales of today: {s.today}</div>
                  <div>Sales of week: {s.week}</div>
                  <div>Sales of month: {s.month}</div>
                  <div className="font-semibold mt-2">Total: {s.total}</div>
                </div>

                {editing === s.userId && (
                  <div className="mt-3 flex gap-2">
                    <Button onClick={() => save(s.userId)}>Save</Button>
                    <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}

        {sales.length === 0 && (
          <p className="text-white/60">No sales data yet.</p>
        )}
      </div>
    </div>
  );
}
