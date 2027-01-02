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

export interface FormatEnvIssuesOptions {
  heading?: string;
  source?: string;
}

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|auth)/i;

// Look for userinfo in the authority even when the URL is too malformed to parse.
const URL_USERINFO_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^/?#\r\n]*@/i;

// Inspect query and fragment fields even if the URL is too malformed to parse.
const URL_QUERY_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^?#]*\?([^#]*)/i;
const URL_FRAGMENT_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^#]*#(.*)/i;
// AWS SigV4 and Google Cloud V4 use prefixed signature/credential
// parameters; an ordinary URL key may still contain a signed download link.
const SIGNATURE_PARAM_PATTERN = /^(?:sig|signature|x-(?:amz|goog)-(?:signature|credential))$/i;

function hasSensitiveParams(params: URLSearchParams): boolean {
  for (const key of params.keys()) {
    if (SENSITIVE_KEY_PATTERN.test(key) || SIGNATURE_PARAM_PATTERN.test(key)) {
      return true;
    }
  }
  return false;
}

function hasSensitiveFragmentFields(fragment: string): boolean {
  // A fragment may carry form-style credentials (e.g. access_token=...).
  // Unlike a query, a fragment may just be an anchor or a route; only inspect
  // actual key=value fields with parameter-like names.
  for (const field of fragment.split("&")) {
    if (field.indexOf("=") <= 0) continue;
    const key = new URLSearchParams(field).keys().next().value;
    if (
      key &&
      /^[a-z0-9_.-]+$/i.test(key) &&
      (SENSITIVE_KEY_PATTERN.test(key) || SIGNATURE_PARAM_PATTERN.test(key))
    ) {
      return true;
    }
  }
  return false;
}

function hasSensitiveFragment(fragment: string): boolean {
  if (hasSensitiveFragmentFields(fragment)) return true;
  // Hash-based routers commonly put callback query parameters after a path,
  // e.g. #/callback?access_token=... or #!/callback?access_token=....
  // Restrict this extra parsing to slash-prefixed routes: a plain #section
  // or a form field value containing a question mark is not a route query.
  const queryStart = fragment.indexOf("?");
  return /^!?\//.test(fragment) && queryStart !== -1 &&
    hasSensitiveFragmentFields(fragment.slice(queryStart + 1));
}

function hasSensitiveUrlValue(received: string): boolean {
  // URL parsing normalizes ASCII tabs/newlines and accepts some noncanonical
  // authorities. Inspect the parsed fields as well as malformed URL text.
  try {
    const url = new URL(received);
    if (
      url.username ||
      url.password ||
      hasSensitiveParams(url.searchParams) ||
      hasSensitiveFragment(url.hash.slice(1))
    ) {
      return true;
    }
  } catch {
    // Keep the conservative fallback for URLs that fail to parse.
  }

  const normalized = received.trimStart().replace(/[\t\r\n]/g, "");
  const query = URL_QUERY_PATTERN.exec(normalized)?.[1];
  const fragment = URL_FRAGMENT_PATTERN.exec(normalized)?.[1];
  return (
    URL_USERINFO_PATTERN.test(normalized) ||
    (query !== undefined && hasSensitiveParams(new URLSearchParams(query))) ||
    (fragment !== undefined && hasSensitiveFragment(fragment))
  );
}

function withSentencePunctuation(value: string): string {
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

function formatReceivedValue(key: string, received: string): string {
  if (SENSITIVE_KEY_PATTERN.test(key) || hasSensitiveUrlValue(received)) {
    return '"[redacted]"';
  }

  const display = received.length <= 60 ? received : `${received.slice(0, 57)}...`;
  // JSON.stringify already escapes C0 controls, quotes and backslashes.
  // Also escape DEL/C1 terminal controls, Unicode line separators and bidi
  // formatting controls to prevent them from altering the log display.
  // Keep this a valid JSON string literal and leave ordinary Unicode intact.
  return JSON.stringify(display).replace(
    /[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u206f]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function formatEnvIssues(
  issues: ValidationIssue[],
  options: FormatEnvIssuesOptions = {},
): string {
  const heading = options.heading ?? "Environment validation failed.";
  const source =
    options.source ?? "your .env file or deployment configuration";
  const lines = [heading, ""];

  for (const issue of issues) {
    const detail: string[] = [];

    if (issue.code === "missing") {
      detail.push(`${issue.key} is missing.`);
    } else {
      detail.push(`${issue.key} is invalid.`);
    }

    if (issue.expected) {
      detail.push(`Expected ${issue.expected}.`);
    }

    if (issue.received !== undefined && issue.code !== "missing") {
      detail.push(`Received ${formatReceivedValue(issue.key, issue.received)}.`);
    }

    if (issue.description) {
      detail.push(`Hint: ${withSentencePunctuation(issue.description)}`);
    }

    if (issue.example) {
      detail.push(`Example: ${withSentencePunctuation(issue.example)}`);
    }

    lines.push(`- ${detail.join(" ")}`);
  }

  lines.push("");
  lines.push(`Fix the variables above in ${source}, then restart the app.`);

  return lines.join("\n");
}

export class EnvCheckError extends Error {
  public declare readonly issues: ValidationIssue[];

  public constructor(
    issues: ValidationIssue[],
    options: FormatEnvIssuesOptions = {},
  ) {
    super(formatEnvIssues(issues, options));
    this.name = "EnvCheckError";
    // Node prints enumerable Error properties on uncaught exceptions and
    // console.error. Keep raw diagnostics available by explicit access, but
    // do not expose them in default object inspection or JSON serialization.
    Object.defineProperty(this, "issues", {
      value: issues,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
}
