import type { RequestHandler } from "express";
import { hashPassword, newId, publicUser } from "../store";
import { signToken } from "../auth";
import { prisma } from "../db";

export const adminSetup: RequestHandler = (req, res) => {
  // Ensure we can handle raw string or Buffer bodies (some serverless runtimes pass raw JSON
  // strings or base64 buffers). Normalize into a proper object if possible.
  try {
    const raw = req.body as any;
    if (raw && Buffer.isBuffer(raw)) {
      const s = raw.toString("utf8");
      try {
        req.body = JSON.parse(s);
      } catch (e) {
        // Some adapters base64-encode bodies; try decoding as base64
        try {
          const decoded = Buffer.from(s, "base64").toString("utf8");
          req.body = JSON.parse(decoded);
        } catch (e2) {
          console.error("adminSetup: failed to parse Buffer body", e2);
        }
      }
    } else if (typeof raw === "string" && raw.trim()) {
      try {
        req.body = JSON.parse(raw);
      } catch (e) {
        console.error("adminSetup: failed to parse raw req.body as JSON", e);
      }
    }
  } catch (e) {
    console.error("adminSetup: error normalizing req.body", e);
  }

  const { name, email, password } = (req.body || {}) as any;
  // Log incoming request for debugging in deployed functions
  console.log("adminSetup headers:", req.headers);
  console.log("adminSetup body:", req.body);
  if (!name || !email || !password)
    return res.status(400).json({ error: "Missing fields" });

  (async () => {
    try {
      const existingAdmin = await prisma.user.findFirst({
        where: { role: "admin" },
      });
      if (existingAdmin)
        return res.status(400).json({ error: "Admin already exists" });
      const existingEmail = await prisma.user.findUnique({ where: { email } });
      if (existingEmail)
        return res.status(400).json({ error: "Email already in use" });

      const id = newId("user");
      const created = await prisma.user.create({
        data: {
          id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "admin",
          inbox: [],
          inboxMeta: {},
        },
      });
      const token = signToken({ uid: created.id, ts: Date.now() });
      res.cookie("auth_token", token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 1000 * 60 * 60 * 24 * 30,
      });
      return res.json({
        token,
        user: publicUser({
          id: created.id,
          name: created.name,
          email: created.email,
          passwordHash: created.passwordHash,
          role: "admin",
          inbox: [],
        } as any),
      });
    } catch (err) {
      console.error("Neon create admin error:", err);
      return res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("adminSetup unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const login: RequestHandler = (req, res) => {
  // Normalize raw string or Buffer body if necessary (see adminSetup above)
  try {
    const raw = req.body as any;
    if (raw && Buffer.isBuffer(raw)) {
      const s = raw.toString("utf8");
      try {
        req.body = JSON.parse(s);
      } catch (e) {
        try {
          const decoded = Buffer.from(s, "base64").toString("utf8");
          req.body = JSON.parse(decoded);
        } catch (e2) {
          console.error("login: failed to parse Buffer body", e2);
        }
      }
    } else if (typeof raw === "string" && raw.trim()) {
      try {
        req.body = JSON.parse(raw);
      } catch (e) {
        console.error("login: failed to parse raw req.body as JSON", e);
      }
    }
  } catch (e) {
    console.error("login: error normalizing req.body", e);
  }

  const { email, password } = (req.body || {}) as any;
  console.log("login headers:", req.headers);
  console.log("login body:", req.body);
  if (!email || !password)
    return res.status(400).json({ error: "Missing fields" });
  (async () => {
    try {
      const doc = await prisma.user.findUnique({ where: { email } });
      if (doc && doc.passwordHash === hashPassword(password)) {
        const token = signToken({ uid: doc.id, ts: Date.now() });
        res.cookie("auth_token", token, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: 1000 * 60 * 60 * 24 * 30,
        });
        return res.json({
          token,
          user: publicUser({
            id: doc.id,
            name: doc.name,
            email: doc.email,
            passwordHash: doc.passwordHash,
            role: doc.role as any,
            inbox: (doc.inbox as any) || [],
          } as any),
        });
      }
      return res.status(401).json({ error: "Invalid credentials" });
    } catch (err) {
      console.error("Neon login error:", err);
      return res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("login unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};

export const me: RequestHandler = (req, res) => {
  // This route will be wrapped with auth middleware to add req.user if present
  // If no user, return 401
  const anyReq = req as any;
  const u = anyReq.user;
  if (!u) return res.status(401).json({ error: "Unauthorized" });
  res.json({ user: publicUser(u) });
};

export const updateProfile: RequestHandler = (req, res) => {
  const areq = req as any;
  if (!areq.user) return res.status(401).json({ error: "Unauthorized" });
  const { name, password, avatarBase64 } = req.body || {};
  const user = areq.user as any;
  if (typeof name === "string" && name.trim()) user.name = name.trim();
  if (typeof password === "string" && password.trim())
    user.passwordHash = hashPassword(password);
  if (typeof avatarBase64 === "string" && avatarBase64.trim())
    user.avatar = avatarBase64;
  (async () => {
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          name: user.name,
          ...(user.passwordHash ? { passwordHash: user.passwordHash } : {}),
          ...(user.avatar ? { avatar: user.avatar } : {}),
        },
      });
      res.json({ user: publicUser(user) });
    } catch (err) {
      console.error("updateProfile DB error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  })().catch((err) => {
    console.error("updateProfile unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
