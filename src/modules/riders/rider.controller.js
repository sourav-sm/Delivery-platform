
import { updateRiderLocationSchema } from "./rider.validation.js";
import { updateRiderLocation } from "./rider.service.js";

export const updateRiderLocationController = async (req, res, next) => {
  try {
    const validationResult = updateRiderLocationSchema.safeParse(req.body);

    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: validationResult.error.issues,
      });
    }

    const rider = await updateRiderLocation({
      riderId: req.params.id,
      userId: req.user.userId,
      latitude: validationResult.data.latitude,
      longitude: validationResult.data.longitude,
    });

    return res.status(200).json({
      success: true,
      message: "Rider location updated successfully",
      data: rider,
    });
  } catch (error) {
    next(error);
  }
};
