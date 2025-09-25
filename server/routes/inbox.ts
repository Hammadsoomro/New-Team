import type { RequestHandler } from "express";
import { AuthedRequest, requireUser } from "../auth";
import { UserModel } from "../db";

export const getInbox: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  (async () => {
    try {
      if (UserModel && (UserModel as any).findById) {
        const doc = await (UserModel as any).findById(areq.user!.id).lean();
        const raw = (doc as any).inbox || [];
        // Ensure each message has `id` property (mirror _id when stored by Mongo)
        const inbox = (raw || []).map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
        return res.json({ inbox });
      }
    } catch (err) {
      console.error("getInbox DB error:", err);
    }
    // Fallback: ensure in-memory messages also have `id` field
    const fallback = (areq.user!.inbox || []).map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
    res.json({ inbox: fallback });
  })().catch((err) => {
    console.error("getInbox unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const clearInbox: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  (async () => {
    try {
      if (UserModel && (UserModel as any).findByIdAndUpdate) {
        await (UserModel as any).findByIdAndUpdate(areq.user!.id, { $set: { inbox: [] } }).exec();
        return res.json({ ok: true });
      }
    } catch (err) {
      console.error("clearInbox DB error:", err);
    }
    areq.user!.inbox = [];
    res.json({ ok: true });
  })().catch((err) => {
    console.error("clearInbox unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const getInboxMeta: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  (async () => {
    try {
      if (UserModel && (UserModel as any).findById) {
        const doc = await (UserModel as any).findById(areq.user!.id).lean();
        return res.json({ meta: (doc as any).inboxMeta || {} });
      }
    } catch (err) {
      console.error("getInboxMeta DB error:", err);
    }
    // fallback: if user was from in-memory store
    res.json({ meta: (areq.user as any).inboxMeta || {} });
  })().catch((err) => {
    console.error("getInboxMeta unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const updateInboxMeta: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { meta } = req.body || {};
  if (!meta || typeof meta !== "object")
    return res.status(400).json({ error: "Missing meta" });
  (async () => {
    try {
      if (UserModel && (UserModel as any).findByIdAndUpdate) {
        await (UserModel as any).findByIdAndUpdate(areq.user!.id, { inboxMeta: meta });
        return res.json({ ok: true });
      }
    } catch (err) {
      console.error("updateInboxMeta DB error:", err);
    }
    // fallback: store on in-memory user
    (areq.user as any).inboxMeta = meta;
    res.json({ ok: true });
  })().catch((err) => {
    console.error("updateInboxMeta unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const markInboxRead: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { messageIds } = req.body || {};
  (async () => {
    try {
      if (UserModel && (UserModel as any).findById) {
        const doc = await (UserModel as any).findById(areq.user!.id).lean();
        let inbox = (doc as any).inbox || [];
        if (!messageIds) {
          inbox.forEach((m: any) => {
            if (!m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
          });
        } else if (Array.isArray(messageIds)) {
          inbox.forEach((m: any) => {
            const mid = m?.id || m?._id;
            if (messageIds.includes(mid) && !m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
          });
        }
        // Ensure stored messages have an `id` field for consistent client IDs
        inbox = inbox.map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
        await (UserModel as any).findByIdAndUpdate(areq.user!.id, { $set: { inbox } }).exec();
        return res.json({ ok: true });
      }
    } catch (err) {
      console.error("markInboxRead DB error:", err);
    }
    const user = areq.user!;
    if (!messageIds) {
      user.inbox.forEach((m: any) => {
        if (!m.readBy.includes(user.id)) m.readBy.push(user.id);
      });
    } else if (Array.isArray(messageIds)) {
      user.inbox.forEach((m: any) => {
        const mid = m?.id || m?._id;
        if (messageIds.includes(mid) && !m.readBy.includes(user.id)) m.readBy.push(user.id);
      });
    }
    // Also ensure in-memory store messages have `id`
    user.inbox = user.inbox.map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
    res.json({ ok: true });
  })().catch((err) => {
    console.error("markInboxRead unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
