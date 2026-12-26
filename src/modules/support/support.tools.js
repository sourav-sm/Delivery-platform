
import { prisma } from "../../config/db.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Tool 1: Retrieve verified order information
export const getOrderTrackingData = async ({
  orderId,
  customerId,
}) => {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      customerId,
    },
    include: {
      restaurant: {
        select: {
          name: true,
          latitude: true,
          longitude: true,
        },
      },
      assignedRider: {
        select: {
          id: true,
          status: true,
          latitude: true,
          longitude: true,
          lastSeenAt: true,
        },
      },
      payment: {
        select: {
          status: true,
        },
      },
    },
  });

  if (!order) {
    throw createError(
      "Order not found or you are not authorized to access it",
      404
    );
  }

  return {
    orderId: order.id,
    status: order.status,
    createdAt: order.createdAt,
    acceptedAt: order.acceptedAt,
    readyAt: order.readyAt,
    pickedUpAt: order.pickedUpAt,
    deliveredAt: order.deliveredAt,

    restaurant: order.restaurant,

    rider: order.assignedRider
      ? {
          id: order.assignedRider.id,
          status: order.assignedRider.status,
          latitude: order.assignedRider.latitude,
          longitude: order.assignedRider.longitude,
          lastSeenAt: order.assignedRider.lastSeenAt,
        }
      : null,

    paymentStatus: order.payment?.status ?? null,
  };
};

// Tool 2: Retrieve the latest recorded rider location
export const getRiderLocation = async ({
  orderId,
  customerId,
}) => {
  // Verify that this order belongs to the authenticated customer.
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      customerId,
    },
    select: {
      id: true,
      assignedRiderId: true,
    },
  });

  if (!order) {
    throw createError(
      "Order not found or you are not authorized to access it",
      404
    );
  }

  if (!order.assignedRiderId) {
    return {
      orderId,
      riderAssigned: false,
      location: null,
      message: "No rider has been assigned to this order.",
    };
  }

  const location = await prisma.riderLocation.findFirst({
    where: {
      riderId: order.assignedRiderId,
    },
    orderBy: {
      recordedAt: "desc",
    },
    select: {
      latitude: true,
      longitude: true,
      recordedAt: true,
    },
  });

  if (!location) {
    return {
      orderId,
      riderAssigned: true,
      location: null,
      message: "No recorded rider location is available.",
    };
  }

  return {
    orderId,
    riderAssigned: true,
    riderId: order.assignedRiderId,
    location: {
      latitude: location.latitude,
      longitude: location.longitude,
      recordedAt: location.recordedAt,
    },
  };
};

// Tool 3: Classify operational delays using actual order and dispatch data

export const classifyOrderDelay = async ({
  orderId,
  customerId,
}) => {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      customerId,
    },
    include: {
      offers: {
        orderBy: {
          createdAt: "desc",
        },
        select: {
          riderId: true,
          status: true,
          createdAt: true,
          expiresAt: true,
          respondedAt: true,
        },
      },
      assignedRider: {
        select: {
          id: true,
          status: true,
          lastSeenAt: true,
        },
      },
    },
  });

  if (!order) {
    throw createError(
      "Order not found or you are not authorized to access it",
      404
    );
  }

  const now = Date.now();

  const minutesSince = (date) =>
    date
      ? Math.max(
          0,
          Math.floor((now - new Date(date).getTime()) / 60000)
        )
      : null;

  let delayReason = null;
  let elapsedMinutes = 0;
  let evidence = [];

  const latestOffer = order.offers[0] ?? null;

  if (order.status === "PLACED") {
    elapsedMinutes = minutesSince(order.createdAt) ?? 0;

    if (elapsedMinutes > 15) {
      delayReason = "RESTAURANT_ACCEPTANCE_DELAY";
      evidence.push(
        `Order has remained PLACED for ${elapsedMinutes} minutes.`
      );
    }
  } else if (order.status === "ACCEPTED") {
    elapsedMinutes = minutesSince(order.acceptedAt) ?? 0;

    if (elapsedMinutes > 30) {
      delayReason = "RESTAURANT_PREPARATION_DELAY";
      evidence.push(
        `Order has remained ACCEPTED for ${elapsedMinutes} minutes.`
      );
      evidence.push(
        "The order has not yet reached READY status."
      );
    }
  } else if (order.status === "READY") {
    elapsedMinutes = minutesSince(order.readyAt) ?? 0;

    if (!order.assignedRiderId && elapsedMinutes > 5) {
      delayReason = latestOffer
        ? latestOffer.status === "PENDING"
          ? "RIDER_OFFER_PENDING"
          : "RIDER_ASSIGNMENT_DELAY"
        : "NO_RIDER_AVAILABLE";

      evidence.push(
        `Order has been READY for ${elapsedMinutes} minutes.`
      );

      if (latestOffer) {
        evidence.push(
          `Latest dispatch offer status: ${latestOffer.status}.`
        );
      } else {
        evidence.push(
          "No dispatch offer is recorded for this order."
        );
      }
    }

    if (
      order.assignedRiderId &&
      elapsedMinutes > 10
    ) {
      delayReason = "RIDER_PICKUP_DELAY";
      evidence.push(
        `Order has been READY for ${elapsedMinutes} minutes.`
      );
      evidence.push(
        "A rider is assigned, but the order has not been picked up."
      );
    }
  } else if (order.status === "PICKED_UP") {
    elapsedMinutes = minutesSince(order.pickedUpAt) ?? 0;

    if (elapsedMinutes > 45) {
      delayReason = "DELIVERY_IN_PROGRESS_LONGER_THAN_EXPECTED";

      evidence.push(
        `Order has been PICKED_UP for ${elapsedMinutes} minutes.`
      );

      if (order.assignedRider) {
        const lastSeenMinutes = minutesSince(
          order.assignedRider.lastSeenAt
        );

        if (lastSeenMinutes !== null && lastSeenMinutes > 1) {
          evidence.push(
            `Rider's last recorded activity was ${lastSeenMinutes} minutes ago.`
          );
        }
      }
    }
  }

  return {
    orderId: order.id,
    orderStatus: order.status,
    isDelayed: delayReason !== null,
    delayReason,
    elapsedMinutes,
    evidence,
    latestDispatchOffer: latestOffer
      ? {
          status: latestOffer.status,
          createdAt: latestOffer.createdAt,
          expiresAt: latestOffer.expiresAt,
          respondedAt: latestOffer.respondedAt,
        }
      : null,
    rider: order.assignedRider
      ? {
          status: order.assignedRider.status,
          lastSeenAt: order.assignedRider.lastSeenAt,
        }
      : null,
    classificationBasis:
      "Provisional operational thresholds evaluated against recorded order and dispatch data. Classification indicates a potential delay, not confirmed fault.",
  };
};


export const getDelayedOrders = async () => {
  const orders = await prisma.order.findMany({
    where: {
      status: {
        in: ["PLACED", "ACCEPTED", "READY", "PICKED_UP"],
      },
    },
    select: {
      id: true,
      customerId: true,
      status: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const classifications = await Promise.all(
    orders.map((order) =>
      classifyOrderDelay({
        orderId: order.id,
        customerId: order.customerId,
      })
    )
  );

  return {
    totalChecked: classifications.length,
    delayedCount: classifications.filter(
      (item) => item.isDelayed
    ).length,
    delayedOrders: classifications.filter(
      (item) => item.isDelayed
    ),
  };
};

