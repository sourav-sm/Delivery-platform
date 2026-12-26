import {
  acceptRiderOffer,
  getRiderOffers,
  rejectRiderOffer,
} from "./rider.offer.service.js";

export const getRiderOffersController = async (req, res, next) => {
  try {
    const offers = await getRiderOffers({
      riderId: req.params.id,
      userId: req.user.userId,
    });

    return res.status(200).json({
      offers,
    });
  } catch (error) {
    next(error);
  }
};


export const rejectRiderOfferController = async (req, res, next) => {
  try {
    const result = await rejectRiderOffer({
      riderId: req.params.id,
      offerId: req.params.offerId,
      userId: req.user.userId,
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