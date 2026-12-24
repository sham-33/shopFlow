/** A part of a policy document, small enough to give to the model. */
export interface PolicyPassage {
  /** The document's title. */
  document: string;
  /** The heading it stands under. */
  section: string;
  /** Page of the PDF on which the passage starts, from 1. */
  page: number;
  text: string;
}

export interface PolicySearch {
  /** The passages closest in meaning to the query, best first. They may still not answer it. */
  search(query: string, limit: number): Promise<PolicyPassage[]>;
}
