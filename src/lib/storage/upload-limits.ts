/**
 * Cloudflare Stream's basic `POST /stream/direct_upload` URL accepts one
 * multipart upload of up to 200 MB. Larger files require the tus protocol.
 */
export const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024;
