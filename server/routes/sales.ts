import type { RequestHandler } from "express";
import { AuthedRequest, requireUser } from "../auth";
import { db, newId } from "../store";
import { UserModel, SalesModel } from "../db";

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
    // Read sales from SalesModel (if available) and enrich with user info
    if (SalesModel && (SalesModel as any).find) {
      const docs = await (SalesModel as any).find().lean();
      // Build a map userId -> sales doc
      const map = new Map<string, any>();
      for (const d of docs || []) map.set(d.userId, d);
      // Get users to combine name/email
      const users = await (UserModel as any).find().lean();
      const sales = (users || []).map((u: any) => {
        const userId = u._id?.toString() || u.id;
        const doc = map.get(userId);
        const counts = doc ? doc.counts : emptyCounts();
        const history = doc ? doc.history || [] : [];
        const today = history.filter((h: any) => h.ts > Date.now() - 24 * 60 * 60 * 1000).length;
        const week = history.filter((h: any) => h.ts > Date.now() - 7 * 24 * 60 * 60 * 1000).length;
        const month = history.filter((h: any) => h.ts > Date.now() - 30 * 24 * 60 * 60 * 1000).length;
        const total = history.length;
        return { userId, name: u.name, counts, today, week, month, total };
      });
      return res.json({ sales });
    }
  } catch (err) {
    console.error("listSales DB error:", err);
  }

  // Fallback to in-memory user list
  const sales = Array.from(db.users.values()).map(u => {
    const s = salesStore.get(u.id);
    const counts = s ? s.counts : emptyCounts();
    const today = s ? s.history.filter(h => h.ts > Date.now() - 24*60*60*1000).length : 0;
    const week = s ? s.history.filter(h => h.ts > Date.now() - 7*24*60*60*1000).length : 0;
    const month = s ? s.history.filter(h => h.ts > Date.now() - 30*24*60*60*1000).length : 0;
    const total = s ? s.history.length : 0;
    return { userId: u.id, name: u.name, counts, today, week, month, total };
  });
  res.json({ sales });
};

export const updateSales: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const { userId, counts } = req.body || {};
  if (!userId) return res.status(400).json({ error: "Missing userId" });
  const current = salesStore.get(userId) || { counts: emptyCounts(), history: [] };
  if (counts && typeof counts === "object") {
    for (const k of Object.keys(counts)) {
      if (k in current.counts) {
        // set numeric value
        const val = Number((counts as any)[k]);
        if (!Number.isNaN(val)) (current.counts as any)[k] = val;
      }
    }
  }
  // record a single history entry per update (admin convenience)
  const tier = Object.keys(current.counts)[0] as any;
  const entry = { ts: Date.now(), tier, qty: 1 };
  current.history.push(entry);
  // Persist to MongoDB if available
  try {
    if (SalesModel && (SalesModel as any).updateOne) {
      // Upsert counts and push history
      const update: any = { $set: {} as any, $push: { history: entry } };
      for (const k of Object.keys(current.counts)) (update.$set as any)[`counts.${k}`] = (current.counts as any)[k];
      await (SalesModel as any).updateOne({ userId }, update, { upsert: true }).exec();
      return res.json({ ok: true, userId });
    }
  } catch (err) {
    console.error("Failed to persist sales to DB:", err);
  }
  // Fallback to in-memory
  salesStore.set(userId, current);
  res.json({ ok: true, userId });
};
