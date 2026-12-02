// Shared types. Safe to import from both server and client code.

export type Category =
  | "Internships"
  | "Hackathons"
  | "Competitions"
  | "Scholarships"
  | "Fellowships"
  | "Open Source";

export const CATEGORIES: Category[] = [
  "Internships",
  "Hackathons",
  "Competitions",
  "Scholarships",
  "Fellowships",
  "Open Source",
];

export type OppType =
  | "Internship"
  | "Hackathon"
  | "Competition"
  | "Scholarship"
  | "Fellowship"
  | "Open Source";

export const OPP_TYPES: OppType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

export type Mode = "Online" | "In-person" | "Hybrid" | "Remote" | "Unknown";

export interface Source {
  name: string;
  url: string;
  domain: string;
  category: Category;
  jsHeavy?: boolean;
}

export interface Understanding {
  categories: Category[];
  keywords: string[];
  skills: string[];
  level: string;
  location_preference: string;
  search_queries: string[];
}

export interface Opportunity {
  id: string;
  title: string;
  organization: string;
  type: OppType;
  mode: Mode;
  location: string;
  deadline_text: string;
  deadline_iso: string | null;
  eligibility: string;
  stipend_or_prize: string | null;
  link: string;
  evidence: string;
  keyword_matches: string[];
  fit_score: number;
  why_it_fits: string;
  source_name: string;
  page_url: string;
}

export type SourceStatus = "ok" | "thin" | "failed" | "unused";

export interface SourceReport {
  name: string;
  url: string;
  category: Category;
  status: SourceStatus;
  chars: number;
  found: number;
}

export type StepId = "understand" | "search" | "read" | "match" | "done";

export type PageStatus = "reading" | "ok" | "thin" | "failed" | "matched";

export interface RadarRequest {
  lookingFor: string;
  profile: string;
  categories?: Category[]; // empty or missing = "All"
}

export type RadarEvent =
  | { type: "step"; step: StepId; status: "active" | "done" }
  | { type: "understanding"; data: Understanding }
  | { type: "page"; url: string; label: string; status: PageStatus; found?: number }
  | { type: "sources"; data: SourceReport[] }
  | { type: "partial"; data: Opportunity[] } // items from one page, before final ranking
  | { type: "results"; data: Opportunity[]; dropped: number }
  | { type: "error"; message: string };
