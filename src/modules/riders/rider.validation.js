
import { z } from "zod";

export const updateRiderLocationSchema = z.object({
  latitude: z.number()
    .min(-90, "Latitude must be at least -90")
    .max(90, "Latitude must not exceed 90"),

  longitude: z.number()
    .min(-180, "Longitude must be at least -180")
    .max(180, "Longitude must not exceed 180"),
});
