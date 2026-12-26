import type { LiveNameDirectory } from "@lemnaria/persistence";

import type {
  SignUpAvailabilityPorts,
  SignUpNameStorePort,
} from "@/lib/server/organization/signup-availability";

/** What a port does when it is asked: answers, rejects, or answers something that is not a boolean. */
export type PortBehaviour =
  | "answers"
  | "rejects"
  | "throws"
  | "answers-nonsense";

/** The two questions the availability judgement asks: the sign-up store's, and the directory's one. */
export type PortName = "directory" | "held";

export interface FakeSignUpRow {
  readonly slug: string;
  readonly expiresAtMs: number;
  readonly isConsumed: boolean;
}

export interface FakeSignUpPorts extends SignUpAvailabilityPorts {
  /** Every question asked of any port, as `held: <slug>` or `directory: <slug> <host>`, in order. */
  readonly asked: string[];
  setBehaviour(port: PortName, behaviour: PortBehaviour): void;
}

export interface FakeSignUpWorld {
  readonly organizationSlugs?: readonly string[];
  readonly mappedHosts?: readonly string[];
  readonly signUps?: readonly FakeSignUpRow[];
  readonly nowMs?: number;
}

const DEFAULT_NOW_MS = Date.UTC(2026, 11, 23);

/**
 * The directory and the sign-up rows as sets the test fills, with the sign-up store's own clock: a row holds its name
 * only while it is unconsumed and unexpired, as the store's statement says.
 */
export function fakeSignUpPorts(world: FakeSignUpWorld = {}): FakeSignUpPorts {
  const asked: string[] = [];
  const behaviours: Record<PortName, PortBehaviour> = {
    directory: "answers",
    held: "answers",
  };
  const nowMs = world.nowMs ?? DEFAULT_NOW_MS;

  function respond(
    port: PortName,
    argument: string,
    truth: boolean,
  ): Promise<boolean> {
    asked.push(`${port}: ${argument}`);
    const behaviour = behaviours[port];
    if (behaviour === "throws") throw new Error(`${port} threw`);
    if (behaviour === "rejects")
      return Promise.reject(new Error(`${port} failed`));
    if (behaviour === "answers-nonsense") {
      return Promise.resolve(undefined as unknown as boolean);
    }
    return Promise.resolve(truth);
  }

  const directory: LiveNameDirectory = {
    holdsSlugOrHost: ({ slug, host }) =>
      respond(
        "directory",
        `${slug} ${host}`,
        (world.organizationSlugs?.includes(slug) ?? false) ||
          (world.mappedHosts?.includes(host) ?? false),
      ),
  };
  const signUps: SignUpNameStorePort = {
    isNameHeld: (slug) =>
      respond(
        "held",
        slug,
        (world.signUps ?? []).some(
          (row) =>
            row.slug === slug && !row.isConsumed && row.expiresAtMs > nowMs,
        ),
      ),
  };

  return {
    directory,
    signUps,
    asked,
    setBehaviour: (port, behaviour) => {
      behaviours[port] = behaviour;
    },
  };
}
