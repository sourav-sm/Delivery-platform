
import { handlePaymentWebhook } from "./payment.service.js";

export const paymentWebhookController = async (req, res, next) => {
  try {
    const result = await handlePaymentWebhook(req);

    return res.status(200).json({
      success: true,
      message: "Payment webhook processed",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
