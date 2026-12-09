import express from "express";
import portfolioController from "../controllers/portfolioController";
import upload from "../middleware/upload";
import verifyToken from "../middleware/verifyToken";
import {
  contactLimiter,
  responseEmailVerificationLimiter,
  uploadLimiter,
  writeLimiter,
} from "../middleware/rateLimiters";

const router = express.Router();

router.post("/", verifyToken, writeLimiter, portfolioController.updateProfile);

router.patch(
  "/contact-settings",
  verifyToken,
  responseEmailVerificationLimiter,
  portfolioController.saveResponseEmail,
);

router.post(
  "/contact-settings/verify",
  verifyToken,
  writeLimiter,
  portfolioController.verifyResponseEmail,
);

router.post(
  "/contact-settings/test",
  verifyToken,
  contactLimiter,
  portfolioController.sendTestContactInquiry,
);

router.patch(
  "/portfolio-design",
  verifyToken,
  writeLimiter,
  portfolioController.updatePortfolioDesign,
);

router.post(
  "/public/contact/:username",
  contactLimiter,
  portfolioController.sendPublicContactInquiry,
);

router.post(
  "/edit-profile-image",
  verifyToken,
  uploadLimiter,
  upload,
  portfolioController.editProfileImage,
);

router.get("/profile/:username", portfolioController.getPortfolioPreview);

router.get(
  "/profile/:username/design",
  portfolioController.getPortfolioPreviewDesign,
);

router.get("/", verifyToken, portfolioController.getUserPortfolio);

router.get(
  "/contact-settings/:username",
  portfolioController.getPublicContactSettings,
);

router.post(
  "/add-collection",
  verifyToken,
  writeLimiter,
  portfolioController.addCollection,
);

router.post(
  "/edit-collection",
  verifyToken,
  writeLimiter,
  portfolioController.editCollection,
);

router.post(
  "/collection-visibility",
  verifyToken,
  writeLimiter,
  portfolioController.updateCollectionVisibility,
);

router.post(
  "/reorder-collections",
  verifyToken,
  writeLimiter,
  portfolioController.reorderCollections,
);

router.post(
  "/delete-collection",
  verifyToken,
  writeLimiter,
  portfolioController.deleteCollection,
);

router.post(
  "/add-card",
  verifyToken,
  writeLimiter,
  portfolioController.addCard,
);

router.post(
  "/edit-card",
  verifyToken,
  writeLimiter,
  portfolioController.editCard,
);

router.post(
  "/delete-card",
  verifyToken,
  writeLimiter,
  portfolioController.deleteCard,
);

router.post(
  "/save-about",
  verifyToken,
  writeLimiter,
  portfolioController.saveAbout,
);

router.post(
  "/add-position",
  verifyToken,
  writeLimiter,
  portfolioController.addPosition,
);

router.post(
  "/delete-position",
  verifyToken,
  writeLimiter,
  portfolioController.deletePosition,
);

router.post(
  "/edit-position",
  verifyToken,
  writeLimiter,
  portfolioController.editPosition,
);

router.post(
  "/add-education",
  verifyToken,
  writeLimiter,
  portfolioController.addEducation,
);

router.post(
  "/delete-education",
  verifyToken,
  writeLimiter,
  portfolioController.deleteEducation,
);

router.post(
  "/edit-education",
  verifyToken,
  writeLimiter,
  portfolioController.editEducation,
);

router.post(
  "/add-service",
  verifyToken,
  writeLimiter,
  portfolioController.addService,
);

router.post(
  "/delete-service",
  verifyToken,
  writeLimiter,
  portfolioController.deleteService,
);

router.post(
  "/edit-service",
  verifyToken,
  writeLimiter,
  portfolioController.editService,
);

router.post(
  "/upload-image",
  verifyToken,
  uploadLimiter,
  upload,
  portfolioController.uploadImage,
);

router.post(
  "/delete-image",
  verifyToken,
  writeLimiter,
  portfolioController.deleteImage,
);

export default router;
