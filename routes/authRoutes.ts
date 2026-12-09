import express from "express";
import authController from "../controllers/authController";
import verifyToken from "../middleware/verifyToken";
import { authenticationLimiter } from "../middleware/rateLimiters";

const router = express.Router();

router.post("/register", authenticationLimiter, authController.registerUser);

router.post("/login", authenticationLimiter, authController.loginUser);

router.post("/google", authenticationLimiter, authController.googleSignIn);

router.get("/profile", verifyToken, authController.getUserInfo);

export default router;
