import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import type { User } from "./store";
import { prisma } from "./db";

const SECRET = process.env.JWT_SECRET || "dev-secret";

export interface AuthTokenPayload {
  uid: string;
  ts: number;
}

export function signToken(payload: AuthTokenPayload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken(
  token: string | undefined,
): AuthTokenPayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto
    .createHmac("sha256", SECRET)
    .update(body)
    .digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
    return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString(),
    ) as AuthTokenPayload;
    return payload;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  user?: User;
}

export function authMiddleware(
  req: AuthedRequest,
  _res: Response,
  next: NextFunction,
) {
  // Make middleware async-friendly: try DB first, fallback to in-memory store
  (async () => {
    // Accept token from Authorization header or cookie 'auth_token'
    const header = req.headers["authorization"] || "";
    let token: string | undefined =
      typeof header === "string" && header.startsWith("Bearer ")
        ? header.slice(7)
        : undefined;

    if (!token) {
      // parse cookie header for auth_token
      const cookieHeader = req.headers["cookie"] || "";
      if (typeof cookieHeader === "string") {
        const cookies = cookieHeader.split(";").map((c) => c.trim());
        for (const c of cookies) {
          const [k, v] = c.split("=");
          if (k === "auth_token") {
            token = decodeURIComponent(v || "");
            break;
          }
        }
      }
    }

    const payload = verifyToken(token);
    if (payload) {
      try {
        const doc = await prisma.user.findUnique({
          where: { id: payload.uid },
        });
        if (doc) {
          const mapped: User = {
            id: doc.id,
            name: doc.name,
            email: doc.email,
            passwordHash: doc.passwordHash,
            role: doc.role as any,
            inbox: (doc.inbox as any) || [],
            avatar: (doc as any).avatar || null,
          };
          (mapped as any).inboxMeta = (doc as any).inboxMeta || {};
          req.user = mapped;
          return next();
        }
      } catch (err) {
        console.error("auth middleware DB lookup error:", err);
      }
    }
    next();
  })().catch((err) => {
    console.error("auth middleware unexpected error:", err);
    next();
  });
}

export function requireUser(
  req: AuthedRequest,
  res: Response,
  role?: "admin" | "member",
) {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  if (role && req.user.role !== role) {
    res.status(403).json({ error: "Forbidden" });
    return false;
  }
  return true;
}
