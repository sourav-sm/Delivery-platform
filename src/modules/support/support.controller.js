
import { askSupport } from "./support.service.js";
import { getDelayedOrders } from "./support.tools.js";

export const askSupportController = async (req, res, next) => {
  try {
    const { question, orderId } = req.body;

    const result = await askSupport({
      question,
      orderId,
      customerId: req.user.userId,
    });

    return res.status(200).json({
      success: true,
      message: "Support response generated successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};


export const getDelayedOrdersController = async (req, res, next) => {
  try {
    const result = await getDelayedOrders();

    return res.status(200).json({
      success: true,
      message: "Delayed orders retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

