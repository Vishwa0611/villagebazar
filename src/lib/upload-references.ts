export function isOwnedPrivateUploadUrl(url: string, ownerId: string): boolean {
  const prefix = `/api/v1/files/private/${ownerId}_`;
  const name = url.startsWith(prefix) ? url.slice(prefix.length) : "";
  return !!name && /^[A-Za-z0-9_.-]+$/.test(name) && !name.includes("..");
}

export function isPublicImageUploadUrl(url: string): boolean {
  const prefix = "/api/v1/files/";
  const name = url.startsWith(prefix) ? url.slice(prefix.length) : "";
  return /^[A-Za-z0-9-]+\.(jpg|png|webp)$/i.test(name);
}
