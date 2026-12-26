
import { prisma } from "../../config/db.js";

const MAX_RETRIES = 8;
const RIDER_ONLINE_WINDOW_MS = 60 * 1000;

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableConflict = (error) =>
  error?.code === "P2034" ||
  error?.cause?.originalCode === "40001" ||
  error?.meta?.driverAdapterError?.cause?.originalCode === "40001";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const validateRiderOwnership = async (tx, riderId, userId) => {
  const rider = await tx.rider.findUnique({
    where: { id: riderId },
  });

  if (!rider) {
    throw createError("Rider not found", 404);
  }

  if (rider.userId !== userId) {
    throw createError("You cannot access another rider's offers", 403);
  }

  return rider;
};

const validateRiderFreshness = (rider) => {
  const isRecentlyActive =
    rider.lastSeenAt &&
    Date.now() - new Date(rider.lastSeenAt).getTime() <
      RIDER_ONLINE_WINDOW_MS;

  if (!isRecentlyActive) {
    throw createError(
      "Your location is outdated. Please update your location first.",
      409
    );
  }
};

export const acceptRiderOffer = async ({
  riderId,
  userId,
  offerId,
}) => {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // 1. Verify rider ownership and activity
          const rider = await validateRiderOwnership(
            tx,
            riderId,
            userId
          );

          validateRiderFreshness(rider);

          // 2. Fetch and validate offer
          const offer = await tx.dispatchOffer.findUnique({
            where: { id: offerId },
          });

          if (!offer || offer.riderId !== riderId) {
            throw createError("Offer not found", 404);
          }

          const now = new Date();

          if (
            offer.status !== "PENDING" ||
            offer.expiresAt <= now
          ) {
            throw createError(
              "Offer is no longer available or has expired",
              409
            );
          }

          // 3. Verify order availability
          const order = await tx.order.findUnique({
            where: { id: offer.orderId },
          });

          if (
            !order ||
            order.status !== "READY" ||
            order.assignedRiderId
          ) {
            throw createError(
              "Order is not available for assignment",
              409
            );
          }

          // 4. Atomically reserve rider capacity
          const riderUpdate = await tx.rider.updateMany({
            where: {
              id: riderId,
              status: {
                in: ["AVAILABLE", "BUSY"],
              },
              activeOrderCount: {
                lt: rider.capacity,
              },
              lastSeenAt: {
                gte: new Date(
                  Date.now() - RIDER_ONLINE_WINDOW_MS
                ),
              },
            },
            data: {
              activeOrderCount: {
                increment: 1,
              },
              status:
                rider.activeOrderCount + 1 >= rider.capacity
                  ? "BUSY"
                  : "AVAILABLE",
            },
          });

          if (riderUpdate.count !== 1) {
            throw createError(
              "Rider is offline or has no available capacity",
              409
            );
          }

          // 5. Atomically claim the order
          const orderUpdate = await tx.order.updateMany({
            where: {
              id: offer.orderId,
              status: "READY",
              assignedRiderId: null,
            },
            data: {
              assignedRiderId: riderId,
            },
          });

          if (orderUpdate.count !== 1) {
            throw createError(
              "Order was assigned to another rider",
              409
            );
          }

          // 6. Accept only a still-pending, unexpired offer
          const offerUpdate = await tx.dispatchOffer.updateMany({
            where: {
              id: offerId,
              riderId,
              status: "PENDING",
              expiresAt: {
                gt: now,
              },
            },
            data: {
              status: "ACCEPTED",
              respondedAt: now,
            },
          });

          if (offerUpdate.count !== 1) {
            throw createError(
              "Offer is no longer available",
              409
            );
          }

          // 7. Reject other pending offers for this order
          await tx.dispatchOffer.updateMany({
            where: {
              orderId: offer.orderId,
              id: {
                not: offerId,
              },
              status: "PENDING",
            },
            data: {
              status: "REJECTED",
              respondedAt: now,
            },
          });

          return {
            orderId: offer.orderId,
            riderId,
            offerId,
            message: "Delivery offer accepted successfully",
          };
        },
        {
          isolationLevel: "Serializable",
        }
      );
    } catch (error) {
      if (isRetryableConflict(error) && attempt < MAX_RETRIES) {
        const delay = Math.min(25 * 2 ** (attempt - 1), 400);
        const jitter = Math.floor(Math.random() * 25);

        await sleep(delay + jitter);
        continue;
      }

      if (isRetryableConflict(error)) {
        throw createError(
          "Concurrent assignment detected. Please retry.",
          409
        );
      }

      throw error;
    }
  }

  throw createError(
    "Unable to accept offer. Please retry.",
    409
  );
};

export const getRiderOffers = async ({
  riderId,
  userId,
}) => {
  await validateRiderOwnership(prisma, riderId, userId);

  const offers = await prisma.dispatchOffer.findMany({
    where: {
      riderId,
      status: "PENDING",
      expiresAt: {
        gt: new Date(),
      },
    },
    select: {
      id: true,
      orderId: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return offers.map((offer) => ({
    offer_id: offer.id,
    order_id: offer.orderId,
  }));
};

export const rejectRiderOffer = async ({
  riderId,
  userId,
  offerId,
}) => {
  // 1. Verify rider ownership
  await validateRiderOwnership(prisma, riderId, userId);

  // 2. Fetch offer
  const offer = await prisma.dispatchOffer.findUnique({
    where: { id: offerId },
  });

  if (!offer || offer.riderId !== riderId) {
    throw createError("Offer not found", 404);
  }

  if (offer.status !== "PENDING") {
    throw createError("Offer is no longer available", 409);
  }

  const now = new Date();

  // 3. Reject offer atomically
  const result = await prisma.dispatchOffer.updateMany({
    where: {
      id: offerId,
      riderId,
      status: "PENDING",
      expiresAt: {
        gt: now,
      },
    },
    data: {
      status: "REJECTED",
      respondedAt: now,
    },
  });

  if (result.count !== 1) {
    throw createError(
      "Offer expired or was already processed",
      409
    );
  }

  // 4. Trigger dispatch for the next rider
  const { dispatchQueue } = await import(
    "../dispatch/dispatch.queue.js"
  );

  await dispatchQueue.add(
    "dispatch-order",
    {
      orderId: offer.orderId,
    },
    {
      jobId: `dispatch-reject-${offerId}`,
      removeOnComplete: true,
    }
  );

  return {
    offerId,
    orderId: offer.orderId,
    message: "Delivery offer rejected successfully",
  };
};
