/** The two servers of the production-build check, named once for its config and its spec. */
export const OFF_PORT = Number(process.env.E2E_PAYMENTS_OFF_PORT ?? 4361);
export const REFUSED_PORT = OFF_PORT + 1;
