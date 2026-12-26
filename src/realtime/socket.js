
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { prisma } from "../config/db.js";

let io;

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || "*",
      methods: ["GET", "POST"],
    },
  });

  // 1. Authenticate every socket connection.
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      if (!token) {
        return next(new Error("Authentication token required"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      socket.user = {
        userId: decoded.userId,
        role: decoded.role,
      };

      next();
    } catch (error) {
      next(new Error("Invalid or expired authentication token"));
    }
  });

  io.on("connection", (socket) => {
    console.log(
      `Authenticated socket connected: ${socket.id}, user: ${socket.user.userId}`
    );

    // 2. Customer/rider/restaurant subscribes to an authorized order.
    socket.on("join_order", async (orderId, callback) => {
      try {
        if (typeof orderId !== "string" || !orderId.trim()) {
          return callback?.({
            success: false,
            message: "Valid order ID is required",
          });
        }

        const order = await prisma.order.findUnique({
          where: { id: orderId },
          include: {
            restaurant: {
              select: { userId: true },
            },
          },
        });

        if (!order) {
          return callback?.({
            success: false,
            message: "Order not found",
          });
        }

        const user = socket.user;

        let authorized = false;

        if (user.role === "CUSTOMER") {
          authorized = order.customerId === user.userId;
        }

        if (user.role === "RIDER") {
          const rider = await prisma.rider.findUnique({
            where: { userId: user.userId },
            select: { id: true },
          });

          authorized =
            rider && order.assignedRiderId === rider.id;
        }

        if (user.role === "RESTAURANT") {
          authorized = order.restaurant.userId === user.userId;
        }

        if (!authorized) {
          return callback?.({
            success: false,
            message: "You are not authorized to track this order",
          });
        }

        const room = `order:${orderId}`;

        await socket.join(room);

        callback?.({
          success: true,
          message: "Successfully subscribed to order updates",
          orderId,
        });

        console.log(`${user.userId} joined ${room}`);
      } catch (error) {
        console.error("Order subscription error:", error.message);

        callback?.({
          success: false,
          message: "Unable to subscribe to order updates",
        });
      }
    });

    socket.on("disconnect", () => {
      console.log(`Socket disconnected: ${socket.id}`);
    });
  });

  console.log("Socket.IO server initialized");

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
};
