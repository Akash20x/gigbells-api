import { Request, Response } from "express";
import Profile from "../models/profileModel";
import User from "../models/userModel";
import Portfolio from "../models/portfolioModel";
import { v2 as cloudinary } from "cloudinary";
import axios from "axios";
import { createHmac, randomInt, timingSafeEqual } from "crypto";
import Media from "../models/mediaModel";
import {
  contactInquirySchema,
  emailSchema,
  htmlSchema,
  urlSchema,
  verificationCodeSchema,
} from "../utils/validation";
import { getUserIDFromToken, getUserNameFromToken } from "../utils/user";
import { isPortfolioDesign } from "../utils/portfolioDesigns";
import { getErrorMessage } from "../utils/error";
import { jwtSecret } from "../config/environment";

const routeUserName = (value: string | string[] | undefined) =>
  typeof value === "string" && value.trim() ? value : null;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const sanitizeCard = (card: any) => {
  if (!card || typeof card !== "object") return null;
  if (
    ![card.url, card.subPage?.link?.code, card.subPage?.link?.live].every(
      (url) => urlSchema.safeParse(url || "").success,
    )
  ) {
    return null;
  }

  const body = htmlSchema.safeParse(card.body || "");
  const description = htmlSchema.safeParse(card.subPage?.description || "");
  const functionality = htmlSchema.safeParse(card.subPage?.functionality || "");
  if (!body.success || !description.success || !functionality.success)
    return null;

  const mediaKind =
    card.mediaKind === "image" || card.mediaKind === "gif"
      ? card.mediaKind
      : undefined;

  return {
    ...card,
    bodyPos:
      card.bodyPos === "top" || card.bodyPos === "bottom"
        ? card.bodyPos
        : undefined,
    mediaKind,
    body: body.data,
    subPage: {
      ...card.subPage,
      description: description.data,
      functionality: functionality.data,
    },
  };
};

const hashResponseEmailVerificationCode = (code: string) =>
  createHmac("sha256", jwtSecret()).update(code).digest("hex");

const uploadBufferToCloudinary = (buffer: Buffer, folder: string) =>
  new Promise<{ public_id: string; secure_url: string }>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image" },
      (error, result) => {
        if (error) return reject(error);
        if (!result)
          return reject(
            new Error("Cloudinary did not return an upload result."),
          );
        return resolve({
          public_id: result.public_id,
          secure_url: result.secure_url,
        });
      },
    );

    uploadStream.end(buffer);
  });

