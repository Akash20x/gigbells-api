import rateLimit from "express-rate-limit";

const rateLimitOptions = {
  standardHeaders: "draft-7" as const,
  legacyHeaders: false,
};

export const authenticationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { message: "Too many login attempts. Please try again later." },
  ...rateLimitOptions,
});

export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  ...rateLimitOptions,
});

export const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  ...rateLimitOptions,
});

export const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: { message: "Too many contact requests. Please try again later." },
  ...rateLimitOptions,
});

export const responseEmailVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  message: { message: "Too many verification emails. Please try again later." },
  ...rateLimitOptions,
});
