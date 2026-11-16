import type { NextResponse } from "next/server";

/**
 * Asked once before a draft change or a publish counts the saved designs that use a row it deletes: the refusal that
 * stops the count (nothing is then read or written), or `undefined` to go on. A request that runs no count never asks.
 */
export type UsageCountCharge = () => Promise<NextResponse | undefined>;
