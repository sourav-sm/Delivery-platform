
import { Router } from "express";
import { paymentWebhookController } from "./payment.controller.js";

const router = Router();

router.post("/webhook", paymentWebhookController);

export default router;
