// require("dotenv").config();

// const app = require("./app");
// const {connectDB}=require('./config/db');
// const PORT = process.env.PORT || 5000;

// const startServer=async()=>{
//     try {
//         await connectDB();
//         app.listen(PORT, () => {
//              console.log(`Server running on port ${PORT}`);
//         });
//     } catch (error) {
//         console.error("server startup failed: ",error);
//         process.exit(1);
//     }
// }

// startServer();



import "dotenv/config";
import app from "./app.js";
import { connectDB, prisma } from "./config/db.js";

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });

    const shutdown = async () => {
      console.log("Shutting down server...");

      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

  } catch (error) {
    console.error("Application startup failed:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
};

startServer();
