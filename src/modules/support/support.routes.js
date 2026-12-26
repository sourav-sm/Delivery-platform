
import { Router } from "express";

import {
  authenticate,
  authorizeRoles,
} from "../../middlewares/auth.middleware.js";

import {
  askSupportController,
  getDelayedOrdersController,
} from "./support.controller.js";

const router = Router();

// Customer AI support
router.post(
  "/ask",
  authenticate,
  authorizeRoles("CUSTOMER"),
  askSupportController
);

// Operations dashboard: retrieve delayed orders
router.get(
  "/delayed-orders",
  authenticate,
  authorizeRoles("ADMIN"),
  getDelayedOrdersController
);

export default router;
