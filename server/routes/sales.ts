import type { RequestHandler } from "express";
import { AuthedRequest, requireUser } from "../auth";
import { prisma } from "../db";

type SalesCounts = {
  silver: number;
  gold: number;
  platinium: number;
  diamond: number;
  ruby: number;
  sapphire: number;
};

function emptyCounts(): SalesCounts {
  return { silver: 0, gold: 0, platinium: 0, diamond: 0, ruby: 0, sapphire: 0 };
}

// In-memory sales store: map userId -> { counts, history (timestamps per sale) }
const salesStore = new Map<
  string,
  { counts: SalesCounts; history: { ts: number; tier: keyof SalesCounts }[] }
>();

export const listSales: RequestHandler = async (req, res) => {
  if (!requireUser(req as AuthedRequest, res)) return;
  try {
    const docs = await prisma.sales.findMany();
    const users = await prisma.user.findMany();
    const map = new Map<string, any>();
    for (const d of docs || []) map.set(d.userId, d);
    const sales = (users || []).map((u: any) => {
      const doc = map.get(u.id);
      const counts = doc ? (doc.counts as any) : emptyCounts();
      const history: any[] = doc ? ((doc.history as any[]) || []) : [];
      const today = history.filter((h: any) => h.ts > Date.now() - 24 * 60 * 60 * 1000).length;
      const week = history.filter((h: any) => h.ts > Date.now() - 7 * 24 * 60 * 60 * 1000).length;
      const month = history.filter((h: any) => h.ts > Date.now() - 30 * 24 * 60 * 60 * 1000).length;
      const total = history.length;
      return { userId: u.id, name: u.name, counts, today, week, month, total };
    });
    return res.json({ sales });
  } catch (err) {
    console.error("listSales DB error:", err);
    res.status(500).json({ error: "Internal error" });
  }
};

export const updateSales: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const { userId, counts } = req.body || {};
  if (!userId) return res.status(400).json({ error: "Missing userId" });
  let currentCounts: SalesCounts = emptyCounts();
  let history: any[] = [];
  try {
    const existing = await prisma.sales.findUnique({ where: { userId } });
    if (existing) {
      currentCounts = { ...currentCounts, ...(existing.counts as any) } as SalesCounts;
      history = ((existing.history as any[]) || []).slice();
    }
    if (counts && typeof counts === "object") {
      for (const k of Object.keys(counts)) {
        if (k in currentCounts) {
          const val = Number((counts as any)[k]);
          if (!Number.isNaN(val)) (currentCounts as any)[k] = val;
        }
      }
    }
    const tier = Object.keys(currentCounts)[0] as any;
    const entry = { ts: Date.now(), tier, qty: 1 };
    history.push(entry);
    await prisma.sales.upsert({
      where: { userId },
      create: { userId, counts: currentCounts as any, history: history as any },
      update: { counts: currentCounts as any, history: history as any },
    });
    return res.json({ ok: true, userId });
  } catch (err) {
    console.error("Failed to persist sales to DB:", err);
    res.status(500).json({ error: "Internal error" });
  }
};
