import { Request } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { jwtSecret } from "../config/environment";

export interface AuthUser {
  userId: string;
  userName: string;
}

export const getAuthFromToken = (
  req: Pick<Request, "headers">,
): AuthUser | null => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) return null;

  try {
    const decoded = jwt.verify(token, jwtSecret()) as JwtPayload;
    if (
      typeof decoded.sub !== "string" ||
      typeof decoded.userName !== "string"
    ) {
      return null;
    }

    return { userId: decoded.sub, userName: decoded.userName };
  } catch {
    return null;
  }
};

export const getUserIDFromToken = (req: Pick<Request, "headers">) =>
  getAuthFromToken(req)?.userId || null;

export const getUserNameFromToken = (req: Pick<Request, "headers">) =>
  getAuthFromToken(req)?.userName || null;
