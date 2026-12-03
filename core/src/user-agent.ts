/**
 * The `User-Agent` the index scripts and the fetch proxy send to the Internet Archive. It names
 * the project and, when configured, a contact URL. It holds no personal detail.
 */

export const PROJECT_NAME = "embed-resurrection";
export const PROJECT_VERSION = "0.1.0";

/** `embed-resurrection/0.1.0 (open-source recovery of archived Trinket embeds; +<contact>)`. */
export function buildUserAgent(contactUrl?: string): string {
  const base = `${PROJECT_NAME}/${PROJECT_VERSION} (open-source recovery of archived Trinket embeds`;
  const contact = typeof contactUrl === "string" ? contactUrl.trim() : "";
  return /^https?:\/\/\S+$/.test(contact) ? `${base}; +${contact})` : `${base})`;
}
