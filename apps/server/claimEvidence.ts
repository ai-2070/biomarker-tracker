// The claim check is shared with the Android app (packages/shared/src/brain/claimCheck.ts); here it uses the server's Brain.
import { checkClaimEvidence as check } from "@bt/shared/brain/claimCheck";
import { ask } from "./assistant";
import "./knowledge";

export { ClaimEvidenceError, parseClaimRequest } from "@bt/shared/brain/claimCheck";

export const checkClaimEvidence = (value: unknown, opts: { signal?: AbortSignal; fetchFn?: typeof fetch } = {}) => check(value, ask, opts);
