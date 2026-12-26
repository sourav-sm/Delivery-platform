
import "dotenv/config";
import crypto from "crypto";

const API_URL = "http://localhost:3000/api/payments/webhook";

const orderId = process.argv[2];
const amount = process.argv[3];

if (!orderId || !amount) {
  console.error(
    "Usage: node src/scripts/mock-payment-provider.js <orderId> <amount>"
  );
  process.exit(1);
}

const secret = process.env.PAYMENT_WEBHOOK_SECRET;

if (!secret) {
  throw new Error("PAYMENT_WEBHOOK_SECRET is missing in .env");
}

const payload = {
  id: `pay_evt_${crypto.randomUUID()}`,
  type: "payment.succeeded",
  data: {
    order_id: orderId,
    amount,
  },
};

// Keep the exact raw body for signature generation
const rawBody = JSON.stringify(payload);

const timestamp = Math.floor(Date.now() / 1000);

const signature = crypto
  .createHmac("sha256", secret)
  .update(`${timestamp}.`)
  .update(rawBody)
  .digest("hex");

try {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Signature": `t=${timestamp},v1=${signature}`,
    },
    body: rawBody,
  });

  const result = await response.json();

  console.log("HTTP Status:", response.status);
  console.log("Webhook Response:", result);
} catch (error) {
  console.error("Webhook request failed:", error.message);
}
