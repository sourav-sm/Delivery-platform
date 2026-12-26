
import { Router } from "express";
import { createEvalActorsController } from "./eval.controller.js";

const router = Router();

router.post("/actors", createEvalActorsController);

export default router;
