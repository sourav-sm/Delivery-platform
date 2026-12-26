import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import authRoutes from "./modules/auth/auth.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import riderRoutes from './modules/riders/rider.routes.js';
import paymentRoutes from "./modules/payments/payment.routes.js";
import supportRoutes from "./modules/support/support.routes.js";
import evalRoutes from "./modules/eval/eval.routes.js";
import swaggerUi from "swagger-ui-express";
import { openapiSpecification } from "./config/swagger.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(morgan("dev"));
//health check
app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Delivery platform API is running"
    });
});


app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/orders", orderRoutes);
//required format
app.use("/api/orders", orderRoutes);
app.use("/api/riders",riderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/eval", evalRoutes);
app.use(
  "/docs",
  swaggerUi.serve,
  swaggerUi.setup(openapiSpecification)
);

// Centralized error handler - MUST be last
app.use(errorMiddleware);
export default app;