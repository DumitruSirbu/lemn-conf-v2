import type { Capability } from "../account/capabilities.js";
import {
  ADMIN_PAGE_CAPABILITY,
  type AdminOrganizationKind,
} from "./staff-pages.js";

/** The steps of the "getting started" panel, in the order it draws them. None is ever drawn as done. */
export type GettingStartedStep = "prices" | "preset" | "share";

/** Who is looking: the organization's kind and the capabilities the session holds, not those its role names. */
export interface GettingStartedViewer {
  readonly kind: AdminOrganizationKind;
  readonly capabilities: readonly Capability[];
}

/** Which of an organization's values are the deployment's own, under the names its settings row gives them. */
export interface DeploymentValueFlags {
  readonly usesDeploymentNotificationAddress: boolean;
  readonly usesDeploymentShopPhone: boolean;
  readonly usesDeploymentOrigin: boolean;
}

/** What the server reads for an eligible viewer. It is handed to a client screen, so it stays plain data. */
export interface GettingStartedFacts {
  readonly activePriceSequence: number;
  /** Whether any live preset is published: a hidden one is offered to no customer. */
  readonly hasPublishedPreset: boolean;
  /** Where the organization's customers start a kitchen. */
  readonly shareLink: string;
}

export interface GettingStartedProgress {
  readonly facts: GettingStartedFacts | undefined;
  /** The sent kitchens with no filter applied; `undefined` until the list has answered. */
  readonly sentKitchenTotal: number | undefined;
}

/** Version 1 is the sample book provisioning writes, so the second is the first the organization published itself. */
const FIRST_OWN_PRICE_SEQUENCE = 2;

/** What the steps ask of the viewer: publishing prices, saving a kitchen as a preset, and publishing that preset. */
const REQUIRED_CAPABILITIES: readonly Capability[] = [
  ADMIN_PAGE_CAPABILITY.publish,
  "preset.create",
  ADMIN_PAGE_CAPABILITY.presets,
];

/** The part of eligibility that needs no read: whoever fails it has nothing read on their behalf. */
export function mayReadGettingStarted({
  kind,
  capabilities,
}: GettingStartedViewer): boolean {
  return (
    kind === "manufacturer" &&
    REQUIRED_CAPABILITIES.every((required) => capabilities.includes(required))
  );
}

/** An organization that uses any of the deployment's values was not provisioned by sign-up, so it has no first run. */
export function isEligibleForGettingStarted(
  viewer: GettingStartedViewer,
  flags: DeploymentValueFlags,
): boolean {
  return (
    mayReadGettingStarted(viewer) &&
    !flags.usesDeploymentNotificationAddress &&
    !flags.usesDeploymentShopPhone &&
    !flags.usesDeploymentOrigin
  );
}

/** The open steps. An empty answer draws no panel, and so does any fact not read: its step would look done. */
export function gettingStartedStepsOf({
  facts,
  sentKitchenTotal,
}: GettingStartedProgress): readonly GettingStartedStep[] {
  if (facts === undefined || sentKitchenTotal === undefined) return [];
  const steps: GettingStartedStep[] = [];
  if (facts.activePriceSequence < FIRST_OWN_PRICE_SEQUENCE) {
    steps.push("prices");
  }
  if (!facts.hasPublishedPreset) steps.push("preset");
  if (sentKitchenTotal === 0) steps.push("share");
  return steps;
}
