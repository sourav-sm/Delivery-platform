import { Queue } from "bullmq";
import { redis } from "../../config/redis.js";

export const offerQueue = new Queue("offer-expiration", {
  connection: redis,
});