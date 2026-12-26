
import { createEvalActors } from "./eval.service.js";

export const createEvalActorsController = async (req, res, next) => {
  try {
    const result = await createEvalActors(req.body);

    return res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};
