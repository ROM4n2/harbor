import { describe, expect, it } from 'vitest';
import { profile } from '@/data/profile';
import { projects } from '@/data/projects';
import { filterPublicArtworks } from '@/features/artworks/ArtworkGallery';
import type { ArtworkItem } from '@/shared/types/content';

describe('M2.5 Content Contracts', () => {
  it('profile exposes complete job-search identity and target roles', () => {
    expect(profile.name.trim().length).toBeGreaterThan(0);
    expect(profile.headline.trim().length).toBeGreaterThan(0);
    expect(profile.summary.trim().length).toBeGreaterThan(0);
    expect(profile.targetRoles.length).toBeGreaterThan(0);
    expect(profile.skills.length).toBeGreaterThan(0);
    expect(profile.contacts.length).toBeGreaterThan(0);
  });

  it('projects have unique IDs, non-empty engineering details, and no private/game leakage', () => {
    expect(projects.length).toBeGreaterThan(0);
    const seenIds = new Set<string>();

    for (const project of projects) {
      expect(project.id.trim().length).toBeGreaterThan(0);
      expect(seenIds.has(project.id)).toBe(false);
      seenIds.add(project.id);

      expect(project.title.trim().length).toBeGreaterThan(0);
      expect(project.role.trim().length).toBeGreaterThan(0);
      expect(project.summary.trim().length).toBeGreaterThan(0);
      expect(project.architecture.trim().length).toBeGreaterThan(0);
      expect(project.highlights.length).toBeGreaterThan(0);
      expect(project.techStack.length).toBeGreaterThan(0);
      expect(project.metrics.length).toBeGreaterThan(0);

      const serialized = JSON.stringify(project).toLowerCase();
      expect(serialized).not.toContain('_private_media');
      expect(serialized).not.toContain('travel-frog');
    }
  });

  it('filterPublicArtworks strictly excludes private items and retains public items', () => {
    const fixture: ArtworkItem[] = [
      {
        id: 'public-fixture',
        title: 'Public Study',
        description: 'Visible on art.',
        visibility: 'public',
        tags: ['ui'],
        coverUrl: '/media/public/pub.webp',
        category: 'UI',
        year: 2026,
      },
      {
        id: 'private-draft-fixture',
        title: 'Internal Draft',
        description: 'Should never be exposed on art subdomain',
        visibility: 'private',
        tags: ['draft'],
        coverUrl: '/api/v1/media/priv',
        category: 'Sketch',
        year: 2026,
      },
    ];
    const filtered = filterPublicArtworks(fixture);
    expect(filtered.map((item) => item.id)).toEqual(['public-fixture']);
  });
});
