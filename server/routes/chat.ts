import type { RequestHandler } from "express";
import { newId } from "../store";
import { AuthedRequest, requireUser } from "../auth";
import { prisma } from "../db";

export const listConversations: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const userId = areq.user!.id;
  (async () => {
    try {
      const docs = await prisma.conversation.findMany({
        where: { participantIds: { has: userId } },
      });
      const conversations = (docs || []).map((c: any) => {
        const msgs = ((c as any).messages as any[]) || [];
        const lastRaw = msgs[msgs.length - 1];
        const last = lastRaw
          ? {
              ...(lastRaw as any),
              id: (lastRaw as any).id || (lastRaw as any)._id,
            }
          : undefined;
        const unreadCount = msgs.filter(
          (m: any) => !m.readBy.includes(userId),
        ).length;
        return {
          id: c.id,
          name: c.name,
          participantIds: c.participantIds,
          isGroup: c.isGroup,
          lastMessage: last,
          unreadCount,
        };
      });
      return res.json({ conversations });
    } catch (err) {
      console.error("listConversations DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("listConversations unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const createConversation: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { participantIds, isGroup, name } = req.body || {};
  const provided = Array.isArray(participantIds) ? participantIds : [];
  const all = Array.from(new Set([areq.user!.id, ...provided]));
  if (all.length === 0)
    return res.status(400).json({ error: "Invalid participants" });

  // If this is a 1-on-1, check for existing conversation between the two participants and reuse it
  if (!isGroup && all.length === 2) {
    try {
      const docs = await prisma.conversation.findMany({
        where: { participantIds: { hasEvery: all }, isGroup: false },
      });
      if (docs.length) {
        const c = docs[0];
        return res.json({
          conversation: {
            id: c.id,
            name: c.name,
            participantIds: c.participantIds,
            isGroup: c.isGroup,
          },
        });
      }
    } catch {}
  }

  const id = newId("conv");
  try {
    await prisma.conversation.create({
      data: {
        id,
        name: name || undefined,
        participantIds: all,
        isGroup: !!isGroup,
        messages: [] as any,
      },
    });
    return res.json({
      conversation: {
        id,
        name: name || undefined,
        participantIds: all,
        isGroup: !!isGroup,
      },
    });
  } catch (err) {
    console.error("createConversation DB error:", err);
    return res.status(500).json({ error: "Internal error" });
  }
};

export const getConversation: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { id } = req.params;
  (async () => {
    try {
      const doc = await prisma.conversation.findUnique({ where: { id } });
      if (!doc || !(doc.participantIds || []).includes(areq.user!.id))
        return res.status(404).json({ error: "Not found" });
      const msgs = (((doc as any).messages as any[]) || []).map((m: any) => ({
        ...(m || {}),
        id: m?.id || m?._id,
      }));
      return res.json({ messages: msgs });
    } catch (err) {
      console.error("getConversation DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("getConversation unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const sendMessage: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { conversationId, text } = req.body || {};
  if (!conversationId || typeof text !== "string")
    return res.status(400).json({ error: "Invalid" });
  const doc = await prisma.conversation.findUnique({
    where: { id: conversationId },
  });
  if (!doc || !doc.participantIds.includes(areq.user!.id))
    return res.status(404).json({ error: "Not found" });
  const msgId = newId("msg");
  const msg: any = {
    _id: msgId,
    id: msgId,
    text,
    fromId: areq.user!.id,
    ts: Date.now(),
    readBy: [areq.user!.id],
    conversationId,
  };
  try {
    const current: any[] = (((doc as any).messages as any[]) || []).slice();
    current.push(msg);
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { messages: current as any },
    });
  } catch (err) {
    console.error("append message to conversation error:", err);
    return res.status(500).json({ error: "Internal error" });
  }

  // Push to inbox of other participants
  for (const pid of doc.participantIds) {
    if (pid === areq.user!.id) continue;
    try {
      const u = await prisma.user.findUnique({ where: { id: pid } });
      const inbox = ((u as any)?.inbox as any[]) || [];
      inbox.push(msg);
      await prisma.user.update({
        where: { id: pid },
        data: { inbox: inbox as any },
      });
    } catch (err) {
      console.error("push inbox for participant error:", err);
    }
  }
  res.json({ message: msg });
};

export const markConversationRead: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { conversationId } = req.body || {};
  if (!conversationId)
    return res.status(400).json({ error: "Missing conversationId" });
  (async () => {
    try {
      const doc = await prisma.conversation.findUnique({
        where: { id: conversationId },
      });
      if (!doc) return res.status(404).json({ error: "Not found" });
      const msgs: any[] = (((doc as any).messages as any[]) || []).slice();
      for (const m of msgs) {
        if (!m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
      }
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { messages: msgs as any },
      });
      return res.json({ ok: true });
    } catch (err) {
      console.error("markConversationRead DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("markConversationRead unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
