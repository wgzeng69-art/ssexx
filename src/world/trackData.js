// Minimal stand-in for the old map data: the car code only needs these names.
export const ZONES = { city: { id: 0, width: 17, label: 'Test ground' } };
export const isWaterAt = () => false;
export const MAP = { id: 'testground', edge: false, isWaterAt, terrain: { x0: -1e5, z0: -1e5, size: 2e5 } };
