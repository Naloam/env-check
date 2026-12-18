import { number, validateEnv } from "@naloam/env-check";

const config = validateEnv({ PORT: number() }, { env: { PORT: "8080" } });
const port: number = config.PORT;
// @ts-expect-error The built declaration must preserve the inferred numeric type.
const invalidPort: string = config.PORT;
