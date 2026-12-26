
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Verify payment webhook signature
const verifyWebhookSignature = (req) => {
  const signatureHeader = req.headers["x-signature"];

  if (!signatureHeader || !req.rawBody) {
    throw createError("Missing webhook signature or raw body", 401);
  }

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const [key, value] = part.trim().split("=");
      return [key, value];
    })
  );

  const timestamp = parts.t;
  const receivedSignature = parts.v1;

  if (!timestamp || !receivedSignature || !/^\d+$/.test(timestamp)) {
    throw createError("Invalid signature header", 401);
  }

  // Reject signatures older than 5 minutes
  const age = Math.abs(Date.now() - Number(timestamp) * 1000);

  if (age > 5 * 60 * 1000) {
    throw createError("Webhook timestamp expired", 401);
  }

  const secret = process.env.PAYMENT_WEBHOOK_SECRET;

  if (!secret) {
    throw createError("Webhook secret is not configured", 500);
  }

  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(req.rawBody)
    .digest("hex");

  const expectedBuffer = Buffer.from(expectedSignature, "hex");
  const receivedBuffer = Buffer.from(receivedSignature, "hex");

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw createError("Invalid webhook signature", 401);
  }
};

export const handlePaymentWebhook = async (req) => {
  verifyWebhookSignature(req);

  const event = req.body;

  if (
    !event?.id ||
    event.type !== "payment.succeeded" ||
    !event.data?.order_id ||
    event.data.amount === undefined
  ) {
    throw createError("Invalid payment webhook payload", 400);
  }

  let amount;

  try {
    amount = new Prisma.Decimal(event.data.amount);
  } catch {
    throw createError("Invalid payment amount", 400);
  }

  if (!amount.isFinite() || amount.lte(0)) {
    throw createError("Invalid payment amount", 400);
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        // Check whether this event was already processed
        const existingEvent = await tx.paymentWebhookEvent.findUnique({
          where: { id: event.id },
        });

        if (existingEvent) {
          return {
            received: true,
            duplicate: true,
          };
        }

        const order = await tx.order.findUnique({
          where: { id: event.data.order_id },
          include: { payment: true },
        });

        if (!order || !order.payment) {
          throw createError("Order or payment not found", 404);
        }

        if (!amount.equals(order.total) ||
            !amount.equals(order.payment.amount)) {
          throw createError("Payment amount does not match order total", 400);
        }

        if (order.payment.status !== "PENDING") {
          throw createError("Payment is not pending", 409);
        }

        await tx.paymentWebhookEvent.create({
          data: {
            id: event.id,
            orderId: order.id,
            eventType: event.type,
            payload: event,
          },
        });

        await tx.payment.update({
          where: { orderId: order.id },
          data: {
            status: "SUCCESS",
            providerPaymentId: event.id,
          },
        });

        return {
          received: true,
          duplicate: false,
          orderId: order.id,
          paymentStatus: "SUCCESS",
        };
      },
      {
        isolationLevel: "Serializable",
      }
    );
  } catch (error) {
    if (error.code === "P2002") {
      return {
        received: true,
        duplicate: true,
      };
    }

    throw error;
  }
};
