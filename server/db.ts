import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function connectDB() {
  try {
    // Trigger a lightweight query to verify connection
    await prisma.$queryRaw`SELECT 1`;
    console.log("Connected to Neon (Postgres)");
  } catch (err) {
    console.error("Neon connection error:", err);
    throw err;
  }
}

export type { Prisma } from "@prisma/client";
