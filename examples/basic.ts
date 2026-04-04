import {
  EnvCheckError,
  boolean,
  email,
  enumValue,
  number,
  url,
  validateEnv,
} from "../src/index";

try {
  const env = validateEnv(
    {
      ADMIN_EMAIL: email().optional(),
      API_BASE_URL: url().describe("Primary upstream API base URL."),
      APP_ENV: enumValue(["development", "test", "production"]),
      ENABLE_METRICS: boolean().default(false),
      PORT: number().int().min(1).max(65535).default(3000),
    },
    {
      env: process.env,
      source: ".env or your deployment environment",
    },
  );

  console.log("Validated environment:", env);
} catch (error) {
  if (error instanceof EnvCheckError) {
    console.error(error.message);
    process.exit(1);
  }

  throw error;
}
