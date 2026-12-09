import { Request, Response } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import User, { IUser } from "../models/userModel";
import { parseOrRespond, userNameSchema } from "../utils/validation";
import { z } from "zod";
import { getUserIDFromToken } from "../utils/user";
import { OAuth2Client } from "google-auth-library";
import { normalizeUserName } from "../utils/validation";
import { jwtSecret } from "../config/environment";

const createToken = (user: Pick<IUser, "_id" | "userName">) => {
  const payload = {
    sub: user._id.toString(),
    userName: user.userName,
  };

  return jwt.sign(payload, jwtSecret(), {
    expiresIn: "5d",
  });
};

const createGoogleClient = () =>
  new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_OAUTH_REDIRECT_URI,
  );

const createAvailableGoogleUserName = async (email: string, name: string) => {
  const emailPrefix = email.split("@")[0] || "google-user";
  const normalizedBase =
    normalizeUserName(name || emailPrefix) ||
    normalizeUserName(emailPrefix) ||
    "google-user";
  const base =
    normalizedBase.length >= 3 ? normalizedBase.slice(0, 24) : "google-user";

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix =
      attempt === 0 ? "" : `-${Math.floor(1000 + Math.random() * 9000)}`;
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    const taken = await User.exists({ userName: candidate });
    if (!taken) return candidate;
  }

  throw new Error("Could not generate a unique username");
};

const registerUser = async (req: Request, res: Response) => {
  try {
    const result = parseOrRespond(
      z.object({
        name: z.string().trim().min(1).max(100),
        email: z
          .string()
          .trim()
          .email()
          .max(254)
          .transform((value) => value.toLowerCase()),
        password: z
          .string()
          .min(8, { message: "Password must be at least 8 characters long" })
          .max(128),
        userName: userNameSchema,
      }),
      req.body,
    );

    if (!result.success) {
      return res.status(400).json({
        message:
          result.error.issues[0]?.message || "Invalid registration details",
      });
    }

    const { name, email, password, userName } = result.data;

    const existingUser = await User.findOne({
      $or: [{ email }, { userName }],
    });

    if (existingUser) {
      if (existingUser.email === email) {
        return res
          .status(400)
          .json({ message: "EmailID has already been taken" });
      }
      if (existingUser.userName === userName) {
        return res
          .status(400)
          .json({ message: "Username has already been taken" });
      }
    }

    // Create a new user
    const newUser = new User({
      name,
      email,
      password: await bcrypt.hash(password, 10),
      userName,
    });

    // Save the new user
    await newUser.save();
    const token = createToken(newUser);

    return res.status(200).json({ token });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return res
        .status(400)
        .json({ message: "Email or username has already been taken" });
    }
    console.error("Could not register user", error);
    return res.status(500).json({ message: "Could not register user" });
  }
};

const loginUser = async (req: Request, res: Response) => {
  try {
    const result = parseOrRespond(
      z.object({
        email: z
          .string()
          .trim()
          .email()
          .transform((value) => value.toLowerCase()),
        password: z.string().min(1).max(128),
      }),
      req.body,
    );

    if (!result.success) {
      return res
        .status(400)
        .json({ message: "Enter a valid email and password" });
    }

    const { email, password } = result.data;

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(400).json({ message: "No User Found" });
    }

    if (!user.password) {
      return res
        .status(400)
        .json({ message: "This account uses Google sign-in." });
    }

    const comparePasswords = await bcrypt.compare(password, user.password);

    if (!comparePasswords) {
      return res.status(400).json({ message: "Invalid Email or password." });
    }

    const token = createToken(user);

    return res.status(200).json({ token });
  } catch (error) {
    console.error("Could not sign in user", error);
    return res.status(500).json({ message: "Could not sign in" });
  }
};

const googleSignIn = async (req: Request, res: Response) => {
  const code = req.body?.code;
  if (req.get("X-Requested-With") !== "XmlHttpRequest") {
    return res.status(403).json({ message: "Invalid Google sign-in request." });
  }
  if (typeof code !== "string" || code.length === 0 || code.length > 10_000) {
    return res
      .status(400)
      .json({ message: "A Google authorization code is required." });
  }

  if (
    !process.env.GOOGLE_CLIENT_ID ||
    !process.env.GOOGLE_CLIENT_SECRET ||
    !process.env.GOOGLE_OAUTH_REDIRECT_URI
  ) {
    console.error(
      "Google sign-in is not configured: required Google OAuth settings are missing.",
    );
    return res
      .status(503)
      .json({ message: "Google sign-in is not configured yet." });
  }

  try {
    const googleClient = createGoogleClient();
    const { tokens } = await googleClient.getToken({ code });
    if (!tokens.id_token) {
      return res
        .status(401)
        .json({ message: "Google did not return an identity token." });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();

    if (!payload?.sub || !payload.email || !payload.email_verified) {
      return res
        .status(401)
        .json({ message: "Google could not verify this account email." });
    }

    const email = payload.email.toLowerCase();
    const existingGoogleUser = await User.findOne({ googleId: payload.sub });
    if (existingGoogleUser) {
      return res.status(200).json({ token: createToken(existingGoogleUser) });
    }

    // Do not silently attach Google identity to a password account. Linking it
    // requires an authenticated account-management action.
    const existingEmailUser = await User.findOne({ email });
    if (existingEmailUser) {
      return res.status(409).json({
        message:
          "An account already exists for this email. Sign in with your password instead.",
      });
    }

    const name =
      typeof payload.name === "string" && payload.name.trim()
        ? payload.name.trim().slice(0, 100)
        : email.split("@")[0];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const userName = await createAvailableGoogleUserName(email, name);
      try {
        const newUser = await User.create({
          name,
          email,
          userName,
          googleId: payload.sub,
        });

        return res
          .status(200)
          .json({ token: createToken(newUser), isNewUser: true });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;

        const concurrentlyCreatedUser = await User.findOne({
          googleId: payload.sub,
        });
        if (concurrentlyCreatedUser) {
          return res
            .status(200)
            .json({ token: createToken(concurrentlyCreatedUser) });
        }

        const concurrentlyCreatedEmailUser = await User.findOne({ email });
        if (concurrentlyCreatedEmailUser) {
          return res
            .status(409)
            .json({ message: "An account already exists for this email." });
        }
      }
    }

    return res.status(409).json({
      message: "Could not create a unique Gigbells URL. Please try again.",
    });
  } catch (error) {
    console.error("Could not sign in with Google", error);
    return res
      .status(401)
      .json({ message: "Could not verify Google sign-in." });
  }
};

const getUserInfo = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(getUserIDFromToken(req));

    if (!user) {
      return res.status(400).json({ message: "This account doesn't exist" });
    }

    const userData = {
      name: user.name,
      userName: user.userName,
    };

    return res.status(200).json({ user: userData });
  } catch (error) {
    console.error("Could not fetch user information", error);
    return res
      .status(500)
      .json({ message: "Could not fetch user information" });
  }
};

export default { registerUser, loginUser, googleSignIn, getUserInfo };
