
import { Router } from "express";
import { updateRiderLocationController } from "./rider.controller.js";
import { acceptRiderOffer } from "./rider.offer.service.js";
import {
  getRiderOffersController,
} from "./rider.offer.controller.js";
import {
  rejectRiderOfferController,
} from "./rider.offer.controller.js";

export const acceptRiderOfferController = async (req, res, next) => {
  try {
    const { id: riderId, offerId } = req.params;
    const userId = req.user.userId;

    const result = await acceptRiderOffer({
      riderId,
      userId,
      offerId,
    });

    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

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

router.post(
  "/:id/offers/:offerId/accept",
  authenticate,
  authorizeRoles("RIDER"),
  acceptRiderOfferController
);

router.get(
  "/:id/offers",
  authenticate,
  authorizeRoles("RIDER"),
  getRiderOffersController
);

router.post(
  "/:id/offers/:offerId/reject",
  authenticate,
  authorizeRoles("RIDER"),
  rejectRiderOfferController
);

export default router;
