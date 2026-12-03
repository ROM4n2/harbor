import rawManifest from '@/config/geometry-manifest.json';
import type { Point2D, QuadCorners } from '@/shared/stage/homography';

export interface HotspotSpec {
  target: string;
  label?: string;
  corners: QuadCorners;
  callout_anchor?: Point2D;
  dock_anchor?: Point2D;
}

export interface ConsoleBaySpec {
  corners: QuadCorners;
  callout_anchor: Point2D;
}

export interface WallSlotSpec {
  corners: QuadCorners;
  mat_color: string;
}

export interface FlatZoneSpec {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HomePlateSpec {
  file: string;
  width: number;
  height: number;
  size_kb: number;
  webp_quality: number;
  hotspots: {
    berth_01_upper_screen: HotspotSpec & { callout_anchor: Point2D; dock_anchor: Point2D };
    berth_02_lower_front_face: HotspotSpec & { callout_anchor: Point2D; dock_anchor: Point2D };
    berth_02_lower_side_face: HotspotSpec;
  };
}

export interface CvPlateSpec {
  file: string;
  width: number;
  height: number;
  size_kb: number;
  webp_quality: number;
  console_bays: {
    p01_left_bay: ConsoleBaySpec;
    p02_center_bay: ConsoleBaySpec;
    p03_right_bay: ConsoleBaySpec;
  };
}

export interface ArtPlateSpec {
  file: string;
  width: number;
  height: number;
  size_kb: number;
  webp_quality: number;
  wall_slots: {
    slot_01_foreground_left: WallSlotSpec;
    slot_02_midground_plinth: WallSlotSpec;
    slot_03_deep_center: WallSlotSpec;
    slot_04_far_back: WallSlotSpec;
  };
}

export interface SpacePlateSpec {
  file: string;
  width: number;
  height: number;
  size_kb: number;
  webp_quality: number;
  flat_zones_0deg: {
    left_ruler_safe_margin_x: number;
    new_work_mat_zone: FlatZoneSpec;
    three_step_slip_bar: FlatZoneSpec;
    prints_library_stack: FlatZoneSpec;
    owner_audit_ledger: FlatZoneSpec;
  };
}

export interface GeometryManifest {
  coordinate_system: string;
  plates: {
    'home-desktop': HomePlateSpec;
    'home-mobile': HomePlateSpec;
    'cv-desktop': CvPlateSpec;
    'art-desktop': ArtPlateSpec;
    'space-desktop': SpacePlateSpec;
  };
}

export const geometryManifest = rawManifest as unknown as GeometryManifest;

export const HARBOR_URLS = {
  apex: 'https://xn--my-qc1d4t.world',
  cv: 'https://xn--my-qc1d4t.world/cv',
  art: 'https://art.xn--my-qc1d4t.world',
  space: 'https://space.xn--my-qc1d4t.world',
} as const;
