export function requiredEnvironmentVariable(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is not configured`);
  }

  return value;
}

export function jwtSecret(): string {
  return requiredEnvironmentVariable("JWT_SECRET");
}

export function allowedCorsOrigins(): string[] {
  const configuredOrigins = process.env.CORS_ORIGIN?.trim();

  if (!configuredOrigins) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CORS_ORIGIN is not configured");
    }

    return ["http://localhost:5173"];
  }

  return configuredOrigins
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}
