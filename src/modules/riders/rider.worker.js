
import { Worker } from "bullmq";
import { redis } from "../../config/redis.js";
import { prisma } from "../../config/db.js";
import { riderQueue } from "./rider.queue.js";

const OFFLINE_THRESHOLD_SECONDS = 60;

export const riderWorker = new Worker(
  "rider-monitoring",
  async (job) => {
    if (job.name !== "mark-offline-riders") {
      return;
    }

    const cutoffTime = new Date(
      Date.now() - OFFLINE_THRESHOLD_SECONDS * 1000
    );

    const result = await prisma.rider.updateMany({
      where: {
        status: {
          not: "OFFLINE",
        },
        lastSeenAt: {
          not: null,
          lt: cutoffTime,
        },
      },
      data: {
        status: "OFFLINE",
      },
    });

    console.log(
      `Offline detection completed. Riders marked offline: ${result.count}`
    );

    // Remove offline riders from the Redis GEO index.
    // Their historical database records remain intact.
    const offlineRiders = await prisma.rider.findMany({
      where: {
        status: "OFFLINE",
      },
      select: {
        id: true,
        lastSeenAt: true,
      },
    });

    const staleRiderIds = offlineRiders
      .filter(
        (rider) =>
          rider.lastSeenAt &&
          rider.lastSeenAt < cutoffTime
      )
      .map((rider) => rider.id);

    if (staleRiderIds.length > 0) {
      await redis.zrem("riders:locations", ...staleRiderIds);
    }
  },
  {
    connection: redis,
  }
);

riderWorker.on("completed", (job) => {
  console.log(`Rider monitoring job ${job.id} completed`);
});

riderWorker.on("failed", (job, error) => {
  console.error(`Rider monitoring job ${job?.id} failed:`, error.message);
});

// Schedule rider offline detection every 15 seconds
await riderQueue.upsertJobScheduler(
  "rider-offline-check",
  {
    every: 15000,
  },
  {
    name: "mark-offline-riders",
  }
);

console.log("Rider offline monitoring scheduled");