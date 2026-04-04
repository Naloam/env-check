export type ValidationIssueCode =
  | "missing"
  | "invalid_type"
  | "invalid_format"
  | "invalid_value"
  | "too_small"
  | "too_big";

export interface ValidationIssue {
  key: string;
  code: ValidationIssueCode;
  rule: string;
  message: string;
  expected?: string;
  received?: string;
  description?: string;
  example?: string;
}

export class EnvCheckError extends Error {
  public readonly issues: ValidationIssue[];

  public constructor(issues: ValidationIssue[]) {
    super("Environment validation failed.");
    this.name = "EnvCheckError";
    this.issues = issues;
  }
}
