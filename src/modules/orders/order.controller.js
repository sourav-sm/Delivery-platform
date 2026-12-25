
import { createOrderSchema } from "./order.validation.js";
import { createOrder } from "./order.service.js";
import { updateOrderStatusSchema } from "./order.validation.js";
import { updateOrderStatus } from "./order.service.js";
import { getOrderById } from "./order.service.js";

export const createOrderController = async (req, res, next) => {
  try {
    // 1. Get Idempotency-Key from request headers
    const idempotencyKey = req.get("Idempotency-Key");

    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        message: "Idempotency-Key header is required",
      });
    }

    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Idempotency-Key must be between 8 and 128 characters",
      });
    }

    // 2. Validate request body
    const validationResult = createOrderSchema.safeParse(req.body);

    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    // 3. Call order service
    const result = await createOrder({
      customerId: req.user.userId,
      idempotencyKey,
      payload: validationResult.data,
    });

    // 4. Return response
    return res.status(result.created ? 201 : 200).json({
      success: true,
      message: result.created
        ? "Order created successfully"
        : "Existing order returned",
      data: result.order,
    });
  } catch (error) {
    next(error);
  }
};


export const updateOrderStatusController = async (
  req,
  res,
  next
) => {
  try {
    const validationResult = updateOrderStatusSchema.safeParse(
      req.body
    );

    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: validationResult.error.issues,
      });
    }

    const order = await updateOrderStatus({
      orderId: req.params.id,
      userId: req.user.userId,
      role:req.user.role,
      status: validationResult.data.status,
    });

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderByIdController = async (req, res, next) => {
  try {
    const order = await getOrderById({
      orderId: req.params.id,
      userId: req.user.userId,
      role: req.user.role,
    });

    return res.status(200).json({
      success: true,
      message: "Order fetched successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};