
import { prisma } from "../../src/config/db.js";
import { acceptRiderOffer } from "../../src/modules/riders/rider.offer.service.js";

describe("M4 - Dispatch concurrency", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test(
    "only one rider can accept the same order concurrently",
    async () => {
      const suffix = `${Date.now()}-${process.pid}`;

      const customerEmail = `customer-${suffix}@test.com`;
      const restaurantEmail = `restaurant-${suffix}@test.com`;
      const rider1Email = `rider1-${suffix}@test.com`;
      const rider2Email = `rider2-${suffix}@test.com`;

      let orderId;
      let rider1Id;
      let rider2Id;

      try {
        // 1. Create test users.
        const customer = await prisma.user.create({
          data: {
            name: "Test Customer",
            email: customerEmail,
            passwordHash: "test-hash",
            role: "CUSTOMER",
          },
        });

        const restaurantUser = await prisma.user.create({
          data: {
            name: "Test Restaurant Owner",
            email: restaurantEmail,
            passwordHash: "test-hash",
            role: "RESTAURANT",
          },
        });

        const rider1User = await prisma.user.create({
          data: {
            name: "Test Rider One",
            email: rider1Email,
            passwordHash: "test-hash",
            role: "RIDER",
          },
        });

        const rider2User = await prisma.user.create({
          data: {
            name: "Test Rider Two",
            email: rider2Email,
            passwordHash: "test-hash",
            role: "RIDER",
          },
        });

        // 2. Create restaurant.
        const restaurant = await prisma.restaurant.create({
          data: {
            userId: restaurantUser.id,
            name: "Test Restaurant",
            address: "Pune",
            latitude: 18.5912,
            longitude: 73.7389,
          },
        });

        // 3. Create two available riders.
        const now = new Date();

        const rider1 = await prisma.rider.create({
          data: {
            userId: rider1User.id,
            status: "AVAILABLE",
            capacity: 2,
            activeOrderCount: 0,
            latitude: 18.5912,
            longitude: 73.7389,
            lastSeenAt: now,
          },
        });

        const rider2 = await prisma.rider.create({
          data: {
            userId: rider2User.id,
            status: "AVAILABLE",
            capacity: 2,
            activeOrderCount: 0,
            latitude: 18.5913,
            longitude: 73.7390,
            lastSeenAt: now,
          },
        });

        rider1Id = rider1.id;
        rider2Id = rider2.id;

        // 4. Create a READY order.
        const order = await prisma.order.create({
          data: {
            customerId: customer.id,
            restaurantId: restaurant.id,
            idempotencyKey: `concurrency-${suffix}`,
            status: "READY",
            total: 250,
            deliveryAddress: "Pune",
            deliveryLat: 18.5912,
            deliveryLng: 73.7389,
          },
        });

        orderId = order.id;

        // 5. Give both riders an offer for the same order.
        const expiresAt = new Date(Date.now() + 60_000);

        const offer1 = await prisma.dispatchOffer.create({
          data: {
            orderId: order.id,
            riderId: rider1.id,
            status: "PENDING",
            expiresAt,
          },
        });

        const offer2 = await prisma.dispatchOffer.create({
          data: {
            orderId: order.id,
            riderId: rider2.id,
            status: "PENDING",
            expiresAt,
          },
        });

        // 6. Both riders attempt acceptance simultaneously.
        const results = await Promise.allSettled([
          acceptRiderOffer({
            riderId: rider1.id,
            userId: rider1User.id,
            offerId: offer1.id,
          }),

          acceptRiderOffer({
            riderId: rider2.id,
            userId: rider2User.id,
            offerId: offer2.id,
          }),
        ]);

        // 7. Verify exactly one request succeeded.
        const successfulRequests = results.filter(
          (result) => result.status === "fulfilled"
        );

        expect(successfulRequests).toHaveLength(1);

        // 8. Verify only one rider was assigned.
        const updatedOrder = await prisma.order.findUnique({
          where: { id: order.id },
        });

        expect(updatedOrder.assignedRiderId).toBeTruthy();

        expect([
          rider1.id,
          rider2.id,
        ]).toContain(updatedOrder.assignedRiderId);

        // 9. Verify total rider capacity incremented only once.
        const updatedRiders = await prisma.rider.findMany({
          where: {
            id: {
              in: [rider1.id, rider2.id],
            },
          },
        });

        const totalActiveOrders = updatedRiders.reduce(
          (total, rider) => total + rider.activeOrderCount,
          0
        );

        expect(totalActiveOrders).toBe(1);

        console.log("Concurrency test results:", {
          successfulRequests: successfulRequests.length,
          assignedRiderId: updatedOrder.assignedRiderId,
          totalActiveOrders,
        });
      } finally {
        // 10. Clean up temporary test records.
        if (orderId) {
          await prisma.dispatchOffer.deleteMany({
            where: { orderId },
          });

          await prisma.order.deleteMany({
            where: { id: orderId },
          });
        }

        if (rider1Id || rider2Id) {
          await prisma.rider.deleteMany({
            where: {
              id: {
                in: [rider1Id, rider2Id].filter(Boolean),
              },
            },
          });
        }

        await prisma.restaurant.deleteMany({
          where: {
            user: {
              email: restaurantEmail,
            },
          },
        });

        await prisma.user.deleteMany({
          where: {
            email: {
              in: [
                customerEmail,
                restaurantEmail,
                rider1Email,
                rider2Email,
              ],
            },
          },
        });
      }
    },
    30000
  );
});
