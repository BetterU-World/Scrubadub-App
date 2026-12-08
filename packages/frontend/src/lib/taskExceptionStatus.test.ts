import { describe, expect, it } from "vitest";
import { getJobPrimaryStatus } from "./partnerJobStatus";
import { getClientStatusTranslationKey } from "./clientPresentation";

describe("non-completion status compatibility", () => {
  it("keeps recipient exception review distinct from its in-progress partner bridge", () => {
    expect(
      getJobPrimaryStatus({
        status: "exception_review",
        sharedFromJobId: "source",
        partnerResponseStatus: "in_progress",
      }),
    ).toBe("exception_review");
  });
  it("gives client presentations an incomplete fallback, not successful completion", () => {
    expect(getClientStatusTranslationKey("job", "exception_review")).toBe(
      "clientPresentation.statuses.inProgress",
    );
  });
});
