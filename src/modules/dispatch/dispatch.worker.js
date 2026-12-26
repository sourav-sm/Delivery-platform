
import { Worker } from "bullmq";
import { redis } from "../../config/redis.js";
import { prisma } from "../../config/db.js";
import { offerQueue } from "./offer.queue.js";
import { dispatchQueue } from "./dispatch.queue.js";

const SEARCH_RADIUS_KM = 5;
const MAX_RIDERS_TO_SEARCH = 20;
const RIDER_ONLINE_WINDOW_MS = 60 * 1000;
const OFFER_EXPIRY_MS = 30 * 1000;
const RETRY_DELAY_MS = 15 * 1000;

// Schedule another dispatch attempt if no rider is currently eligible.
const scheduleDispatchRetry = async (orderId) => {
  await dispatchQueue.add(
    "dispatch-order",
    { orderId },
    {
      delay: RETRY_DELAY_MS,
      jobId: `dispatch-retry-${orderId}-${Date.now()}`,
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );

  console.log(`Dispatch retry scheduled for order ${orderId}`);
};

export const dispatchWorker = new Worker(
  "order-dispatch",

  async (job) => {
    if (job.name !== "dispatch-order") {
      return;
    }

    const { orderId } = job.data;

    // 1. Fetch order.
    const order = await prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }

    if (order.status !== "READY" || order.assignedRiderId) {
      console.log(`Order ${orderId} is no longer eligible for dispatch`);
      return;
    }

    // 2. Find nearby riders using Redis GEO.
    const nearbyRiderIds = await redis.geosearch(
      "riders:locations",
      "FROMLONLAT",
      Number(order.deliveryLng),
      Number(order.deliveryLat),
      "BYRADIUS",
      SEARCH_RADIUS_KM,
      "km",
      "ASC",
      "COUNT",
      MAX_RIDERS_TO_SEARCH
    );

    if (nearbyRiderIds.length === 0) {
      console.log(`No nearby riders for order ${orderId}`);
      await scheduleDispatchRetry(orderId);
      return;
    }

    // 3. Serialize dispatch attempts for this order.
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        WITH lock_result AS (
          SELECT pg_advisory_xact_lock(hashtext(${orderId}))
        )
        SELECT 1::int AS locked
        FROM lock_result
      `;

      // Recheck order after acquiring the lock.
      const currentOrder = await tx.order.findUnique({
        where: { id: orderId },
      });

      if (
        !currentOrder ||
        currentOrder.status !== "READY" ||
        currentOrder.assignedRiderId
      ) {
        return null;
      }

      // 4. Check whether an active pending offer already exists.
      const pendingOffer = await tx.dispatchOffer.findFirst({
        where: {
          orderId,
          status: "PENDING",
          expiresAt: {
            gt: new Date(),
          },
        },
      });

      if (pendingOffer) {
        console.log(`Order ${orderId} already has a pending offer`);
        return null;
      }

      // 5. Find recently active riders.
      const cutoffTime = new Date(
        Date.now() - RIDER_ONLINE_WINDOW_MS
      );

      const availableRiders = await tx.rider.findMany({
        where: {
          id: {
            in: nearbyRiderIds,
          },
        //   status: "AVAILABLE",
        status: {
            in: ["AVAILABLE", "BUSY"],
        },
          lastSeenAt: {
            gte: cutoffTime,
          },
        },
      });

      // Check each rider's actual capacity.
      const eligibleRiders = availableRiders.filter(
        (rider) => rider.activeOrderCount < rider.capacity
      );

      if (eligibleRiders.length === 0) {
        console.log(
          `No eligible riders currently available for order ${orderId}`
        );

        return { retry: true };
      }

      
// 6. Get the most recent offer time for each rider.
const previousOffers = await tx.dispatchOffer.findMany({
  where: { orderId },
  select: {
    riderId: true,
    createdAt: true,
  },
});

const lastOfferedAt = new Map();

for (const offer of previousOffers) {
  const existing = lastOfferedAt.get(offer.riderId);

  if (!existing || offer.createdAt > existing) {
    lastOfferedAt.set(offer.riderId, offer.createdAt);
  }
}

// Redis GEO results are ordered by distance.
// Prefer riders who have not received an offer yet.
// Otherwise, prefer the rider who received an offer longest ago.
const distanceOrder = new Map(
  nearbyRiderIds.map((id, index) => [id, index])
);

eligibleRiders.sort((a, b) => {
  const lastA = lastOfferedAt.get(a.id);
  const lastB = lastOfferedAt.get(b.id);

  if (!lastA && lastB) return -1;
  if (lastA && !lastB) return 1;

  if (lastA && lastB) {
    const timeDifference = lastA.getTime() - lastB.getTime();

    if (timeDifference !== 0) {
      return timeDifference;
    }
  }

  return distanceOrder.get(a.id) - distanceOrder.get(b.id);
});

const selectedRider = eligibleRiders[0];


      // 7. Create a new offer or reuse the previous offer.
      const expiresAt = new Date(
        Date.now() + OFFER_EXPIRY_MS
      );

      const offer = await tx.dispatchOffer.upsert({
        where: {
          orderId_riderId: {
            orderId,
            riderId: selectedRider.id,
          },
        },
        update: {
          status: "PENDING",
          expiresAt,
          respondedAt: null,
          createdAt:new Date(),
        },
        create: {
          orderId,
          riderId: selectedRider.id,
          status: "PENDING",
          expiresAt,
        },
      });

      return {
        offer,
        selectedRiderId: selectedRider.id,
      };
    });

    if (!result) {
      return;
    }

    // Retry if no rider currently has available capacity.
    if (result.retry) {
      await scheduleDispatchRetry(orderId);
      return;
    }

    // 8. Schedule offer expiration.
    await offerQueue.add(
      "expire-offer",
      {
        offerId: result.offer.id,
        orderId,
      },
      {
        delay: OFFER_EXPIRY_MS,
        jobId: `expire-offer-${result.offer.id}-${Date.now()}`,
        removeOnComplete: true,
        removeOnFail: 100,
      }
    );

    console.log(
      `Offer ${result.offer.id} created for rider ${result.selectedRiderId}, order ${orderId}`
    );
  },

  {
    connection: redis,
  }
);

// Worker event handlers.
dispatchWorker.on("completed", (job) => {
  console.log(`Dispatch job completed: ${job.id}`);
});

dispatchWorker.on("failed", (job, error) => {
  console.error(
    `Dispatch job failed: ${job?.id}`,
    error.message
  );
});

dispatchWorker.on("error", (error) => {
  console.error("Dispatch worker error:", error.message);
});
