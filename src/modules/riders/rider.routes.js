
import { Router } from "express";

import { updateRiderLocationController } from "./rider.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../../middlewares/auth.middleware.js";

const router = Router();

// Rider sends their current GPS location
router.post(
  "/:id/location",
  authenticate,
  authorizeRoles("RIDER"),
  updateRiderLocationController
);

export default router;
