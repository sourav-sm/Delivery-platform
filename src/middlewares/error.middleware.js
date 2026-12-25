
export const errorMiddleware = (err, req, res, next) => {
  console.error("API Error:", {
    method: req.method,
    url: req.originalUrl,
    message: err.message,
  });

  // Use the status code provided by the service.
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal server error";

  // Handle Prisma errors.
  if (err.code === "P2002") {
    statusCode = 409;
    message = "A record with this value already exists";
  }

  if (err.code === "P2025") {
    statusCode = 404;
    message = "Requested record not found";
  }

  // Avoid exposing internal server details in production.
  if (statusCode >= 500 && process.env.NODE_ENV === "production") {
    message = "Internal server error";
  }

  return res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === "development" && statusCode >= 500
      ? { stack: err.stack }
      : {}),
  });
};
