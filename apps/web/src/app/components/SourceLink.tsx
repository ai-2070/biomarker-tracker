import type { Citation } from "@bt/shared/core/types";
import { PaperLink } from "./PaperLink";

export const STUDY_LABEL: Record<Citation["studyType"], string> = {
  "meta-analysis": "Meta-analysis",
  rct: "Randomised trial",
  observational: "Observational study",
  animal: "Animal study",
  "in vitro": "Lab study",
  review: "Review",
  guideline: "Guideline",
};

/** A cited paper: its title linking to PubMed (or the DOI), with a preview, year and kind. */
export function SourceLink({ source: s }: { source: Citation }) {
  const url = s.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/` : `https://doi.org/${s.doi}`;
  return (
    <>
      <PaperLink
        href={url}
        source={{ title: s.title, year: s.year, kind: STUDY_LABEL[s.studyType], n: s.n }}
        target="_blank"
        rel="noopener noreferrer"
        className="text-ink underline underline-offset-2"
      >
        {s.title}
      </PaperLink>{" "}
      ({s.year}, {STUDY_LABEL[s.studyType]})
    </>
  );
}
