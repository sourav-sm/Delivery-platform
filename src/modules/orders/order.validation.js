import { z } from "zod";

export const createOrderSchema = z.object({
  restaurantId: z.string().min(1, "Restaurant ID is required"),

  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1, "Menu item ID is required"),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1, "At least one item is required"),

  deliveryAddress: z.string().trim().min(5),

  deliveryLat: z.number().min(-90).max(90),

  deliveryLng: z.number().min(-180).max(180),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum([
    "ACCEPTED",
    "READY",
    "PICKED_UP",
    "DELIVERED",
    "CANCELLED",
]),
});