import "dotenv/config";
import app from "./app.js";
import { connectDB, prisma } from "./config/db.js";
import { initializeSocket } from "./realtime/socket.js";
import { createServer } from "node:http";

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    await connectDB();

    //create HTTP server
    const httpServer=createServer(app);
    
    //initilise socket
    initializeSocket(httpServer);

    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });

    const shutdown = async () => {
      console.log("Shutting down server...");

      httpServer.close(async () => {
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
