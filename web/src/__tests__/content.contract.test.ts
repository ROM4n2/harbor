import { describe, expect, it } from 'vitest';
import { artworks, filterPublicArtworks } from '../data/artworks';
import { profile } from '../data/profile';
import { projects } from '../data/projects';
import type { ArtworkItem } from '../types/content';

describe('M2 Content Contracts', () => {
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

  it('artworks have unique IDs, valid visibility, and public selector excludes private items', () => {
    expect(artworks.length).toBeGreaterThan(0);
    const seenIds = new Set<string>();

    for (const item of artworks) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(seenIds.has(item.id)).toBe(false);
      seenIds.add(item.id);

      expect(item.title.trim().length).toBeGreaterThan(0);
      expect(item.description.trim().length).toBeGreaterThan(0);
      expect(['public', 'private']).toContain(item.visibility);
      expect(item.tags.length).toBeGreaterThan(0);
      expect(item.coverUrl.trim().length).toBeGreaterThan(0);
      expect(item.category.trim().length).toBeGreaterThan(0);
      expect(item.year).toBeGreaterThanOrEqual(2020);
    }

    const publicFromData = filterPublicArtworks(artworks);
    expect(publicFromData.length).toBeGreaterThan(0);
    expect(publicFromData.every((item) => item.visibility === 'public')).toBe(true);

    const mixedFixture: ArtworkItem[] = [
      ...publicFromData,
      {
        id: 'private-draft-fixture',
        title: 'Internal Draft',
        description: 'Should never be exposed on art subdomain',
        visibility: 'private',
        tags: ['draft'],
        coverUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        category: 'Sketch',
        year: 2026,
      },
    ];
    const filtered = filterPublicArtworks(mixedFixture);
    expect(filtered.some((item) => item.id === 'private-draft-fixture')).toBe(false);
    expect(filtered.length).toBe(publicFromData.length);
  });
});
