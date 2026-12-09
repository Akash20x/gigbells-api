import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import connectDB from "./config/db";
import { allowedCorsOrigins, jwtSecret } from "./config/environment";

import authRoutes from "./routes/authRoutes";
import portfolioRoutes from "./routes/portfolioRoutes";

require("dotenv").config();

jwtSecret();
void connectDB();

const app = express();
const isProduction = process.env.NODE_ENV === "production";
const allowedOrigins = allowedCorsOrigins();

if (isProduction) {
  app.set("trust proxy", 1);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin))
        return callback(null, true);
      return callback(new Error("Origin is not allowed by CORS"));
    },
  }),
);

app.use(express.urlencoded({ extended: true, limit: "64kb" }));
app.use(express.json({ limit: "1mb" }));

// Routes
app.use("/api/auth", authRoutes);
app.use("/api", portfolioRoutes);

app.get("/", (req, res) => {
  res.status(200).json("Welcome to the portfolio builder API");
});

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (
    error instanceof SyntaxError &&
    "status" in error &&
    error.status === 400
  ) {
    return res.status(400).json({ message: "Invalid JSON request body" });
  }

  if (
    error instanceof Error &&
    error.message === "Origin is not allowed by CORS"
  ) {
    return res.status(403).json({ message: "Origin is not allowed" });
  }

  if (error instanceof Error && error.name === "MulterError") {
    return res.status(413).json({ message: "The uploaded file is too large" });
  }

  console.error("Unhandled request error", error);
  return res.status(500).json({ message: "Unexpected server error" });
};

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}`);
  });
}

export default app;
