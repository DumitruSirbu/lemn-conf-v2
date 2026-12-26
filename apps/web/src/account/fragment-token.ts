import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

// How a token page gets its single-use token. The e-mail's link carries it after `#`, which the browser never sends to a
// server or in a `Referer`. The page reads it once and takes it out of the address at the same moment, so it is never
// left in the address bar, a history entry or a bookmark. From then on it lives in a ref: not in state, not in a
// prop, not in an attribute, and in no request but the one POST body.
//
// The address is removed twice, because the Next router copies it while it still holds the fragment. It keeps two
// copies: its state's `canonicalUrl`, which every `refresh` and server action writes back into the address, and the
// route it learned for this path, which any soft navigation to this same path (`replace`, `push`, a `Link`) writes
// back. The first removal is immediate and invisible to the router; the second tells the router, through its own
// patched `history.replaceState`, which ends the first copy. Nothing public ends the second, so a token page, and the
// claim dialog opened from one, make no router action (plan M8B-login-register-plan, L14b acceptance 6).

/** Exactly the 43 characters a minted token has (`mintEmailToken`: 32 bytes, base64url), after `#t=`. */
const FRAGMENT_TOKEN_PATTERN = /^#t=([A-Za-z0-9_-]{43})$/;

export type FragmentRead =
  | { readonly kind: "token"; readonly token: string }
  | { readonly kind: "none" };

const NO_TOKEN: FragmentRead = { kind: "none" };

/** The pieces of `window` this reads, so the read can be driven without a browser. */
export interface FragmentSource {
  readonly location: Pick<Location, "hash" | "pathname" | "search">;
  readonly history: Pick<History, "replaceState">;
}

/**
 * Reads the token from the fragment and removes the fragment. Anything in the fragment is removed, a malformed one
 * included, since a fragment that is not a token may still be part of one. The replacement keeps the path and the
 * query and drops nothing else. The router's history patch is installed in a passive effect, after the layout effect
 * this runs in, so this removal is the browser's alone: `tellRouterTheFragmentIsGone` is the second half.
 */
export function takeTokenFromFragment(source: FragmentSource): FragmentRead {
  const { hash, pathname, search } = source.location;
  if (hash === "") return NO_TOKEN;
  const token = FRAGMENT_TOKEN_PATTERN.exec(hash)?.[1];
  source.history.replaceState(null, "", pathname + search);
  return token === undefined ? NO_TOKEN : { kind: "token", token };
}

/**
 * Replaces the address with itself, without the fragment, through the router's patched `history.replaceState`: the
 * patch hands the new address to the router, which then holds one with no fragment. Once the router is mounted, it
 * is the only call that can end the router's copy; asking `location.hash` first is no test, as the address no longer
 * has one.
 */
export function tellRouterTheFragmentIsGone(source: FragmentSource): void {
  const { pathname, search } = source.location;
  source.history.replaceState(null, "", pathname + search);
}

/**
 * `reading` is what the server renders and the client hydrates with: the form, because the server cannot see the
 * fragment. The status leaves it once, in the layout effect, before the first paint the person can act on.
 */
export type FragmentTokenStatus = "reading" | "present" | "absent";

export interface FragmentToken {
  readonly status: FragmentTokenStatus;
  /** The token, for the one request that sends it. Empty until the status is `present`, and after `discard`. */
  readonly tokenRef: RefObject<string | undefined>;
  readonly discard: () => void;
}

/**
 * Reads the fragment once on mount. A ref guards the read: under React Strict Mode the effect runs twice, and the
 * second run would find the fragment already gone and wrongly report no token. The router is told in the effect that
 * follows the status change: the layout effect's state update renders again only after the first commit's passive
 * effects have run, and the router's history patch is one of them.
 */
export function useFragmentToken(): FragmentToken {
  const { status, tokenRef, discard } = useFragmentTokenState();
  return { status, tokenRef, discard };
}

interface FragmentTokenState extends FragmentToken {
  readonly isFragmentBroken: boolean;
  readonly setIsFragmentBroken: (isBroken: boolean) => void;
  readonly setStatus: (status: FragmentTokenStatus) => void;
}

function useFragmentTokenState(): FragmentTokenState {
  const tokenRef = useRef<string | undefined>(undefined);
  const hasReadRef = useRef(false);
  const hadFragmentRef = useRef(false);
  const [status, setStatus] = useState<FragmentTokenStatus>("reading");
  const [isFragmentBroken, setIsFragmentBroken] = useState(false);

  useLayoutEffect(() => {
    if (hasReadRef.current) return;
    hasReadRef.current = true;
    hadFragmentRef.current = window.location.hash !== "";
    const read = takeTokenFromFragment(window);
    tokenRef.current = read.kind === "token" ? read.token : undefined;
    setIsFragmentBroken(hadFragmentRef.current && read.kind === "none");
    setStatus(read.kind === "token" ? "present" : "absent");
  }, []);

  useEffect(() => {
    if (status === "reading" || !hadFragmentRef.current) return;
    hadFragmentRef.current = false;
    tellRouterTheFragmentIsGone(window);
  }, [status]);

  const discard = useCallback(() => {
    tokenRef.current = undefined;
  }, []);

  return {
    status,
    setStatus,
    isFragmentBroken,
    setIsFragmentBroken,
    tokenRef,
    discard,
  };
}

export interface ReopenableFragmentToken extends FragmentToken {
  /** The last fragment read held something that is no token, as a link a mail program cut short does. An address with no
   *  fragment at all is not broken: a reload leaves one. */
  readonly isFragmentBroken: boolean;
  /** Makes a token taken from a reopened address the one the page holds, and the status `present`. */
  readonly adopt: (token: string) => void;
}

/**
 * `useFragmentToken` for a page that the mail's link may be opened in again, in the tab that already holds it: the
 * browser then changes only the fragment and fires `hashchange`, loading nothing. An opt-in; the account pages do not
 * listen. A non-empty fragment is taken out of the address at once, a malformed one too, and handed to `onReopen`;
 * what to do with it (read it now, hold it until a request is answered, ignore a malformed one) is the page's.
 *
 * The router is already mounted by then and `history.replaceState` is its own patched copy, so the removal here is the
 * call that ends the router's copy of the address (`canonicalUrl`, the route learned for the path), as
 * `tellRouterTheFragmentIsGone` does after the first read.
 */
export function useReopenableFragmentToken(
  onReopen: (read: FragmentRead) => void,
): ReopenableFragmentToken {
  const { setStatus, setIsFragmentBroken, ...token } = useFragmentTokenState();
  const onReopenRef = useRef(onReopen);

  useLayoutEffect(() => {
    onReopenRef.current = onReopen;
  }, [onReopen]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === "") return;
      const read = takeTokenFromFragment(window);
      setIsFragmentBroken(read.kind === "none");
      onReopenRef.current(read);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [setIsFragmentBroken]);

  const adopt = useCallback(
    (reopened: string) => {
      token.tokenRef.current = reopened;
      setStatus("present");
    },
    [setStatus, token.tokenRef],
  );

  return { ...token, adopt };
}
