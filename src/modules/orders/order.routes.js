
import { Router } from "express";
import { createOrderController,updateOrderStatusController } from "./order.controller.js";
import {
  authenticate,
  authorizeRoles,
} from "../../middlewares/auth.middleware.js";

const router = Router();

// Create a new order (customers only)
router.post(
  "/",
  authenticate,
  authorizeRoles("CUSTOMER"),
  createOrderController
);

// Restaurant updates order status
router.post(
  "/:id/status",
  authenticate,
  authorizeRoles("RESTAURANT"),
  updateOrderStatusController
);

export default router;
