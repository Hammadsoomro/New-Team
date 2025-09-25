// Register process-level warning handler early to control deprecation log noise in serverless logs
import "./warning";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { handleDemo } from "./routes/demo";
import { authMiddleware } from "./auth";
import { adminSetup, login, me, updateProfile } from "./routes/auth";
import { listTeam, createMember, deleteMember } from "./routes/team";
import {
  createJob,
  listJobs,
  getJob,
  cancelJob,
  listQueues,
} from "./routes/distributor";
import {
  getInbox,
  clearInbox,
  getInboxMeta,
  updateInboxMeta,
  markInboxRead,
} from "./routes/inbox";
import {
  listConversations,
  createConversation,
  getConversation,
  sendMessage,
  markConversationRead,
} from "./routes/chat";
import { connectDB, prisma } from "./db";

export function createServer() {
  const app = express();

  // Connect to DB (async)
  connectDB().catch((err) => console.error("DB connect error", err));

  // Middleware
  // Allow credentials so HttpOnly cookie auth works between client and server
  app.use(
    cors({
      origin: (origin, cb) => cb(null, true),
      credentials: true,
    }),
  );

  // Standard body parsing
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Normalize request body for serverless environments where the body
  // may be provided as a raw JSON string or under different fields.
  app.use((req: any, _res, next) => {
    try {
      // If body is a string (raw JSON), try to parse it
      if (typeof req.body === "string" && req.body.trim()) {
        try {
          req.body = JSON.parse(req.body);
        } catch (e) {
          // Not plain JSON — try base64 decode (some serverless adapters base64 encode body)
          try {
            const decoded = Buffer.from(req.body, "base64").toString("utf8");
            try {
              req.body = JSON.parse(decoded);
            } catch (e2) {
              // keep original string if still not JSON
              console.warn(
                "request body parse failed after base64 decode, keeping raw string",
              );
            }
          } catch (e3) {
            console.warn(
              "request body JSON.parse failed and base64 decode failed",
            );
          }
        }
      }

      // Some wrappers may put the original event body on req.rawBody or req._body or req.event.body
      if (
        !req.body ||
        (typeof req.body === "object" && Object.keys(req.body).length === 0)
      ) {
        const candidates = [req.rawBody, req._body, req.event?.body, req.body];
        for (const c of candidates) {
          if (typeof c === "string" && c.trim()) {
            try {
              req.body = JSON.parse(c);
              break;
            } catch (_) {
              try {
                const d = Buffer.from(c, "base64").toString("utf8");
                req.body = JSON.parse(d);
                break;
              } catch (_) {
                // continue
              }
            }
          }
        }
      }
    } catch (err) {
      console.error("body normalization error:", err);
    }
    next();
  });

  app.use(authMiddleware);

  // Example API routes
  app.get("/api/ping", (_req, res) => {
    const ping = process.env.PING_MESSAGE ?? "ping";
    res.json({ message: ping });
  });

  app.get("/api/demo", handleDemo);

  // Health endpoint
  app.get("/api/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return res.json({ ok: true, dbState: 1 });
    } catch {
      return res.json({ ok: true, dbState: 0 });
    }
  });

  // Auth
  app.post("/api/auth/admin-setup", adminSetup);
  app.post("/api/auth/login", login);
  app.get("/api/auth/me", me);
  app.post("/api/auth/update", updateProfile);

  // Team management (admin)
  app.get("/api/team", listTeam);
  app.post("/api/team", createMember);
  app.delete("/api/team/:id", deleteMember);

  // Distributor jobs (admin)
  app.post("/api/distribute", createJob);
  app.get("/api/jobs", listJobs);
  app.get("/api/jobs/history", listQueues);
  app.get("/api/jobs/:id", getJob);
  app.post("/api/jobs/:id/cancel", cancelJob);

  // Sales tracker
  // Dynamically import the sales routes so the ESM build can register them
  import("./routes/sales")
    .then((m) => {
      app.get("/api/sales", m.listSales);
      app.post("/api/sales/update", m.updateSales);
    })
    .catch((err) => {
      console.error("Failed to load sales routes:", err);
      app.get("/api/sales", (_req, res) =>
        res.status(500).json({ error: "Sales route not available" }),
      );
      app.post("/api/sales/update", (_req, res) =>
        res.status(500).json({ error: "Sales route not available" }),
      );
    });

  // Inbox (member or admin)
  app.get("/api/inbox", getInbox);
  app.post("/api/inbox/clear", clearInbox);
  app.get("/api/inbox/meta", getInboxMeta);
  app.post("/api/inbox/meta", updateInboxMeta);
  app.post("/api/inbox/mark-read", markInboxRead);

  // Chat endpoints
  app.get("/api/chat", listConversations);
  app.post("/api/chat", createConversation);
  app.get("/api/chat/:id", getConversation);
  app.post("/api/chat/send", sendMessage);
  app.post("/api/chat/mark-read", markConversationRead);

  return app;
}
