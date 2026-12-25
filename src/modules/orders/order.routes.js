
import { Router } from "express";
import { createOrderController,updateOrderStatusController,getOrderByIdController } from "./order.controller.js";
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

// Restaurant, rider and customer can update status,
// but the service will enforce which transitions each role can perform.
router.post(
  "/:id/status",
  authenticate,
  authorizeRoles("CUSTOMER", "RESTAURANT", "RIDER", "ADMIN"),
  updateOrderStatusController
);

router.get(
  "/:id",
  authenticate,
  authorizeRoles("CUSTOMER", "RESTAURANT", "RIDER", "ADMIN"),
  getOrderByIdController
);

export default router;
