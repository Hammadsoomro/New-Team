import type { RequestHandler } from "express";
import { db, newId } from "../store";
import { AuthedRequest, requireUser } from "../auth";
import { ConversationModel, MessageModel, UserModel } from "../db";

export const listConversations: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const userId = areq.user!.id;
  (async () => {
    try {
      if (ConversationModel && (ConversationModel as any).find) {
        const docs = await (ConversationModel as any)
          .find({ participantIds: userId })
          .lean();
        const conversations = (docs || []).map((c: any) => {
          const msgs = c.messages || [];
          const lastRaw = msgs[msgs.length - 1];
          const last = lastRaw ? { ...(lastRaw as any), id: (lastRaw as any).id || (lastRaw as any)._id } : undefined;
          const unreadCount = msgs.filter((m: any) => !m.readBy.includes(userId)).length;
          return {
            id: c._id?.toString() || c.id,
            name: c.name,
            participantIds: c.participantIds,
            isGroup: c.isGroup,
            lastMessage: last,
            unreadCount,
          };
        });
        return res.json({ conversations });
      }
    } catch (err) {
      console.error("listConversations DB error:", err);
    }
    const conversations = Array.from(db.conversations.values())
      .filter((c) => c.participantIds.includes(userId))
      .map((c) => {
        const last = c.messages[c.messages.length - 1];
        const unreadCount = c.messages.filter((m) => !m.readBy.includes(userId)).length;
        return {
          id: c.id,
          name: c.name,
          participantIds: c.participantIds,
          isGroup: c.isGroup,
          lastMessage: last,
          unreadCount,
        };
      });
    res.json({ conversations });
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
    const [a, b] = all;
    for (const c of db.conversations.values()) {
      if (
        !c.isGroup &&
        c.participantIds.length === 2 &&
        c.participantIds.includes(a) &&
        c.participantIds.includes(b)
      ) {
        return res.json({
          conversation: {
            id: c.id,
            name: c.name,
            participantIds: c.participantIds,
            isGroup: c.isGroup,
          },
        });
      }
    }
  }

  const id = newId("conv");
  const conv = {
    id,
    name: name || undefined,
    participantIds: all,
    isGroup: !!isGroup,
    messages: [],
  };
  try {
    if (ConversationModel && (ConversationModel as any).create) {
      await (ConversationModel as any).create({
        _id: id,
        name: conv.name,
        participantIds: conv.participantIds,
        isGroup: conv.isGroup,
        messages: [],
      });
      return res.json({ conversation: { id: conv.id, name: conv.name, participantIds: conv.participantIds, isGroup: conv.isGroup } });
    }
  } catch (err) {
    console.error("createConversation DB error:", err);
  }
  db.conversations.set(id, conv);
  res.json({ conversation: { id: conv.id, name: conv.name, participantIds: conv.participantIds, isGroup: conv.isGroup } });
};

export const getConversation: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res)) return;
  const { id } = req.params;
  (async () => {
    try {
      if (ConversationModel && (ConversationModel as any).findById) {
        const doc = await (ConversationModel as any).findById(id).lean();
        if (!doc || !(doc.participantIds || []).includes(areq.user!.id))
          return res.status(404).json({ error: "Not found" });
  // Ensure each message has `id` set
  const msgs = (doc.messages || []).map((m: any) => ({ ...(m || {}), id: m?.id || m?._id }));
  return res.json({ messages: msgs });
      }
    } catch (err) {
      console.error("getConversation DB error:", err);
    }
    const conv = id ? db.conversations.get(id) : undefined;
    if (!conv || !conv.participantIds.includes(areq.user!.id))
      return res.status(404).json({ error: "Not found" });
    res.json({ messages: conv.messages });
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
  const conv = db.conversations.get(conversationId);
  if (!conv || !conv.participantIds.includes(areq.user!.id))
    return res.status(404).json({ error: "Not found" });
  const msgId = newId("msg");
  const msg = {
    _id: msgId,
    id: msgId,
    text,
    fromId: areq.user!.id,
    ts: Date.now(),
    readBy: [areq.user!.id],
    conversationId,
  } as any;
  try {
    if (MessageModel && (MessageModel as any).create) {
      await (MessageModel as any).create({
        _id: msgId,
        text: msg.text,
        fromId: msg.fromId,
        ts: msg.ts,
        readBy: msg.readBy,
        conversationId: msg.conversationId,
      });
    }
  } catch (err) {
    console.error("store message DB error:", err);
  }

  // Persist to conversation (DB or in-memory)
  try {
    if (ConversationModel && (ConversationModel as any).findByIdAndUpdate) {
      await (ConversationModel as any).findByIdAndUpdate(conversationId, { $push: { messages: msg } }).exec();
    } else {
      conv.messages.push(msg);
    }
  } catch (err) {
    console.error("append message to conversation error:", err);
    conv.messages.push(msg);
  }

  // Push to inbox of other participants
  for (const pid of conv.participantIds) {
    if (pid === areq.user!.id) continue;
    try {
      if (UserModel && (UserModel as any).findByIdAndUpdate) {
        await (UserModel as any).findByIdAndUpdate(pid, { $push: { inbox: msg } }).exec();
      } else {
        const u = db.users.get(pid);
        if (u) u.inbox.push(msg);
      }
    } catch (err) {
      console.error("push inbox for participant error:", err);
      const u = db.users.get(pid);
      if (u) u.inbox.push(msg);
    }
  }
  db.messages.set(msgId, msg);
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
      if (ConversationModel && (ConversationModel as any).findById) {
        const doc = await (ConversationModel as any).findById(conversationId).lean();
        if (!doc) return res.status(404).json({ error: "Not found" });
        const msgs = doc.messages || [];
        for (const m of msgs) {
          if (!m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
        }
        await (ConversationModel as any).findByIdAndUpdate(conversationId, { $set: { messages: msgs } }).exec();
        return res.json({ ok: true });
      }
    } catch (err) {
      console.error("markConversationRead DB error:", err);
    }
    const conv = db.conversations.get(conversationId);
    if (!conv) return res.status(404).json({ error: "Not found" });
    for (const m of conv.messages) {
      if (!m.readBy.includes(areq.user!.id)) m.readBy.push(areq.user!.id);
    }
    res.json({ ok: true });
  })().catch((err) => {
    console.error("markConversationRead unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
