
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
  role,
  status,
}) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      restaurant: true,
      assignedRider: true,
    },
  });

  if (!order) {
    const error = new Error("Order not found");
    error.statusCode = 404;
    throw error;
  }

  // Check actor permissions and ownership.
  const isRestaurantOwner = order.restaurant.userId === userId;
  const isAssignedRider = order.assignedRider?.userId === userId;
  const isCustomer = order.customerId === userId;

  let isAuthorized = false;
  let allowedNextStatus = null;

  if (role === "RESTAURANT" && isRestaurantOwner) {
    isAuthorized = true;

    allowedNextStatus = {
      PLACED: "ACCEPTED",
      ACCEPTED: "READY",
    }[order.status];
  }

  if (role === "RIDER" && isAssignedRider) {
    isAuthorized = true;

    allowedNextStatus = {
      READY: "PICKED_UP",
      PICKED_UP: "DELIVERED",
    }[order.status];
  }

  // Customer can cancel only before restaurant acceptance.
  if (role === "CUSTOMER" && isCustomer) {
    isAuthorized = true;

    if (status === "CANCELLED" && order.status === "PLACED") {
      allowedNextStatus = "CANCELLED";
    }
  }

  // Admin can cancel an order before pickup.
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
    const error = new Error("You are not authorized to update this order");
    error.statusCode = 403;
    throw error;
  }

  if (allowedNextStatus !== status) {
    const error = new Error(
      `Invalid status transition from ${order.status} to ${status}`
    );
    error.statusCode = 409;
    throw error;
  }

  // Atomic conditional update prevents two concurrent requests
  // from successfully transitioning the same previous status.
  const result = await prisma.order.updateMany({
    where: {
      id: orderId,
      status: order.status,
      ...(role === "RESTAURANT" && {
        restaurant: { userId },
      }),
      ...(role === "RIDER" && {
        assignedRider: { userId },
      }),
      ...(role === "CUSTOMER" && {
        customerId: userId,
      }),
    },
    data: {
      status,
      ...(status === "ACCEPTED" && {
        acceptedAt: new Date(),
      }),
      ...(status === "READY" && {
        readyAt: new Date(),
      }),
      ...(status === "PICKED_UP" && {
        pickedUpAt: new Date(),
      }),
      ...(status === "DELIVERED" && {
        deliveredAt: new Date(),
      }),
      ...(status === "CANCELLED" && {
        cancelledAt: new Date(),
      }),
    },
  });

  if (result.count === 0) {
    const error = new Error(
      "Order status changed or update was rejected. Please fetch the latest order."
    );
    error.statusCode = 409;
    throw error;
  }

  return prisma.order.findUnique({
    where: { id: orderId },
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
};

export const getOrderById = async ({ orderId, userId, role }) => {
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
        },
      },
      assignedRider: {
        select: {
          id: true,
          status: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  });

  if (!order) {
    const error = new Error("Order not found");
    error.statusCode = 404;
    throw error;
  }

  // Customers can only access their own orders.
  if (role === "CUSTOMER" && order.customerId !== userId) {
    const error = new Error("You are not allowed to access this order");
    error.statusCode = 403;
    throw error;
  }

  // Restaurants can only access their own orders.
  if (role === "RESTAURANT" && order.restaurant.userId !== userId) {
    const error = new Error("You are not allowed to access this order");
    error.statusCode = 403;
    throw error;
  }

  // Riders can only access orders assigned to them.
  if (
    role === "RIDER" &&
    order.assignedRider?.userId !== userId
  ) {
    const error = new Error("You are not allowed to access this order");
    error.statusCode = 403;
    throw error;
  }

  return order;
};