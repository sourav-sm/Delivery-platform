
import { prisma } from "../../config/db.js";
import { redis } from "../../config/redis.js";
import { getIO } from "../../realtime/socket.js";

const RIDER_GEO_KEY = "riders:locations";

//Calculate Straight-line distance using Haversine formula
const calculateDistanceKm=(lat1,lon1,lat2,lon2)=>{
    const toRadians=(degrees)=>(degrees*Math.PI)/180;
    const R = 6371;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
};

export const updateRiderLocation = async ({
  riderId,
  userId,
  latitude,
  longitude,
}) => {
  // 1. Verify rider exists and belongs to authenticated user.
  const rider = await prisma.rider.findUnique({
    where: {
      id: riderId,
    },
  });

  if (!rider) {
    const error = new Error("Rider not found");
    error.statusCode = 404;
    throw error;
  }

  if (rider.userId !== userId) {
    const error = new Error("You are not authorized to update this rider location");
    error.statusCode = 403;
    throw error;
  }

  // 2. Store latest rider location in Redis GEO.
  await redis.geoadd(
    RIDER_GEO_KEY,
    longitude,
    latitude,
    riderId
  );

  // 3. Update latest location and lastSeenAt in PostgreSQL.
  const updatedRider = await prisma.rider.update({
    where: {
      id: riderId,
    },
    data: {
      latitude,
      longitude,
      lastSeenAt: new Date(),
      status:
        rider.activeOrderCount >= rider.capacity
            ? "BUSY"
            : rider.status === "OFFLINE"
            ? "OFFLINE"
            : rider.activeOrderCount > 0
                ? "BUSY"
                : "AVAILABLE",
    },
    select: {
      id: true,
      status: true,
      latitude: true,
      longitude: true,
      lastSeenAt: true,
    },
  });

  // 4. Find active orders assigned to this rider.
  const activeOrders = await prisma.order.findMany({
    where: {
      assignedRiderId: riderId,
      status: {
        in: ["ACCEPTED", "READY", "PICKED_UP"],
      },
    },
    select: {
      id: true,
      deliveryLat: true,
      deliveryLng: true,
      status: true,
    },
  });

  // 5. Broadcast location and ETA to each order room.
  if (activeOrders.length > 0) {
    const io = getIO();

    for (const order of activeOrders) {
      const distanceKm = calculateDistanceKm(
        latitude,
        longitude,
        Number(order.deliveryLat),
        Number(order.deliveryLng)
      );

      // Initial approximate urban speed assumption: 25 km/h.
      const estimatedMinutes = Math.max(
        1,
        Math.ceil((distanceKm / 25) * 60)
      );

      io.to(`order:${order.id}`).emit("rider_location_updated", {
        orderId: order.id,
        riderId,
        latitude,
        longitude,
        distanceKm: Number(distanceKm.toFixed(2)),
        etaMinutes: estimatedMinutes,
        status: order.status,
        updatedAt: updatedRider.lastSeenAt,
      });
    }
  }

  return updatedRider;
};