const updateProfile = async (req: Request, res: Response) => {
  try {
    const { name, description, skills, location, social } = req.body;
    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to update the profile" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      {
        name: typeof name === "string" ? name.trim().slice(0, 100) : name,
        description:
          typeof description === "string"
            ? description.trim().slice(0, 1_000)
            : description,
        skills: Array.isArray(skills)
          ? skills.filter((skill) => typeof skill === "string").slice(0, 30)
          : [],
        location:
          typeof location === "string"
            ? location.trim().slice(0, 120)
            : location,
        social: Array.isArray(social)
          ? social
              .filter(
                (item) =>
                  item &&
                  typeof item.link === "string" &&
                  urlSchema.safeParse(item.link).success,
              )
              .slice(0, 10)
          : [],
      },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    const profile = {
      name: updatedProfile.name,
      description: updatedProfile.description,
      skills: updatedProfile.skills,
      location: updatedProfile.location,
      social: updatedProfile.social,
    };

    return res.status(200).json(profile);
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const saveResponseEmail = async (req: Request, res: Response) => {
  const emailResult = emailSchema.safeParse(req.body?.responseEmail);
  if (!emailResult.success) {
    return res.status(400).json({ message: "Enter a valid response email." });
  }

  try {
    const userName = getUserNameFromToken(req);
    if (!userName) {
      return res
        .status(401)
        .json({ message: "Sign in to save a response email." });
    }

    const {
      EMAILJS_SERVICE_ID,
      EMAILJS_VERIFICATION_TEMPLATE_ID,
      EMAILJS_PUBLIC_KEY,
      EMAILJS_PRIVATE_KEY,
    } = process.env;
    if (
      !EMAILJS_SERVICE_ID ||
      !EMAILJS_VERIFICATION_TEMPLATE_ID ||
      !EMAILJS_PUBLIC_KEY ||
      !EMAILJS_PRIVATE_KEY
    ) {
      return res.status(503).json({
        message: "Response email verification is not configured yet.",
      });
    }

    const profile = await Profile.findOne({ userName });

    if (!profile) {
      return res.status(404).json({ message: "Profile not found." });
    }

    if (
      profile.responseEmail === emailResult.data &&
      profile.responseEmailVerified
    ) {
      return res.status(200).json({
        responseEmail: profile.responseEmail,
        responseEmailVerified: true,
        pendingResponseEmail: "",
      });
    }

    const verificationCode = randomInt(100_000, 1_000_000).toString();
    const verificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    profile.pendingResponseEmail = emailResult.data;
    profile.responseEmailVerificationCodeHash =
      hashResponseEmailVerificationCode(verificationCode);
    profile.responseEmailVerificationExpiresAt = verificationExpiresAt;
    profile.responseEmailVerificationAttempts = 0;
    await profile.save();

    try {
      await axios.post(
        "https://api.emailjs.com/api/v1.0/email/send",
        {
          service_id: EMAILJS_SERVICE_ID,
          template_id: EMAILJS_VERIFICATION_TEMPLATE_ID,
          user_id: EMAILJS_PUBLIC_KEY,
          accessToken: EMAILJS_PRIVATE_KEY,
          template_params: {
            to_email: emailResult.data,
            verification_code: verificationCode,
            portfolio_username: profile.userName,
          },
        },
        { timeout: 10_000 },
      );
    } catch (error) {
      profile.pendingResponseEmail = undefined as any;
      profile.responseEmailVerificationCodeHash = undefined as any;
      profile.responseEmailVerificationExpiresAt = undefined as any;
      profile.responseEmailVerificationAttempts = 0;
      await profile.save();

      const providerMessage = axios.isAxiosError(error)
        ? error.response?.data?.text || error.response?.data?.message
        : undefined;
      console.error("EmailJS response-email verification failed", {
        status: axios.isAxiosError(error) ? error.response?.status : undefined,
        providerMessage,
      });
      return res.status(502).json({
        message: providerMessage
          ? `Could not send the verification code: ${providerMessage}`
          : "Could not send a verification code. Please try again later.",
      });
    }

    return res.status(200).json({
      pendingResponseEmail: profile.pendingResponseEmail,
      verificationExpiresAt: verificationExpiresAt.toISOString(),
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Could not start response email verification." });
  }
};

const verifyResponseEmail = async (req: Request, res: Response) => {
  const codeResult = verificationCodeSchema.safeParse(req.body?.code);
  if (!codeResult.success) {
    return res
      .status(400)
      .json({ message: "Enter the 6-digit verification code." });
  }

  try {
    const userName = getUserNameFromToken(req);
    if (!userName)
      return res
        .status(401)
        .json({ message: "Sign in to verify a response email." });

    const profile = await Profile.findOne({ userName }).select(
      "+responseEmailVerificationCodeHash",
    );
    if (
      !profile?.pendingResponseEmail ||
      !profile.responseEmailVerificationCodeHash ||
      !profile.responseEmailVerificationExpiresAt
    ) {
      return res
        .status(400)
        .json({ message: "Request a new verification code first." });
    }

    if (profile.responseEmailVerificationExpiresAt.getTime() < Date.now()) {
      profile.pendingResponseEmail = undefined as any;
      profile.responseEmailVerificationCodeHash = undefined as any;
      profile.responseEmailVerificationExpiresAt = undefined as any;
      profile.responseEmailVerificationAttempts = 0;
      await profile.save();
      return res.status(400).json({
        message: "That verification code expired. Request a new code.",
      });
    }

    if ((profile.responseEmailVerificationAttempts || 0) >= 5) {
      return res
        .status(429)
        .json({ message: "Too many incorrect codes. Request a new code." });
    }

    const submittedHash = Buffer.from(
      hashResponseEmailVerificationCode(codeResult.data),
      "hex",
    );
    const storedHash = Buffer.from(
      profile.responseEmailVerificationCodeHash,
      "hex",
    );
    const codeMatches =
      submittedHash.length === storedHash.length &&
      timingSafeEqual(submittedHash, storedHash);
    if (!codeMatches) {
      profile.responseEmailVerificationAttempts =
        (profile.responseEmailVerificationAttempts || 0) + 1;
      await profile.save();
      return res
        .status(400)
        .json({ message: "That code is not correct. Please try again." });
    }

    const verifiedEmail = profile.pendingResponseEmail;
    profile.responseEmail = verifiedEmail;
    profile.responseEmailVerified = true;
    profile.pendingResponseEmail = undefined as any;
    profile.responseEmailVerificationCodeHash = undefined as any;
    profile.responseEmailVerificationExpiresAt = undefined as any;
    profile.responseEmailVerificationAttempts = 0;
    await profile.save();

    return res.status(200).json({
      responseEmail: verifiedEmail,
      responseEmailVerified: true,
      pendingResponseEmail: "",
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Could not verify the response email." });
  }
};

const sendTestContactInquiry = async (req: Request, res: Response) => {
  const {
    EMAILJS_SERVICE_ID,
    EMAILJS_TEMPLATE_ID,
    EMAILJS_PUBLIC_KEY,
    EMAILJS_PRIVATE_KEY,
  } = process.env;
  if (
    !EMAILJS_SERVICE_ID ||
    !EMAILJS_TEMPLATE_ID ||
    !EMAILJS_PUBLIC_KEY ||
    !EMAILJS_PRIVATE_KEY
  ) {
    return res
      .status(503)
      .json({ message: "Contact delivery is not configured yet." });
  }

  try {
    const userName = getUserNameFromToken(req);
    if (!userName) {
      return res.status(401).json({ message: "Sign in to send a test email." });
    }

    const profile = await Profile.findOne({ userName });
    if (!profile?.responseEmail || !profile.responseEmailVerified) {
      return res
        .status(400)
        .json({ message: "Verify a response email before sending a test." });
    }

    await axios.post(
      "https://api.emailjs.com/api/v1.0/email/send",
      {
        service_id: EMAILJS_SERVICE_ID,
        template_id: EMAILJS_TEMPLATE_ID,
        user_id: EMAILJS_PUBLIC_KEY,
        accessToken: EMAILJS_PRIVATE_KEY,
        template_params: {
          to_email: profile.responseEmail,
          reply_to: "test-customer@example.com",
          visitor_name: "Test Customer",
          visitor_email: "test-customer@example.com",
          service: "Sample service inquiry",
          message:
            "This is a test inquiry from Gigbells. Customer contact form emails are configured correctly.",
          portfolio_username: profile.userName,
        },
      },
      { timeout: 10_000 },
    );

    return res
      .status(200)
      .json({ message: "Test email sent to your response email." });
  } catch {
    return res.status(502).json({
      message: "Could not send the test email. Please try again later.",
    });
  }
};

const updatePortfolioDesign = async (req: Request, res: Response) => {
  const activeDesign = req.body?.activeDesign;
  if (!isPortfolioDesign(activeDesign)) {
    return res
      .status(400)
      .json({ message: "Choose a valid portfolio design." });
  }

  try {
    const userName = getUserNameFromToken(req);
    if (!userName)
      return res
        .status(401)
        .json({ message: "Sign in to change your design." });

    const profile = await Profile.findOneAndUpdate(
      { userName },
      { $set: { activeDesign } },
      { new: true, runValidators: true },
    );
    if (!profile)
      return res.status(404).json({ message: "Profile not found." });
    return res.status(200).json({ activeDesign: profile.activeDesign });
  } catch {
    return res
      .status(500)
      .json({ message: "Could not save your portfolio design." });
  }
};

const editProfileImage = async (req: Request, res: Response) => {
  try {
    const { imageId } = req.body;
    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to update the profile" });
    }

    if (imageId) {
      const media = await Media.findOne({
        publicId: imageId,
        ownerId: getUserIDFromToken(req),
      });
      if (!media) {
        return res.status(404).json({ message: "Image not found" });
      }

      const result = await cloudinary.uploader.destroy(media.publicId, {
        invalidate: true,
      });

      if (result.result !== "ok") {
        return res.status(400).json({ message: "Failed to delete image" });
      }

      const updatedProfile = await Profile.findOneAndUpdate(
        { userName },
        { image: "", imageId: "" },
        { new: true },
      );

      if (!updatedProfile) {
        return res.status(404).json({ message: "Profile not found" });
      }

      await Media.deleteOne({ _id: media._id });
      return res.status(200).json(updatedProfile.image);
    }

    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    // Convert buffer to base64
    const fileBase64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`;

    // Upload to Cloudinary
    const result = await cloudinary.uploader.upload(fileBase64, {
      folder: `portal/${getUserIDFromToken(req)}`,
    });

    if (!result.secure_url) {
      return res.status(500).json({ message: "Image upload failed" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { image: result.secure_url, imageId: result.public_id },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    await Media.create({
      ownerId: getUserIDFromToken(req),
      publicId: result.public_id,
      url: result.secure_url,
    });
    return res.status(200).json(updatedProfile.image);
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const getUserPortfolio = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(getUserIDFromToken(req));

    if (!user) {
      return res.status(400).json({ message: "This account doesn't exist" });
    }

    let profile = await Profile.findOne({ userName: user.userName });

    if (!profile) {
      profile = new Profile({ userName: user.userName, name: user.name });
      await profile.save();

      return res.status(200).json({ profile, accountEmail: user.email });
    }

    const portfolio = await Portfolio.findOne({ userName: user.userName });

    return res
      .status(200)
      .json({ profile, portfolio, accountEmail: user.email });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const getPublicContactSettings = async (req: Request, res: Response) => {
  try {
    const username = routeUserName(req.params.username);

    if (!username) {
      return res.status(400).json({ message: "Username is required" });
    }

    let profile = await Profile.findOne({ userName: username });

    if (!profile) {
      return res.status(400).json({ message: "Account Not Exist" });
    }

    return res.status(200).json({
      services: profile.services,
      contactAvailable: Boolean(
        profile.responseEmail && profile.responseEmailVerified,
      ),
    });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const getPortfolioPreview = async (req: Request, res: Response) => {
  try {
    const username = routeUserName(req.params.username);

    if (!username) {
      return res.status(400).json({ message: "Username is required" });
    }

    const profile = await Profile.findOne({ userName: username });

    if (!profile) {
      return res.status(400).json({ message: "Account Not Exist" });
    }

    const portfolio = await Portfolio.findOne({ userName: username });

    const {
      responseEmail: _responseEmail,
      responseEmailVerified: _responseEmailVerified,
      pendingResponseEmail: _pendingResponseEmail,
      responseEmailVerificationCodeHash: _responseEmailVerificationCodeHash,
      responseEmailVerificationExpiresAt: _responseEmailVerificationExpiresAt,
      responseEmailVerificationAttempts: _responseEmailVerificationAttempts,
      ...publicProfile
    } = profile.toObject();
    const publicPortfolio = portfolio?.toObject();
    if (publicPortfolio?.collections) {
      publicPortfolio.collections = publicPortfolio.collections.filter(
        (collection: any) => collection.isPublished !== false,
      );
    }

    return res.status(200).json({
      profile: publicProfile,
      portfolio: publicPortfolio,
      contactAvailable: Boolean(
        profile.responseEmail && profile.responseEmailVerified,
      ),
    });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const sendPublicContactInquiry = async (req: Request, res: Response) => {
  const inquiryResult = contactInquirySchema.safeParse(req.body);
  if (!inquiryResult.success) {
    return res
      .status(400)
      .json({ message: "Enter your name, a valid email, and a message." });
  }

  const {
    EMAILJS_SERVICE_ID,
    EMAILJS_TEMPLATE_ID,
    EMAILJS_PUBLIC_KEY,
    EMAILJS_PRIVATE_KEY,
  } = process.env;
  if (
    !EMAILJS_SERVICE_ID ||
    !EMAILJS_TEMPLATE_ID ||
    !EMAILJS_PUBLIC_KEY ||
    !EMAILJS_PRIVATE_KEY
  ) {
    return res
      .status(503)
      .json({ message: "Contact delivery is not configured yet." });
  }

  try {
    const username = routeUserName(req.params.username);
    if (!username) {
      return res.status(400).json({ message: "Username is required" });
    }
    const profile = await Profile.findOne({ userName: username });
    if (!profile) {
      return res.status(404).json({ message: "Portfolio not found." });
    }
    if (!profile.responseEmail || !profile.responseEmailVerified) {
      return res.status(403).json({
        message: "This portfolio is not accepting inquiries right now.",
      });
    }

    const inquiry = inquiryResult.data;
    if (
      inquiry.service &&
      !profile.services.some((service) => service.name === inquiry.service)
    ) {
      return res
        .status(400)
        .json({ message: "Choose a service offered by this portfolio." });
    }

    await axios.post(
      "https://api.emailjs.com/api/v1.0/email/send",
      {
        service_id: EMAILJS_SERVICE_ID,
        template_id: EMAILJS_TEMPLATE_ID,
        user_id: EMAILJS_PUBLIC_KEY,
        accessToken: EMAILJS_PRIVATE_KEY,
        template_params: {
          to_email: profile.responseEmail,
          reply_to: inquiry.email,
          visitor_name: inquiry.name,
          visitor_email: inquiry.email,
          service: inquiry.service || "Not specified",
          message: inquiry.description,
          portfolio_username: profile.userName,
        },
      },
      { timeout: 10_000 },
    );

    return res.status(200).json({ message: "Your message has been sent." });
  } catch {
    return res.status(502).json({
      message: "Could not send your message. Please try again later.",
    });
  }
};

const getPortfolioPreviewDesign = async (req: Request, res: Response) => {
  try {
    const username = routeUserName(req.params.username);
    if (!username)
      return res.status(400).json({ message: "Username is required" });

    const profile = await Profile.findOne({ userName: username }).select(
      "activeDesign",
    );
    if (!profile) return res.status(404).json({ message: "Account Not Exist" });

    return res.status(200).json({ activeDesign: profile.activeDesign });
  } catch {
    return res.status(500).json({ message: "Could not load portfolio design" });
  }
};

const addCollection = async (req: Request, res: Response) => {
  try {
    const { name } = req.body;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to add collection" });
    }

    if (!name) {
      return res.status(400).json({ message: "Collection name is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName },
      { $push: { collections: { name, cards: [], isPublished: true } } },
      { new: true, upsert: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Portfolio not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const deleteCollection = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to delete collection" });
    }

    if (!collectionId) {
      return res.status(400).json({ message: "Collection ID is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName },
      { $pull: { collections: { _id: collectionId } } },
      { new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Portfolio not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const editCollection = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;

    const { name } = req.body;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to edit collection" });
    }

    if (!name) {
      return res.status(400).json({ message: "Collection name is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName, "collections._id": collectionId },
      { $set: { "collections.$.name": name } },
      { new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Collection not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const updateCollectionVisibility = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;
    const { isPublished } = req.body;
    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res.status(400).json({
        message: "Username is required to update collection visibility",
      });
    }

    if (!collectionId) {
      return res.status(400).json({ message: "Collection ID is required" });
    }

    if (typeof isPublished !== "boolean") {
      return res
        .status(400)
        .json({ message: "A collection visibility value is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName, "collections._id": collectionId },
      { $set: { "collections.$.isPublished": isPublished } },
      { new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Collection not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const reorderCollections = async (req: Request, res: Response) => {
  try {
    const userName = getUserNameFromToken(req);
    const { collectionIds } = req.body;

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to reorder collections" });
    }

    if (
      !Array.isArray(collectionIds) ||
      collectionIds.some((id) => typeof id !== "string" || !id)
    ) {
      return res
        .status(400)
        .json({ message: "A valid ordered collection ID list is required" });
    }

    const portfolio = await Portfolio.findOne({ userName });
    if (!portfolio) {
      return res.status(404).json({ message: "Portfolio not found" });
    }

    const existingIds = portfolio.collections.map((collection: any) =>
      collection._id.toString(),
    );
    const requestedIds = new Set(collectionIds);
    const isCompletePermutation =
      collectionIds.length === existingIds.length &&
      requestedIds.size === existingIds.length &&
      existingIds.every((id) => requestedIds.has(id));

    if (!isCompletePermutation) {
      return res.status(400).json({
        message: "Collection IDs must contain every collection exactly once",
      });
    }

    const collectionsById = new Map(
      portfolio.collections.map((collection: any) => [
        collection._id.toString(),
        collection,
      ]),
    );
    portfolio.collections = collectionIds.map((id) => collectionsById.get(id));
    await portfolio.save();

    return res.status(200).json({ portfolio: portfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const addCard = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;

    const card = sanitizeCard(req.body.card);

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to add card" });
    }

    if (!card) {
      return res.status(400).json({ message: "Invalid card content or URL" });
    }

    const newCard = {
      style: card.style,
      color: card.color,
      size: card.size,
      opacity: card.opacity,
      body: card.body,
      bodyPos: card.bodyPos,
      url: card.url,
      image: card.image,
      mediaKind: card.mediaKind,
      isSubPage: card.isSubPage,
      subPage: {
        description: card.subPage.description,
        functionality: card.subPage.functionality,
        tags: card.subPage.tags,
        link: card.subPage.link,
        images: card.subPage.images,
      },
    };

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName, "collections._id": collectionId },
      { $push: { "collections.$.cards": newCard } },
      { new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Collection not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const deleteCard = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;
    const cardId = req.query.cardId;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to delete card" });
    }

    if (!collectionId) {
      return res.status(400).json({ message: "Collection ID is required" });
    }

    if (!cardId) {
      return res.status(400).json({ message: "Card ID is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName, "collections._id": collectionId },
      { $pull: { "collections.$.cards": { _id: cardId } } },
      { new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Card or Collection not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const editCard = async (req: Request, res: Response) => {
  try {
    const collectionId = req.query.collectionId;
    const cardId = req.query.cardId;

    const card = sanitizeCard(req.body.card);

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to edit card" });
    }

    if (!card) {
      return res.status(400).json({ message: "Invalid card content or URL" });
    }

    if (!cardId) {
      return res.status(400).json({ message: "Card ID is required" });
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { userName, "collections._id": collectionId },
      { $set: { "collections.$.cards.$[cardElem]": card } },
      { arrayFilters: [{ "cardElem._id": cardId }], new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Card or Collection not found" });
    }

    return res.status(200).json({ portfolio: updatedPortfolio.collections });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const saveAbout = async (req: Request, res: Response) => {
  try {
    const aboutResult = htmlSchema.safeParse(req.body.about);
    if (!aboutResult.success) {
      return res.status(400).json({ message: "Invalid about content" });
    }
    const about = aboutResult.data;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to save about" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { about },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    return res.status(200).json({ about: updatedProfile.about });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const addPosition = async (req: Request, res: Response) => {
  try {
    const position = req.body;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to add position" });
    }

    const newPosition = {
      title: position.title,
      company: position.company,
      location: position.location,
      isCurrentPosition: position.isCurrentPosition,
      startedAt: position.startedAt,
      endedAt: position.endedAt,
      description: position.description,
    };

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $push: { positions: newPosition } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    return res.status(200).json({ positions: updatedProfile.positions });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const deletePosition = async (req: Request, res: Response) => {
  try {
    const positionId = req.query.positionId;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to delete position" });
    }

    if (!positionId) {
      return res.status(400).json({ message: "Position ID is required" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $pull: { positions: { _id: positionId } } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Position not found" });
    }

    return res.status(200).json({ positions: updatedProfile.positions });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const editPosition = async (req: Request, res: Response) => {
  try {
    const positionId = req.query.positionId;

    const position = req.body;

    const updatedPosition = {
      title: position.title,
      company: position.company,
      location: position.location,
      isCurrentPosition: position.isCurrentPosition,
      startedAt: position.startedAt,
      endedAt: position.endedAt,
      description: position.description,
    };

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to edit position" });
    }

    if (!positionId) {
      return res.status(400).json({ message: "Position ID is required" });
    }

    const updatedPortfolio = await Profile.findOneAndUpdate(
      { userName, "positions._id": positionId },
      { $set: { "positions.$[positionElem]": updatedPosition } },
      { arrayFilters: [{ "positionElem._id": positionId }], new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Position not found" });
    }

    return res.status(200).json({ positions: updatedPortfolio.positions });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const addEducation = async (req: Request, res: Response) => {
  try {
    const education = req.body;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to add education" });
    }

    const newEducation = {
      title: education.title,
      location: education.location,
      startedAtYear: education.startedAtYear,
      endedAtYear: education.endedAtYear,
      description: education.description,
    };

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $push: { educationRecords: newEducation } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile Not Found" });
    }

    return res.status(200).json({ education: updatedProfile.educationRecords });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const deleteEducation = async (req: Request, res: Response) => {
  try {
    const educationId = req.query.educationId;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to delete education" });
    }

    if (!educationId) {
      return res.status(400).json({ message: "Position ID is required" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $pull: { educationRecords: { _id: educationId } } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Education Record Not Found" });
    }

    return res.status(200).json({ education: updatedProfile.educationRecords });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const editEducation = async (req: Request, res: Response) => {
  try {
    const educationId = req.query.educationId;

    const education = req.body;

    const updatedEducationRecord = {
      title: education.title,
      location: education.location,
      startedAtYear: education.startedAtYear,
      endedAtYear: education.endedAtYear,
      description: education.description,
    };

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to edit education" });
    }

    if (!educationId) {
      return res.status(400).json({ message: "Education ID is required" });
    }

    const updatedPortfolio = await Profile.findOneAndUpdate(
      { userName, "educationRecords._id": educationId },
      {
        $set: {
          "educationRecords.$[educationRecordElem]": updatedEducationRecord,
        },
      },
      { arrayFilters: [{ "educationRecordElem._id": educationId }], new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Education Record Not Found" });
    }

    return res
      .status(200)
      .json({ education: updatedPortfolio.educationRecords });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const addService = async (req: Request, res: Response) => {
  try {
    const service = req.body;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to add service" });
    }

    const newService = {
      name: service.name,
      feeType: service.feeType,
      fixedCost: service.fixedCost,
      skills: service.skills,
      description: service.description,
      deliverables: service.deliverables,
    };

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $push: { services: newService } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    return res.status(200).json({ services: updatedProfile.services });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const deleteService = async (req: Request, res: Response) => {
  try {
    const serviceId = req.query.serviceId;

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to delete service" });
    }

    if (!serviceId) {
      return res.status(400).json({ message: "Service ID is required" });
    }

    const updatedProfile = await Profile.findOneAndUpdate(
      { userName },
      { $pull: { services: { _id: serviceId } } },
      { new: true },
    );

    if (!updatedProfile) {
      return res.status(404).json({ message: "Service not found" });
    }

    return res.status(200).json({ services: updatedProfile.services });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const editService = async (req: Request, res: Response) => {
  try {
    const serviceId = req.query.serviceId;

    const service = req.body;

    const updatedService = {
      name: service.name,
      feeType: service.feeType,
      fixedCost: service.fixedCost,
      skills: service.skills,
      description: service.description,
      deliverables: service.deliverables,
    };

    const userName = getUserNameFromToken(req);

    if (!userName) {
      return res
        .status(400)
        .json({ message: "Username is required to edit service" });
    }

    if (!serviceId) {
      return res.status(400).json({ message: "Service ID is required" });
    }

    const updatedPortfolio = await Profile.findOneAndUpdate(
      { userName, "services._id": serviceId },
      { $set: { "services.$[serviceElem]": updatedService } },
      { arrayFilters: [{ "serviceElem._id": serviceId }], new: true },
    );

    if (!updatedPortfolio) {
      return res.status(404).json({ message: "Service not found" });
    }

    return res.status(200).json({ services: updatedPortfolio.services });
  } catch (error) {
    return res.status(500).json({ message: getErrorMessage(error) });
  }
};

const uploadImage = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const ownerId = getUserIDFromToken(req);
    if (!ownerId) {
      return res.status(401).json({ message: "Sign in to upload an image." });
    }

    let result: { public_id: string; secure_url: string };
    try {
      result = await uploadBufferToCloudinary(
        req.file.buffer,
        `portal/${ownerId}`,
      );
    } catch (error) {
      console.error("Cloudinary image upload failed", error);
      return res.status(502).json({
        message: "Cloudinary could not upload this file. Please try again.",
      });
    }

    try {
      await Media.updateOne(
        { publicId: result.public_id },
        {
          $setOnInsert: {
            ownerId,
            publicId: result.public_id,
            url: result.secure_url,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      console.error("Could not record uploaded media", error);
      await cloudinary.uploader
        .destroy(result.public_id, { invalidate: true })
        .catch((cleanupError) => {
          console.error(
            "Could not clean up an untracked Cloudinary upload",
            cleanupError,
          );
        });
      return res.status(500).json({
        message: "Image upload could not be saved. Please try again.",
      });
    }

    res.json({
      public_id: result.public_id,
      url: result.secure_url,
    });
  } catch (error) {
    console.error("Unexpected image upload failure", error);
    res.status(500).json({ message: "Image upload failed unexpectedly." });
  }
};

const deleteImage = async (req: Request, res: Response) => {
  try {
    const { public_id } = req.body;

    if (!public_id) {
      return res.status(400).json({ error: "Public ID is required" });
    }

    // Delete the image
    const media = await Media.findOne({
      publicId: public_id,
      ownerId: getUserIDFromToken(req),
    });
    if (!media) {
      return res.status(404).json({ error: "Image not found" });
    }

    const result = await cloudinary.uploader.destroy(media.publicId, {
      invalidate: true,
    });

    if (result.result !== "ok") {
      return res.status(400).json({ error: "Failed to delete image" });
    }

    await Media.deleteOne({ _id: media._id });
    res.json({ message: "Image deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Image deletion failed" });
  }
};

export default {
  updateProfile,
  saveResponseEmail,
  verifyResponseEmail,
  sendTestContactInquiry,
  getUserPortfolio,
  updatePortfolioDesign,
  getPublicContactSettings,
  sendPublicContactInquiry,
  editProfileImage,
  getPortfolioPreview,
  getPortfolioPreviewDesign,
  addCollection,
  deleteCollection,
  editCollection,
  updateCollectionVisibility,
  reorderCollections,
  addCard,
  editCard,
  deleteCard,
  saveAbout,
  addPosition,
  deletePosition,
  editPosition,
  addEducation,
  deleteEducation,
  editEducation,
  addService,
  deleteService,
  editService,
  uploadImage,
  deleteImage,
};
