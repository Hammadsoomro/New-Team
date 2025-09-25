import type { RequestHandler } from "express";
import { AuthedRequest, requireUser } from "../auth";
import { db, DistributionJob, newId } from "../store";
import { prisma } from "../db";

function computeQueue(ownerJob: DistributionJob) {
  const queue: {
    lineNumber: number;
    line: string;
    userId: string;
    status: "sent" | "pending" | "failed";
    sentAt?: number;
  }[] = [];
  const T = ownerJob.targets.length || 1;
  const L = ownerJob.linesPerTick;
  const round = T * L;
  for (let i = 0; i < ownerJob.textLines.length; i++) {
    const inRound = i % round;
    const targetIdx = Math.floor(inRound / L);
    const userId = ownerJob.targets[targetIdx] || ownerJob.targets[0];
    queue.push({
      lineNumber: i + 1,
      line: ownerJob.textLines[i],
      userId,
      status: "pending",
    });
  }
  return queue;
}

async function persistProgress(job: DistributionJob, beforeIndex: number) {
  try {
    const afterIndex = job.nextIndex;
    const rec = await prisma.job.findUnique({ where: { id: job.id } });
    const queue: any[] = (rec?.queue as any[]) || [];
    for (const e of queue) {
      if (e.lineNumber <= afterIndex) {
        e.status = "sent";
        e.sentAt = e.sentAt || Date.now();
      }
    }
    await prisma.job.update({
      where: { id: job.id },
      data: {
        nextIndex: job.nextIndex,
        status: job.status,
        queue: queue as any,
      },
    });
  } catch {}
}

function startTimer(job: DistributionJob) {
  const tick = async () => {
    if (job.status !== "running") return;
    const linesToSend = job.linesPerTick;
    if (job.nextIndex >= job.textLines.length) {
      job.status = "completed";
      if (job._timer) clearInterval(job._timer as unknown as number);
      job._timer = undefined as any;
      try {
        await prisma.job.update({
          where: { id: job.id },
          data: { status: job.status },
        });
      } catch {}
      return;
    }
    const before = job.nextIndex;
    for (const targetId of job.targets) {
      // Send linesToSend messages to this target
      for (
        let i = 0;
        i < linesToSend && job.nextIndex < job.textLines.length;
        i++
      ) {
        const line = job.textLines[job.nextIndex++];
        const msgId = newId("msg");
        const msg = {
          _id: msgId,
          id: msgId,
          text: line,
          fromId: job.ownerId,
          ts: Date.now(),
          readBy: [] as string[],
          conversationId: undefined,
        } as any;

        // Persist to user's inbox in Neon
        try {
          const u = await prisma.user.findUnique({ where: { id: targetId } });
          const inbox = ((u as any)?.inbox as any[]) || [];
          inbox.push(msg);
          await prisma.user.update({
            where: { id: targetId },
            data: { inbox: inbox as any },
          });
        } catch (err) {
          console.error("Error pushing inbox msg to DB:", err);
        }
      }
    }
    await persistProgress(job, before);
  };
  // Use a clamped interval (minimum 1s) for the timer
  const ms = Math.max(1, job.intervalSec) * 1000;
  job._timer = setInterval(tick, ms);
}

export const createJob: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const { text, intervalSec, linesPerTick, targetIds } = req.body || {};
  const validIntervals = [1, 30, 60, 120, 180, 240, 300];
  const validLines = [1, 3, 5, 7, 10, 12, 15];
  if (typeof text !== "string" || !text.trim())
    return res.status(400).json({ error: "Invalid text" });
  if (!validIntervals.includes(Number(intervalSec)))
    return res.status(400).json({ error: "Invalid interval" });
  if (!validLines.includes(Number(linesPerTick)))
    return res.status(400).json({ error: "Invalid linesPerTick" });
  const targets: string[] = Array.isArray(targetIds) ? targetIds : [];
  if (!targets.length) return res.status(400).json({ error: "No targets" });
  const textLines = text.replace(/\r\n/g, "\n").split("\n");
  const id = newId("job");
  const job: DistributionJob = {
    id,
    ownerId: areq.user!.id,
    createdAt: Date.now(),
    intervalSec: Number(intervalSec),
    linesPerTick: Number(linesPerTick),
    targets,
    textLines,
    nextIndex: 0,
    status: "running",
  };
  db.jobs.set(id, job);
  try {
    const queue = computeQueue(job);
    await prisma.job.create({
      data: {
        id,
        ownerId: job.ownerId,
        createdAt: BigInt(job.createdAt),
        intervalSec: job.intervalSec,
        linesPerTick: job.linesPerTick,
        targets: job.targets,
        textLines: job.textLines,
        nextIndex: job.nextIndex,
        status: job.status,
        queue: queue as any,
      },
    });
  } catch {}
  startTimer(job);
  res.json({ job: { ...job, _timer: undefined } });
};

export const listJobs: RequestHandler = (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const jobs = Array.from(db.jobs.values())
    .filter((j) => j.ownerId === areq.user!.id)
    .map((j) => ({ ...j, _timer: undefined }));
  res.json({ jobs });
};

export const getJob: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const { id } = req.params;
  const job = id ? db.jobs.get(id) : undefined;
  if (!job || job.ownerId !== areq.user!.id)
    return res.status(404).json({ error: "Not found" });
  let queue: any[] | undefined;
  try {
    const doc = await prisma.job.findUnique({ where: { id: job.id } });
    queue = (doc?.queue as any[]) || [];
  } catch {}
  res.json({ job: { ...job, _timer: undefined, queue } });
};

export const cancelJob: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  const { id } = req.params;
  const job = id ? db.jobs.get(id) : undefined;
  if (!job || job.ownerId !== areq.user!.id)
    return res.status(404).json({ error: "Not found" });
  if (job._timer) clearInterval(job._timer as unknown as number);
  job.status = "cancelled";
  job._timer = undefined as any;
  try {
    await prisma.job.update({
      where: { id: job.id },
      data: { status: job.status, nextIndex: job.nextIndex },
    });
  } catch {}
  res.json({ job: { ...job, _timer: undefined } });
};

export const listQueues: RequestHandler = async (req, res) => {
  const areq = req as AuthedRequest;
  if (!requireUser(areq, res, "admin")) return;
  try {
    const docs = await prisma.job.findMany({
      where: { ownerId: areq.user!.id },
      orderBy: { createdAt: "desc" },
    });
    const jobs = docs.map((d: any) => ({
      id: d.id,
      status: d.status,
      queue: (d.queue as any[]) || [],
    }));
    res.json({ jobs });
  } catch (e) {
    res.status(500).json({ error: "Failed to load queues" });
  }
};
