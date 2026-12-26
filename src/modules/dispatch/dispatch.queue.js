import { Queue } from "bullmq";
import { redis } from "../../config/redis.js";

export const dispatchQueue = new Queue("order-dispatch", {
  connection: redis,
  concurrency: 10,
});