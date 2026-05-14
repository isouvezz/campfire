export const SPATIAL_DEFAULTS = {
  mapWidth: 3200,
  mapHeight: 3200,
  spawnMargin: 50,
  moveSpeedPxPerSec: 350,
  maxHearableDistance: 300,
  hysteresisIn: 280,
  hysteresisOut: 320,
  positionBroadcastIntervalMs: 100,
  characterSize: 32,
  panner: {
    refDistance: 120,
    maxDistance: 600,
    rolloffFactor: 2,
    distanceModel: 'exponential' as const,
  },
  mobileGain: {
    fullVolumeBelow: 60,
    fadeEnd: 300,
  },
  nearbyVideoCapDesktop: 8,
  nearbyVideoCapMobile: 4,
  walkableBounds: { minX: 200, maxX: 3000, minY: 200, maxY: 3000 },
} as const;
