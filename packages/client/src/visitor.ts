export const VISITOR_COOKIE_NAME = "_medusa_vid";

/**
 * Generates a standard random UUID visitor ID.
 */
export function generateVisitorId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `vid_${crypto.randomUUID()}`;
  }
  return `vid_${Math.random().toString(36).slice(2, 11)}_${Date.now()}`;
}

/**
 * Retrieves the visitor ID from the browser's cookies or localStorage.
 * If not found, generates a new one, stores it with 1-year persistence, and returns it.
 */
export function getBrowserVisitorId(): string {
  if (typeof document === "undefined") {
    return generateVisitorId();
  }

  // 1. Try reading from document.cookie
  const cookieMatch = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${VISITOR_COOKIE_NAME}=`));

  if (cookieMatch) {
    const value = decodeURIComponent(cookieMatch.split("=")[1]);
    if (value) {
      return value;
    }
  }

  // 2. Try reading from localStorage fallback
  try {
    const localVal = localStorage.getItem(VISITOR_COOKIE_NAME);
    if (localVal) {
      setBrowserVisitorId(localVal);
      return localVal;
    }
  } catch {
    // Ignore localStorage access restrictions
  }

  // 3. Generate a new visitor ID and persist
  const newId = generateVisitorId();
  setBrowserVisitorId(newId);
  return newId;
}

/**
 * Persists the visitor ID in cookies (1-year expiry) and localStorage.
 */
export function setBrowserVisitorId(visitorId: string): void {
  if (typeof document === "undefined") return;

  const maxAge = 60 * 60 * 24 * 365; // 1 year
  document.cookie = `${VISITOR_COOKIE_NAME}=${encodeURIComponent(
    visitorId
  )}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;

  try {
    localStorage.setItem(VISITOR_COOKIE_NAME, visitorId);
  } catch {
    // Ignore localStorage access restrictions
  }
}
