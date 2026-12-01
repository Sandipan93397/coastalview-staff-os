const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmeil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhaoo.com": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmaill.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "rediffmial.com": "rediffmail.com",
  "redifmail.com": "rediffmail.com",
  "outlok.com": "outlook.com",
  "outloo.com": "outlook.com",
  "iclud.com": "icloud.com",
  "icld.com": "icloud.com"
};

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export interface EmailValidationResult {
  isValid: boolean;
  cleanedEmail: string;
  suggestion?: string;
  error?: string;
}

/**
 * Validates email syntax and checks for common domain typos.
 */
export function validateAndDetectEmailTypo(input?: string | null): EmailValidationResult {
  if (!input || typeof input !== "string") {
    return { isValid: false, cleanedEmail: "", error: "Email address is required" };
  }

  const cleaned = input.trim();
  if (!cleaned) {
    return { isValid: false, cleanedEmail: "", error: "Email address cannot be empty" };
  }

  if (!EMAIL_REGEX.test(cleaned)) {
    return { isValid: false, cleanedEmail: cleaned, error: "Invalid email address format" };
  }

  const parts = cleaned.split("@");
  if (parts.length !== 2) {
    return { isValid: false, cleanedEmail: cleaned, error: "Invalid email format" };
  }

  const [localPart, domainPart] = parts;
  const domainLower = domainPart.toLowerCase();

  const suggestedDomain = COMMON_DOMAIN_TYPOS[domainLower];
  if (suggestedDomain) {
    const suggestedEmail = `${localPart}@${suggestedDomain}`;
    return {
      isValid: true,
      cleanedEmail: cleaned,
      suggestion: suggestedEmail
    };
  }

  return { isValid: true, cleanedEmail: cleaned };
}
