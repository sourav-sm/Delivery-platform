
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../config/db.js";
import { redis } from "../../config/redis.js";

const GEO_KEY = "riders:locations";

const createToken = (user) =>
  jwt.sign(
    {
      userId: user.id,
      role: user.role,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    }
  );

const validateInput = ({ riders, restaurants, customers, near, rider_capacity }) => {
  const validCount = (value) =>
    Number.isInteger(value) && value >= 0 && value <= 500;

  if (
    !validCount(riders) ||
    !validCount(restaurants) ||
    !validCount(customers)
  ) {
    const error = new Error(
      "riders, restaurants and customers must be integers between 0 and 500"
    );
    error.statusCode = 400;
    throw error;
  }

  if (
    !near ||
    !Number.isFinite(near.lat) ||
    !Number.isFinite(near.lng) ||
    near.lat < -90 ||
    near.lat > 90 ||
    near.lng < -180 ||
    near.lng > 180
  ) {
    const error = new Error("A valid near.lat and near.lng are required");
    error.statusCode = 400;
    throw error;
  }

  if (
    !Number.isInteger(rider_capacity) ||
    rider_capacity < 1 ||
    rider_capacity > 20
  ) {
    const error = new Error(
      "rider_capacity must be an integer between 1 and 20"
    );
    error.statusCode = 400;
    throw error;
  }
};

export const createEvalActors = async (input) => {
  if (process.env.EVAL_HOOKS_ENABLED !== "true") {
    const error = new Error("Not found");
    error.statusCode = 404;
    throw error;
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  const {
    riders,
    restaurants,
    customers,
    near,
    rider_capacity,
  } = input;

  validateInput(input);

  const passwordHash = await bcrypt.hash(randomUUID(), 12);

  const created = await prisma.$transaction(async (tx) => {
    const riderRecords = [];
    const restaurantRecords = [];
    const customerRecords = [];

    for (let i = 0; i < riders; i++) {
      const user = await tx.user.create({
        data: {
          name: `Eval Rider ${i + 1}`,
          email: `eval-rider-${randomUUID()}@example.test`,
          passwordHash,
          role: "RIDER",
          rider: {
            create: {
              capacity: rider_capacity,
              status: "AVAILABLE",
              activeOrderCount: 0,
              latitude: near.lat,
              longitude: near.lng,
              lastSeenAt: new Date(),
            },
          },
        },
        include: { rider: true },
      });

      riderRecords.push({
        id: user.rider.id,
        token: createToken(user),
        capacity: user.rider.capacity,
        latitude: near.lat,
        longitude: near.lng,
      });
    }

    for (let i = 0; i < restaurants; i++) {
      const user = await tx.user.create({
        data: {
          name: `Eval Restaurant ${i + 1}`,
          email: `eval-restaurant-${randomUUID()}@example.test`,
          passwordHash,
          role: "RESTAURANT",
          restaurant: {
            create: {
              name: `Eval Restaurant ${i + 1}`,
              address: "Evaluator test location",
              latitude: near.lat,
              longitude: near.lng,
            },
          },
        },
        include: { restaurant: true },
      });

      restaurantRecords.push({
        id: user.restaurant.id,
        token: createToken(user),
      });
    }

    for (let i = 0; i < customers; i++) {
      const user = await tx.user.create({
        data: {
          name: `Eval Customer ${i + 1}`,
          email: `eval-customer-${randomUUID()}@example.test`,
          passwordHash,
          role: "CUSTOMER",
        },
      });

      customerRecords.push({
        id: user.id,
        token: createToken(user),
      });
    }

    return {
      riders: riderRecords,
      restaurants: restaurantRecords,
      customers: customerRecords,
    };
  });

  // Seed the same Redis GEO index used by the dispatch worker.
  if (created.riders.length > 0) {
    const geoArgs = [];

    for (const rider of created.riders) {
      geoArgs.push(
        rider.longitude,
        rider.latitude,
        rider.id
      );
    }

    await redis.geoadd(GEO_KEY, ...geoArgs);
  }

  return {
    riders: created.riders.map(({ id, token, capacity }) => ({
      id,
      token,
      capacity,
    })),
    restaurants: created.restaurants,
    customers: created.customers,
  };
};
