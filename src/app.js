import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import authRoutes from "./modules/auth/auth.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan("dev"));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/orders", orderRoutes);

app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Delivery platform API is running"
    });
});

export default app;