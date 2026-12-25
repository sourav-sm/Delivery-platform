
import { Queue } from "bullmq";
import { redis } from "../../config/redis.js";

export const riderQueue = new Queue("rider-monitoring", {
  connection: redis,
});
