// A real JPEG, 4 by 3 pixels, for a test that embeds a picture. Only its header matters to the writer: the picture's
// proportions come from the width and height the test declares, so the page layout is the same as for a 1280 by 960 still.
const BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAADAAQBAREA/8wABgAQEAX/2gAIAQEAAD8A0n//2Q==";

export const TINY_JPEG: Uint8Array = Uint8Array.from(
  Buffer.from(BASE64, "base64"),
);
