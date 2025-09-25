import type { RequestHandler } from "express";
import {
  adminExists,
  db,
  findUserByEmail,
  hashPassword,
  newId,
  publicUser,
} from "../store";
import { signToken } from "../auth";
import { UserModel } from "../db";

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
    // Pre-checks: DB first, then in-memory
    try {
      if (UserModel && (UserModel as any).findOne) {
        const existingAdmin = await (UserModel as any).findOne({ role: "admin" }).lean();
        if (existingAdmin)
          return res.status(400).json({ error: "Admin already exists" });
        const existingEmail = await (UserModel as any).findOne({ email }).lean();
        if (existingEmail)
          return res.status(400).json({ error: "Email already in use" });
      }
    } catch (err) {
      console.error("adminSetup DB pre-check error:", err);
    }

    // Fallback to in-memory checks
    if (adminExists()) return res.status(400).json({ error: "Admin already exists" });
    if (findUserByEmail(email)) return res.status(400).json({ error: "Email already in use" });

    // Try to create in MongoDB if available
    try {
      if (UserModel && (UserModel as any).create) {
        const newIdVal = newId("user");
        const created = await (UserModel as any).create({
          _id: newIdVal,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "admin",
          inbox: [],
          inboxMeta: {},
        });
        const id = (created as any)._id?.toString() || newIdVal;
        const token = signToken({ uid: id, ts: Date.now() });
        // set HttpOnly cookie
        res.cookie("auth_token", token, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: 1000 * 60 * 60 * 24 * 30,
        });
        return res.json({ token, user: publicUser({
          id,
          name,
          email,
          passwordHash: hashPassword(password),
          role: "admin",
          inbox: [],
        } as any) });
      }
    } catch (err) {
      console.error("Mongo create admin error:", err);
    }

    // Fallback: in-memory
    const id = newId("user");
    const user = {
      id,
      name,
      email,
      passwordHash: hashPassword(password),
      role: "admin" as const,
      inbox: [] as any,
    };
    db.users.set(id, user);
    const token = signToken({ uid: id, ts: Date.now() });
    res.cookie("auth_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    res.json({ token, user: publicUser(user) });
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
      // Try MongoDB lookup first
      if (UserModel && (UserModel as any).findOne) {
        const doc = await (UserModel as any).findOne({ email }).lean();
        if (doc && (doc as any).passwordHash === hashPassword(password)) {
          const id = (doc as any)._id?.toString() || newId("user");
          const token = signToken({ uid: id, ts: Date.now() });
          res.cookie("auth_token", token, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            maxAge: 1000 * 60 * 60 * 24 * 30,
          });
          return res.json({ token, user: publicUser({
            id,
            name: (doc as any).name,
            email: (doc as any).email,
            passwordHash: (doc as any).passwordHash,
            role: (doc as any).role || "member",
            inbox: (doc as any).inbox || [],
          } as any) });
        }
      }
    } catch (err) {
      console.error("Mongo login error:", err);
    }

    // Fallback: in-memory
    const u = findUserByEmail(email);
    if (!u || u.passwordHash !== hashPassword(password))
      return res.status(401).json({ error: "Invalid credentials" });
    const token = signToken({ uid: u.id, ts: Date.now() });
    // Also set HttpOnly cookie for in-memory fallback so subsequent requests include the auth cookie
    res.cookie("auth_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    res.json({ token, user: publicUser(u) });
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
  // persist into in-memory DB
  (async () => {
    try {
      if (UserModel && (UserModel as any).findByIdAndUpdate) {
        await (UserModel as any).findByIdAndUpdate(user.id, {
          name: user.name,
          ...(user.passwordHash ? { passwordHash: user.passwordHash } : {}),
          ...(user.avatar ? { avatar: user.avatar } : {}),
        });
      }
    } catch (err) {
      console.error("updateProfile DB error:", err);
    }

    const stored = db.users.get(user.id);
    if (stored) {
      stored.name = user.name;
      if (user.passwordHash) stored.passwordHash = user.passwordHash;
      if (user.avatar) stored.avatar = user.avatar;
      db.users.set(user.id, stored);
    }
    res.json({ user: publicUser(user) });
  })().catch((err) => {
    console.error("updateProfile unexpected error:", err);
    res.status(500).json({ error: "Internal error" });
  });
};
