
import dotenv from "dotenv";

dotenv.config({ path: ".env.test", override: true });

// Import only after loading the test environment.
const [{ prisma }, { redis }, { dispatchQueue }, { QueueEvents }] =
  await Promise.all([
    import("../../src/config/db.js"),
    import("../../src/config/redis.js"),
    import("../../src/modules/dispatch/dispatch.queue.js"),
    import("bullmq"),
  ]);

const RIDER_COUNT = 100;
const ORDER_COUNT = 300;
const GEO_KEY = "riders:locations";

const center = {
  lat: 18.5912,
  lng: 73.7389,
};

const runId = `load-${Date.now()}`;

const userIds = [];
const riderIds = [];
const orderIds = [];

const queueEvents = new QueueEvents("order-dispatch", {
  connection: redis.duplicate(),
});

async function inBatches(items, batchSize, callback) {
  for (let i = 0; i < items.length; i += batchSize) {
    await Promise.all(items.slice(i, i + batchSize).map(callback));
  }
}

async function cleanup() {
  console.log("\nCleaning up test data...");

  if (riderIds.length > 0) {
    await redis.zrem(GEO_KEY, ...riderIds);
  }

  if (orderIds.length > 0) {
    await prisma.dispatchOffer.deleteMany({
      where: { orderId: { in: orderIds } },
    });

    await prisma.order.deleteMany({
      where: { id: { in: orderIds } },
    });
  }

  if (riderIds.length > 0) {
    await prisma.rider.deleteMany({
      where: { id: { in: riderIds } },
    });
  }

  if (userIds.length > 0) {
    await prisma.restaurant.deleteMany({
      where: { userId: { in: userIds } },
    });

    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
  }

  console.log("Test data cleanup completed.");
}

try {
  await prisma.$connect();
  await redis.ping();
  await queueEvents.waitUntilReady();

  console.log("Connected to test database and Redis.");
  console.log(`Creating ${RIDER_COUNT} riders...`);

  // Create customer.
  const customer = await prisma.user.create({
    data: {
      name: `Load Customer ${runId}`,
      email: `${runId}-customer@test.com`,
      passwordHash: "load-test-password-hash",
      role: "CUSTOMER",
    },
  });

  userIds.push(customer.id);

  // Create restaurant owner.
  const owner = await prisma.user.create({
    data: {
      name: `Load Restaurant Owner ${runId}`,
      email: `${runId}-restaurant@test.com`,
      passwordHash: "load-test-password-hash",
      role: "RESTAURANT",
    },
  });

  userIds.push(owner.id);

  const restaurant = await prisma.restaurant.create({
    data: {
      userId: owner.id,
      name: `Load Test Restaurant ${runId}`,
      address: "Pune, Maharashtra",
      latitude: center.lat,
      longitude: center.lng,
      isActive: true,
    },
  });

  // Create riders.
  const riderRecords = [];

  for (let i = 0; i < RIDER_COUNT; i++) {
    const riderUser = await prisma.user.create({
      data: {
        name: `Load Rider ${i} ${runId}`,
        email: `${runId}-rider-${i}@test.com`,
        passwordHash: "load-test-password-hash",
        role: "RIDER",
      },
    });

    userIds.push(riderUser.id);

    // Spread riders within approximately 500 metres.
    const latitude = center.lat + (i % 10) * 0.0005;
    const longitude = center.lng + Math.floor(i / 10) * 0.0005;

    const rider = await prisma.rider.create({
      data: {
        userId: riderUser.id,
        status: "AVAILABLE",
        capacity: 2,
        activeOrderCount: 0,
        latitude,
        longitude,
        lastSeenAt: new Date(),
      },
    });

    riderIds.push(rider.id);

    riderRecords.push({
      id: rider.id,
      latitude,
      longitude,
    });
  }

  console.log(`${riderIds.length} riders created.`);

  // Add rider locations to Redis GEO.
  const pipeline = redis.pipeline();

  for (const rider of riderRecords) {
    pipeline.geoadd(
      GEO_KEY,
      rider.longitude,
      rider.latitude,
      rider.id
    );
  }

  await pipeline.exec();

  console.log("Rider locations added to Redis GEO.");

  // Create READY orders.
  console.log(`Creating ${ORDER_COUNT} READY orders...`);

  await inBatches(
    Array.from({ length: ORDER_COUNT }, (_, index) => index),
    20,
    async (index) => {
      const order = await prisma.order.create({
        data: {
          customerId: customer.id,
          restaurantId: restaurant.id,
          idempotencyKey: `${runId}-order-${index}`,
          status: "READY",
          total: 250,
          deliveryAddress: `Load Test Address ${index}, Pune`,
          deliveryLat: center.lat + (index % 5) * 0.0001,
          deliveryLng: center.lng + (index % 5) * 0.0001,
        },
      });

      orderIds.push(order.id);
    }
  );

  console.log(`${orderIds.length} orders created.`);

  // Enqueue dispatch jobs.
  console.log("Enqueuing dispatch jobs...");

  const startTime = Date.now();

  const jobs = await dispatchQueue.addBulk(
    orderIds.map((orderId) => ({
      name: "dispatch-order",
      data: { orderId },
      opts: {
        jobId: `${runId}-${orderId}`,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    }))
  );

  console.log(`${jobs.length} dispatch jobs enqueued.`);

  // Wait for the initial dispatch jobs to complete.
  await Promise.all(
    jobs.map((job) => job.waitUntilFinished(queueEvents, 120000))
  );

  const elapsedSeconds = (Date.now() - startTime) / 1000;

  // Count offers generated for these orders.
  const offers = await prisma.dispatchOffer.findMany({
    where: {
      orderId: { in: orderIds },
    },
    select: {
      orderId: true,
      riderId: true,
      status: true,
    },
  });

  const ordersWithOffers = new Set(
    offers.map((offer) => offer.orderId)
  );

  const pendingOffers = offers.filter(
    (offer) => offer.status === "PENDING"
  ).length;

  console.log("\n========== LOAD TEST RESULTS ==========");

  console.log(`Riders created: ${riderIds.length}`);
  console.log(`Orders created: ${orderIds.length}`);
  console.log(`Jobs completed: ${jobs.length}`);
  console.log(`Orders with offers: ${ordersWithOffers.size}`);
  console.log(`Offer records: ${offers.length}`);
  console.log(`Currently pending offers: ${pendingOffers}`);
  console.log(`Dispatch processing time: ${elapsedSeconds.toFixed(2)} seconds`);

  console.log(
    `Average job completion throughput: ${(jobs.length / elapsedSeconds).toFixed(2)} jobs/sec`
  );

  console.log("=======================================\n");
} catch (error) {
  console.error("Load test failed:", error);
  process.exitCode = 1;
} finally {
  try {
    await cleanup();
  } catch (cleanupError) {
    console.error("Cleanup error:", cleanupError);
    process.exitCode = 1;
  }

  await queueEvents.close();
  await dispatchQueue.close();
  await redis.quit();
  await prisma.$disconnect();
}
