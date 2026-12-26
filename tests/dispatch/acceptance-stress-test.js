
import dotenv from "dotenv";

dotenv.config({ path: ".env.test", override: true });

const [{ prisma }, { acceptRiderOffer }] = await Promise.all([
  import("../../src/config/db.js"),
  import("../../src/modules/riders/rider.offer.service.js"),
]);

const runId = `accept-stress-${Date.now()}`;
const userIds = [];
const riderIds = [];
const orderIds = [];

const CENTER = { lat: 18.5912, lng: 73.7389 };
const RIDER_COUNT = 100;
const ORDER_COUNT = 300;


async function cleanup() {
  console.log("\nCleaning up...");

  if (orderIds.length) {
    await prisma.dispatchOffer.deleteMany({
      where: { orderId: { in: orderIds } },
    });

    await prisma.order.deleteMany({
      where: { id: { in: orderIds } },
    });
  }

  if (riderIds.length) {
    await prisma.rider.deleteMany({
      where: { id: { in: riderIds } },
    });
  }

  if (userIds.length) {
    await prisma.restaurant.deleteMany({
      where: { userId: { in: userIds } },
    });

    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
  }

  console.log("Cleanup completed.");
}


try {
  await prisma.$connect();

  console.log("Creating test actors...");

  const customer = await prisma.user.create({
    data: {
      name: `Stress Customer ${runId}`,
      email: `${runId}-customer@test.com`,
      passwordHash: "test-hash",
      role: "CUSTOMER",
    },
  });

  userIds.push(customer.id);

  const owner = await prisma.user.create({
    data: {
      name: `Stress Restaurant ${runId}`,
      email: `${runId}-restaurant@test.com`,
      passwordHash: "test-hash",
      role: "RESTAURANT",
    },
  });

  userIds.push(owner.id);

  const restaurant = await prisma.restaurant.create({
    data: {
      userId: owner.id,
      name: `Stress Restaurant ${runId}`,
      address: "Pune",
      latitude: CENTER.lat,
      longitude: CENTER.lng,
    },
  });

  const riderUsers = [];

  for (let i = 0; i < RIDER_COUNT; i++) {
    const user = await prisma.user.create({
      data: {
        name: `Stress Rider ${i}`,
        email: `${runId}-rider-${i}@test.com`,
        passwordHash: "test-hash",
        role: "RIDER",
      },
    });

    userIds.push(user.id);

    const rider = await prisma.rider.create({
      data: {
        userId: user.id,
        status: "AVAILABLE",
        capacity: 2,
        activeOrderCount: 0,
        latitude: CENTER.lat,
        longitude: CENTER.lng,
        lastSeenAt: new Date(),
      },
    });

    riderIds.push(rider.id);
    riderUsers.push({ riderId: rider.id, userId: user.id });
  }

  console.log("Creating READY orders...");

  for (let i = 0; i < ORDER_COUNT; i++) {
    const order = await prisma.order.create({
      data: {
        customerId: customer.id,
        restaurantId: restaurant.id,
        idempotencyKey: `${runId}-${i}`,
        status: "READY",
        total: 250,
        deliveryAddress: `Stress Address ${i}`,
        deliveryLat: CENTER.lat,
        deliveryLng: CENTER.lng,
      },
    });

    orderIds.push(order.id);
  }

  console.log("Creating pending offers...");

  // Each order gets one pending offer from a rider.
  // Spread offers evenly across riders.
  const riderById = new Map(
    riderUsers.map((rider) => [rider.riderId, rider])
  );

  await prisma.dispatchOffer.createMany({
    data: orderIds.map((orderId, index) => ({
      orderId,
      riderId: riderUsers[index % RIDER_COUNT].riderId,
      status: "PENDING",
      expiresAt: new Date(Date.now() + 120000),
    })),
  });

  const offers = await prisma.dispatchOffer.findMany({
    where: {
      orderId: { in: orderIds },
      status: "PENDING",
    },
    select: {
      id: true,
      orderId: true,
      riderId: true,
    },
  });

  console.log(`Attempting ${offers.length} concurrent acceptances...`);

  const start = Date.now();

 const results = [];

for (let i = 0; i < offers.length; i += 20) {
  const batch = offers.slice(i, i + 20);

  const batchResults = await Promise.all(
    batch.map(async (offer) => {
      const rider = riderById.get(offer.riderId);

      try {
        await acceptRiderOffer({
          riderId: offer.riderId,
          userId: rider.userId,
          offerId: offer.id,
        });

        return { success: true, orderId: offer.orderId };
      } catch (error) {
        return {
          success: false,
          orderId: offer.orderId,
          error: error.message,
        };
      }
    })
  );

  results.push(...batchResults);
}

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);

  const successful = results.filter((result) => result.success);
  const failed = results.filter((result) => !result.success);

  const failureReasons = failed.reduce((acc, result) => {
  const reason = result.error || "Unknown error";
  acc[reason] = (acc[reason] || 0) + 1;
  return acc;
}, {});

console.log("\nFailure reasons:");
console.table(failureReasons);

  const assignedOrders = await prisma.order.findMany({
    where: {
      id: { in: orderIds },
      assignedRiderId: { not: null },
    },
    select: {
      id: true,
      assignedRiderId: true,
    },
  });

  const riderStats = await prisma.rider.findMany({
    where: { id: { in: riderIds } },
    select: {
      id: true,
      capacity: true,
      activeOrderCount: true,
    },
  });

  const overCapacity = riderStats.filter(
    (rider) => rider.activeOrderCount > rider.capacity
  );

  const duplicateAssignments =
    assignedOrders.length !==
    new Set(assignedOrders.map((order) => order.id)).size;

  console.log("\n========== ACCEPTANCE STRESS RESULTS ==========");
  console.log(`Riders: ${RIDER_COUNT}`);
  console.log(`Orders: ${ORDER_COUNT}`);
  console.log(`Offers attempted: ${offers.length}`);
  console.log(`Successful acceptances: ${successful.length}`);
  console.log(`Rejected acceptances: ${failed.length}`);
  console.log(`Assigned orders in DB: ${assignedOrders.length}`);
  console.log(`Elapsed time: ${elapsed}s`);
  console.log(`Maximum theoretical capacity: ${RIDER_COUNT * 2}`);
  console.log(`Over-capacity riders: ${overCapacity.length}`);
  console.log(`Duplicate order assignments: ${duplicateAssignments}`);
  console.log("================================================");

  if (overCapacity.length || duplicateAssignments) {
    throw new Error("DISPATCH CONCURRENCY INVARIANT FAILED");
  }

  console.log("PASS: No rider exceeded capacity.");
  console.log("PASS: No order was assigned more than once.");
} catch (error) {
  console.error("Stress test failed:", error);
  process.exitCode = 1;
} finally {
  try {
    await cleanup();
  } catch (error) {
    console.error("Cleanup failed:", error);
    process.exitCode = 1;
  }

  await prisma.$disconnect();
}
