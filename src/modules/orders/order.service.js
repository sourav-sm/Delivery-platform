
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";

export const createOrder = async ({
  customerId,
  idempotencyKey,
  payload,
}) => {
  // 1. Check whether this request was already processed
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

  // 2. Verify that the restaurant exists and is active
  const restaurant = await prisma.restaurant.findFirst({
    where: {
      id: payload.restaurantId,
      isActive: true,
    },
  });

  if (!restaurant) {
    const error = new Error("Restaurant not found or inactive");
    error.statusCode = 404;
    throw error;
  }

  // 3. Prevent duplicate menu item IDs in the request
  const menuItemIds = payload.items.map((item) => item.menuItemId);

  if (new Set(menuItemIds).size !== menuItemIds.length) {
    const error = new Error("Duplicate menu items are not allowed");
    error.statusCode = 400;
    throw error;
  }

 

  // 4. Fetch actual menu items and prices from the database
  const menuItems = await prisma.menuItem.findMany({
    where: {
      id: { in: menuItemIds },
      restaurantId: payload.restaurantId,
      isAvailable: true,
    },
  });

  if (menuItems.length !== payload.items.length) {
    const error = new Error(
      "One or more menu items are unavailable or invalid"
    );
    error.statusCode = 400;
    throw error;
  }

  // 5. Calculate total using Prisma Decimal
  let total = new Prisma.Decimal(0);

  const orderItems = payload.items.map((requestedItem) => {
    const menuItem = menuItems.find(
      (item) => item.id === requestedItem.menuItemId
    );

    const unitPrice = new Prisma.Decimal(menuItem.price);

    total = total.plus(unitPrice.mul(requestedItem.quantity));

    return {
      menuItemId: menuItem.id,
      name: menuItem.name,
      quantity: requestedItem.quantity,
      unitPrice,
    };
  });

  // 6. Create order and order items in one transaction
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

    return {
      order,
      created: true,
    };
  } catch (error) {
    // 7. Handle concurrent requests using the same idempotency key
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


export const updateOrderStatus = async ({
  orderId,
  userId,
  status,
}) => {
  // 1. Find the order and its restaurant
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      restaurant: true,
    },
  });

  if (!order) {
    const error = new Error("Order not found");
    error.statusCode = 404;
    throw error;
  }

  // 2. Verify restaurant ownership
  if (order.restaurant.userId !== userId) {
    const error = new Error(
      "You are not authorized to update this order"
    );
    error.statusCode = 403;
    throw error;
  }

  // 3. Validate state transitions
  const allowedTransitions = {
    PLACED: "ACCEPTED",
    ACCEPTED: "READY",
  };

  if (allowedTransitions[order.status] !== status) {
    const error = new Error(
      `Invalid status transition from ${order.status} to ${status}`
    );
    error.statusCode = 409;
    throw error;
  }

  // 4. Update order status
  const updatedOrder = await prisma.order.update({
    where: { id: orderId },
    data: {
      status,
      ...(status === "ACCEPTED" && {
        acceptedAt: new Date(),
      }),
      ...(status === "READY" && {
        readyAt: new Date(),
      }),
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

  return updatedOrder;
};