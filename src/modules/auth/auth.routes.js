
import express from "express";
import { register, login , getMe } from "./auth.controller.js";

import { authenticate,authorizeRoles } from "../../middlewares/auth.middleware.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);

//protected route
router.get("/me",authenticate,getMe);
router.get(
  "/admin-test",
  authenticate,
  authorizeRoles("ADMIN"),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: "Admin access granted",
      user: req.user
    });
  }
);
export default router;
