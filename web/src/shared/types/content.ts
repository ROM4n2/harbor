export type ArtworkVisibility = 'public' | 'private';

export type UserRole = 'owner' | 'partner';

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
  authorId?: string;
  title: string;
  description: string;
  visibility: ArtworkVisibility;
  tags: string[];
  coverUrl: string;
  thumbUrl?: string;
  category: string;
  year: number;
  sortOrder?: number;
  width?: number;
  height?: number;
  sizeBytes?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface HarborUser {
  id: string;
  username: string;
  role: UserRole;
}

export interface UploadLimits {
  max_upload_bytes: number;
  allowed_mime_types: string[];
  allowed_extensions: string[];
  thumb_max_dimension: number;
}

export interface ArtworkCounts {
  public: number;
  private: number;
  total: number;
}

export interface ArtworkUpdatePayload {
  title?: string;
  description?: string;
  category?: string;
  year?: number;
  visibility?: ArtworkVisibility;
  tags?: string[];
  sort_order?: number;
}

export interface AuditLogItem {
  id: number;
  actor_username: string;
  action: string;
  target_type: string;
  target_id: string;
  ip_hash: string;
  result: string;
  detail: Record<string, unknown>;
  created_at: string;
}
