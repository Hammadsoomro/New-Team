import type { RequestHandler } from "express";
import { db, hashPassword, newId, publicUser } from "../store";
import { requireUser, AuthedRequest } from "../auth";
import { UserModel } from "../db";

export const listTeam: RequestHandler = (req, res) => {
  if (!requireUser(req as AuthedRequest, res)) return;
  (async () => {
    try {
      if (UserModel && (UserModel as any).find) {
        const docs = await (UserModel as any).find().lean();
        const members = (docs || []).map((d: any) =>
          publicUser({
            id: (d as any)._id?.toString() || d.id,
            name: d.name,
            email: d.email,
            passwordHash: d.passwordHash || "",
            role: d.role || "member",
            inbox: d.inbox || [],
            avatar: d.avatar || null,
          } as any),
        );
        return res.json({ members });
      }
    } catch (err) {
      console.error("listTeam DB error:", err);
    }

    const members = Array.from(db.users.values()).map(publicUser);
    res.json({ members });
  })().catch((err) => {
    console.error("listTeam unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const createMember: RequestHandler = (req, res) => {
  if (!requireUser(req as AuthedRequest, res, "admin")) return;
  const { name, email, password } = req.body || {};
  if (!name || !email || !password)
    return res.status(400).json({ error: "Missing fields" });
  (async () => {
    try {
      // Try MongoDB uniqueness check and create
      if (UserModel && (UserModel as any).findOne) {
        const exists = await (UserModel as any).findOne({ email }).lean();
        if (exists) return res.status(400).json({ error: "Email already in use" });
        const id = newId("user");
        const created = await (UserModel as any).create({
          _id: id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "member",
          inbox: [],
        });
        const member = publicUser({
          id: (created as any)._id?.toString() || id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "member",
          inbox: [],
        } as any);
        return res.json({ member });
      }
    } catch (err) {
      console.error("createMember DB error:", err);
    }

    for (const u of db.users.values())
      if (u.email.toLowerCase() === email.toLowerCase())
        return res.status(400).json({ error: "Email already in use" });
    const id = newId("user");
    const user = {
      id,
      name,
      email,
      passwordHash: hashPassword(password),
      role: "member" as const,
      inbox: [],
    };
    db.users.set(id, user);
    res.json({ member: publicUser(user) });
  })().catch((err) => {
    console.error("createMember unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const deleteMember: RequestHandler = (req, res) => {
  if (!requireUser(req as AuthedRequest, res, "admin")) return;
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: "Missing id" });
  (async () => {
    try {
      if (UserModel && (UserModel as any).findById) {
        const doc = await (UserModel as any).findById(id).lean();
        if (!doc || (doc as any).role !== "member")
          return res.status(404).json({ error: "Not found" });
        await (UserModel as any).deleteOne({ _id: id });
        return res.json({ ok: true });
      }
    } catch (err) {
      console.error("deleteMember DB error:", err);
    }

    const user = db.users.get(id);
    if (!user || user.role !== "member")
      return res.status(404).json({ error: "Not found" });
    db.users.delete(id);
    res.json({ ok: true });
  })().catch((err) => {
    console.error("deleteMember unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
