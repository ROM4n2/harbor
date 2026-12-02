export type ArtworkVisibility = 'public' | 'private';

export interface ContactLink {
  label: string;
  value: string;
  href?: string;
}

export interface SkillGroup {
  category: string;
  items: string[];
}

export interface Profile {
  name: string;
  headline: string;
  summary: string;
  location: string;
  targetRoles: string[];
  skills: SkillGroup[];
  contacts: ContactLink[];
}

export interface ProjectItem {
  id: string;
  title: string;
  role: string;
  period: string;
  summary: string;
  architecture: string;
  highlights: string[];
  techStack: string[];
  metrics: string[];
  repoUrl?: string;
}

export interface ArtworkItem {
  id: string;
  title: string;
  description: string;
  visibility: ArtworkVisibility;
  tags: string[];
  coverUrl: string;
  category: string;
  year: number;
}
