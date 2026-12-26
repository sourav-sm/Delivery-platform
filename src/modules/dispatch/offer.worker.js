
import { Worker } from "bullmq";
import { redis } from "../../config/redis.js";
import { prisma } from "../../config/db.js";
import { dispatchQueue } from "./dispatch.queue.js";

export const offerWorker = new Worker(
  "offer-expiration",

  async (job) => {
    if (job.name !== "expire-offer") {
      return;
    }

    const { offerId, orderId } = job.data;

    console.log(`Checking expiration for offer: ${offerId}`);

    // 1. Atomically expire only a pending offer
    const now = new Date();

    const result = await prisma.dispatchOffer.updateMany({
      where: {
        id: offerId,
        status: "PENDING",
        expiresAt: {
          lte: now,
        },
      },
      data: {
        status: "EXPIRED",
        respondedAt: now,
      },
    });

    if (result.count === 0) {
      console.log(
        `Offer ${offerId} was already processed or has not expired`
      );
      return;
    }

    console.log(`Offer ${offerId} expired`);

    // 2. Check whether order still needs a rider
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        assignedRiderId: true,
      },
    });

    if (
      !order ||
      order.status !== "READY" ||
      order.assignedRiderId
    ) {
      console.log(
        `Order ${orderId} no longer needs dispatch`
      );
      return;
    }

    // 3. Retry dispatch
    await dispatchQueue.add(
      "dispatch-order",
      { orderId },
      {
        jobId: `dispatch-retry-${offerId}`,
        removeOnComplete: true,
        removeOnFail: 100,
      }
    );

    console.log(
      `Retry dispatch scheduled for order: ${orderId}`
    );
  },

  {
    connection: redis,
    concurrency: 10,
  }
);

offerWorker.on("completed", (job) => {
  console.log(`Offer expiration job ${job.id} completed`);
});

offerWorker.on("failed", (job, error) => {
  console.error(
    `Offer expiration job ${job?.id} failed:`,
    error.message
  );
});
