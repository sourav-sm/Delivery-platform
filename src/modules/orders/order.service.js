
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { dispatchQueue } from "../dispatch/dispatch.queue.js";
import { getIO } from "../../realtime/socket.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// ==========================================
// CREATE ORDER
// ==========================================

export const createOrder = async ({
  customerId,
  idempotencyKey,
  payload,
}) => {
  // 1. Check existing idempotent request
  const existingOrder = await prisma.order.findUnique({
    where: {
      customerId_idempotencyKey: {
        customerId,
        idempotencyKey,
      },
    },
    include: {
      items: true,
    },
  });

  if (existingOrder) {
    return {
      order: existingOrder,
      created: false,
    };
  }

  // 2. Verify restaurant
  const restaurant = await prisma.restaurant.findFirst({
    where: {
      id: payload.restaurantId,
      isActive: true,
    },
  });

  if (!restaurant) {
    throw createError("Restaurant not found or inactive", 404);
  }

  // 3. Prevent duplicate menu items
  const menuItemIds = payload.items.map(
    (item) => item.menuItemId
  );

  if (new Set(menuItemIds).size !== menuItemIds.length) {
    throw createError("Duplicate menu items are not allowed", 400);
  }

  // 4. Fetch actual menu items
  const menuItems = await prisma.menuItem.findMany({
    where: {
      id: {
        in: menuItemIds,
      },
      restaurantId: payload.restaurantId,
      isAvailable: true,
    },
  });

  if (menuItems.length !== payload.items.length) {
    throw createError(
      "One or more menu items are unavailable or invalid",
      400
    );
  }

  // 5. Calculate order total
  let total = new Prisma.Decimal(0);

  const orderItems = payload.items.map((requestedItem) => {
    const menuItem = menuItems.find(
      (item) => item.id === requestedItem.menuItemId
    );

    const unitPrice = new Prisma.Decimal(menuItem.price);

    total = total.plus(
      unitPrice.mul(requestedItem.quantity)
    );

    return {
      menuItemId: menuItem.id,
      name: menuItem.name,
      quantity: requestedItem.quantity,
      unitPrice,
    };
  });

  // 6. Create order
  try {
    const order = await prisma.order.create({
      data: {
        customerId,
        restaurantId: payload.restaurantId,
        idempotencyKey,
        total,
        deliveryAddress: payload.deliveryAddress,
        deliveryLat: payload.deliveryLat,
        deliveryLng: payload.deliveryLng,

        items: {
          create: orderItems,
        },

        // Create pending payment atomically with the order
        payment: {
        create: {
            amount: total,
            status: "PENDING",
        },
        },
      },
      include: {
        items: true,
        payment:true,
        restaurant: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    return {
      order,
      created: true,
    };
  } catch (error) {
    // 7. Handle concurrent idempotency requests
    if (error.code === "P2002") {
      const duplicateOrder = await prisma.order.findUnique({
        where: {
          customerId_idempotencyKey: {
            customerId,
            idempotencyKey,
          },
        },
        include: {
          items: true,
        },
      });

      if (duplicateOrder) {
        return {
          order: duplicateOrder,
          created: false,
        };
      }
    }

    throw error;
  }
};

// ==========================================
// UPDATE ORDER STATUS
// ==========================================

export const updateOrderStatus = async ({
  orderId,
  userId,
  role,
  status,
}) => {
  // 1. Fetch order
  const order = await prisma.order.findUnique({
    where: {
      id: orderId,
    },
    include: {
      restaurant: true,
      assignedRider: true,
    },
  });

  if (!order) {
    throw createError("Order not found", 404);
  }

  // 2. Verify ownership
  const isRestaurantOwner =
    order.restaurant.userId === userId;

  const isAssignedRider =
    order.assignedRider?.userId === userId;

  const isCustomer =
    order.customerId === userId;

  let isAuthorized = false;
  let allowedNextStatus = null;

  // Restaurant transitions
  if (role === "RESTAURANT" && isRestaurantOwner) {
    isAuthorized = true;

    allowedNextStatus = {
      PLACED: "ACCEPTED",
      ACCEPTED: "READY",
    }[order.status];
  }

  // Rider transitions
  if (role === "RIDER" && isAssignedRider) {
    isAuthorized = true;

    allowedNextStatus = {
      READY: "PICKED_UP",
      PICKED_UP: "DELIVERED",
    }[order.status];
  }

  // Customer cancellation
  if (role === "CUSTOMER" && isCustomer) {
    isAuthorized = true;

    if (
      status === "CANCELLED" &&
      order.status === "PLACED"
    ) {
      allowedNextStatus = "CANCELLED";
    }
  }

  // Admin cancellation
  if (role === "ADMIN") {
    isAuthorized = true;

    if (
      status === "CANCELLED" &&
      ["PLACED", "ACCEPTED", "READY"].includes(order.status)
    ) {
      allowedNextStatus = "CANCELLED";
    }
  }

  if (!isAuthorized) {
    throw createError(
      "You are not authorized to update this order",
      403
    );
  }

  if (allowedNextStatus !== status) {
    throw createError(
      `Invalid status transition from ${order.status} to ${status}`,
      409
    );
  }

  // 3. Update order and rider capacity atomically
  const updatedOrder = await prisma.$transaction(
    async (tx) => {
      const now = new Date();

  // Verify payment before restaurant accepts an order
    if (role === "RESTAURANT" && status === "ACCEPTED") {
    const payment = await tx.payment.findUnique({
        where: {
        orderId,
        },
    });

    if (!payment || payment.status !== "SUCCESS") {
        throw createError(
        "Order cannot be accepted until payment is successful",
        409
        );
    }
}

      const result = await tx.order.updateMany({
        where: {
          id: orderId,
          status: order.status,

          ...(role === "RESTAURANT" && {
            restaurant: {
              userId,
            },
          }),

          ...(role === "RIDER" && {
            assignedRider: {
              userId,
            },
          }),

          ...(role === "CUSTOMER" && {
            customerId: userId,
          }),
        },

        data: {
          status,

          ...(status === "ACCEPTED" && {
            acceptedAt: now,
          }),

          ...(status === "READY" && {
            readyAt: now,
          }),

          ...(status === "PICKED_UP" && {
            pickedUpAt: now,
          }),

          ...(status === "DELIVERED" && {
            deliveredAt: now,
          }),

          ...(status === "CANCELLED" && {
            cancelledAt: now,
          }),
        },
      });

      if (result.count !== 1) {
        throw createError(
          "Order status changed. Please retry.",
          409
        );
      }

      // 4. Release rider capacity after delivery or cancellation
      if (
        ["DELIVERED", "CANCELLED"].includes(status) &&
        order.assignedRiderId
      ) {
        const rider = await tx.rider.findUnique({
          where: {
            id: order.assignedRiderId,
          },
        });

        if (!rider || rider.activeOrderCount < 1) {
          throw createError(
            "Rider capacity data is inconsistent",
            409
          );
        }

        const remainingOrders =
          rider.activeOrderCount - 1;

        const isRecentlyActive =
          rider.lastSeenAt &&
          rider.lastSeenAt >=
            new Date(Date.now() - 60 * 1000);

        await tx.rider.update({
          where: {
            id: rider.id,
          },

          data: {
            activeOrderCount: {
              decrement: 1,
            },

            status: !isRecentlyActive
              ? "OFFLINE"
              : remainingOrders >= rider.capacity
                ? "BUSY"
                : "AVAILABLE",
          },
        });
      }

      // 5. Return updated order
      return tx.order.findUnique({
        where: {
          id: orderId,
        },

        include: {
          items: true,

          restaurant: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });
    },
    {
      isolationLevel: "Serializable",
    }
  );

  // 6. Broadcast order status after successful DB transaction.
    const io = getIO();

    io.to(`order:${orderId}`).emit("order_status_updated", {
    orderId: updatedOrder.id,
    status: updatedOrder.status,
    updatedAt: updatedOrder.updatedAt,
    });

    console.log(
    `Order status broadcasted: ${orderId} -> ${status}`
    );

// 7. Queue asynchronous dispatch when READY.
    if (status === "READY") {
    await dispatchQueue.add(
        "dispatch-order",
        {
        orderId,
        },
        {
        jobId: `dispatch-${orderId}`,
        removeOnComplete: true,
        }
    );

    console.log(
        `Dispatch job queued for order: ${orderId}`
    );
    }

    return updatedOrder;
};

// ==========================================
// GET ORDER BY ID
// ==========================================

export const getOrderById = async ({
  orderId,
  userId,
  role,
}) => {
  const order = await prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      items: true,

      restaurant: {
        select: {
          id: true,
          name: true,
          userId: true,
        },
      },

      assignedRider: {
        select: {
          id: true,
          userId: true,
          status: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  });

  if (!order) {
    throw createError("Order not found", 404);
  }

  // Customer ownership
  if (
    role === "CUSTOMER" &&
    order.customerId !== userId
  ) {
    throw createError(
      "You are not allowed to access this order",
      403
    );
  }

  // Restaurant ownership
  if (
    role === "RESTAURANT" &&
    order.restaurant.userId !== userId
  ) {
    throw createError(
      "You are not allowed to access this order",
      403
    );
  }

  // Rider ownership
  if (
    role === "RIDER" &&
    order.assignedRider?.userId !== userId
  ) {
    throw createError(
      "You are not allowed to access this order",
      403
    );
  }

  return order;
};
