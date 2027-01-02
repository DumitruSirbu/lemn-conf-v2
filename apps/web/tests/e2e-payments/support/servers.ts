/** The servers of the two payment runs, named once for their configs and their specs. */
export const JOURNEY_PORT = Number(process.env.E2E_PAYMENTS_PORT ?? 4360);
export const OFF_PORT = Number(process.env.E2E_PAYMENTS_OFF_PORT ?? 4361);
export const REFUSED_PORT = OFF_PORT + 1;
