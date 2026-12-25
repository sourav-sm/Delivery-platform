
import { prisma } from "../../config/db.js";
import { redis } from "../../config/redis.js";

const RIDER_GEO_KEY = "riders:locations";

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
      status:rider.activeOrderCount>0?"BUSY":"AVAILABLE",
    },
    select: {
      id: true,
      status: true,
      latitude: true,
      longitude: true,
      lastSeenAt: true,
    },
  });

  return updatedRider;
};
