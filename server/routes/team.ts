import type { RequestHandler } from "express";
import { hashPassword, newId, publicUser } from "../store";
import { requireUser, AuthedRequest } from "../auth";
import { prisma } from "../db";

export const listTeam: RequestHandler = (req, res) => {
  if (!requireUser(req as AuthedRequest, res)) return;
  (async () => {
    try {
      const users = await prisma.user.findMany();
      const members = (users || []).map((d: any) =>
        publicUser({
          id: d.id,
          name: d.name,
          email: d.email,
          passwordHash: d.passwordHash || "",
          role: (d.role as any) || "member",
          inbox: (d.inbox as any) || [],
          avatar: (d as any).avatar || null,
        } as any),
      );
      return res.json({ members });
    } catch (err) {
      console.error("listTeam DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      const exists = await prisma.user.findUnique({ where: { email } });
      if (exists)
        return res.status(400).json({ error: "Email already in use" });
      const id = newId("user");
      const created = await prisma.user.create({
        data: {
          id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "member",
          inbox: [],
          inboxMeta: {},
        },
      });
      const member = publicUser({
        id: created.id,
        name: created.name,
        email: created.email,
        passwordHash: created.passwordHash,
        role: "member",
        inbox: [],
      } as any);
      return res.json({ member });
    } catch (err) {
      console.error("createMember DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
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
      const u = await prisma.user.findUnique({ where: { id } });
      if (!u || (u as any).role !== "member")
        return res.status(404).json({ error: "Not found" });
      await prisma.user.delete({ where: { id } });
      return res.json({ ok: true });
    } catch (err) {
      console.error("deleteMember DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("deleteMember unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
