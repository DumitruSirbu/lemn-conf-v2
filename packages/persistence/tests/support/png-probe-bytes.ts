/** A SQL expression for the eight-byte PNG signature: the smallest image a thumbnail or preset row accepts. It lives in
 *  a module with no imports so a test against the application role can use it without loading the live-test guard. */
export const PNG_BYTES = "decode('89504e470d0a1a0a', 'hex')";
