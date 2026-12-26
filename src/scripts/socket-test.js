
import "dotenv/config";
import { io } from "socket.io-client";

const API_URL = "http://localhost:3000";

const token = process.env.CUSTOMER_TOKEN;
const orderId = process.env.TEST_ORDER_ID;

if (!token || !orderId) {
  console.error("CUSTOMER_TOKEN and TEST_ORDER_ID are required");
  process.exit(1);
}

const socket = io(API_URL, {
  auth: { token },
  reconnection: false,
  timeout: 5000,
});

socket.on("connect", () => {
  console.log("Customer connected:", socket.id);

  socket.emit("join_order", orderId, (response) => {
    console.log("Subscription response:", response);

    if (!response?.success) {
      console.error("Order subscription failed");
      socket.disconnect();
      process.exitCode = 1;
      return;
    }

    console.log("Successfully subscribed to order.");
    console.log("Waiting for live tracking events...");
  });
});

socket.on("rider_location_updated", (data) => {
  console.log("\nLive rider location received:");
  console.log(data);
});

socket.on("order_status_updated", (data) => {
  console.log("\nLive order status received:");
  console.log(data);
});

socket.on("connect_error", (error) => {
  console.error("Socket connection failed:", error.message);
  process.exitCode = 1;
  socket.disconnect();
});

process.on("SIGINT", () => {
  socket.disconnect();
  process.exit(0);
});
