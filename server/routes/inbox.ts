import type { RequestHandler } from "express";
import { AuthedRequest, requireUser } from "../auth";
import { prisma } from "../db";

export const getInbox: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  (async () => {
    try {
      const doc = await prisma.user.findUnique({
        where: { id: areq.user!.id },
      });
      const raw: any[] = ((doc as any)?.inbox as any[]) || [];
      const inbox = (raw || []).map((m: any) => ({
        ...(m || {}),
        id: m?.id || m?._id,
      }));
      return res.json({ inbox });
    } catch (err) {
      console.error("getInbox DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      await prisma.user.update({
        where: { id: areq.user!.id },
        data: { inbox: [] },
      });
      return res.json({ ok: true });
    } catch (err) {
      console.error("clearInbox DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      const doc = await prisma.user.findUnique({
        where: { id: areq.user!.id },
      });
      return res.json({ meta: (doc as any)?.inboxMeta || {} });
    } catch (err) {
      console.error("getInboxMeta DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      await prisma.user.update({
        where: { id: areq.user!.id },
        data: { inboxMeta: meta as any },
      });
      return res.json({ ok: true });
    } catch (err) {
      console.error("updateInboxMeta DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      const doc = await prisma.user.findUnique({
        where: { id: areq.user!.id },
      });
      let inbox: any[] = ((doc as any)?.inbox as any[]) || [];
      if (!messageIds) {
        inbox.forEach((m: any) => {
          if (!m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
        });
      } else if (Array.isArray(messageIds)) {
        inbox.forEach((m: any) => {
          const mid = m?.id || m?._id;
          if (messageIds.includes(mid) && !m.readBy.includes(areq.user!.id))
            m.readBy.push(areq.user!.id);
        });
      }
      inbox = inbox.map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
      await prisma.user.update({
        where: { id: areq.user!.id },
        data: { inbox: inbox as any },
      });
      return res.json({ ok: true });
    } catch (err) {
      console.error("markInboxRead DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("markInboxRead unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
