export type SpriteKey =
  | 'lds_loco'
  | 'car_tanker'
  | 'car_tanker_oil'
  | 'car_container'
  | 'car_minecar'
  | 'car_flatbed_cargo'
  | 'car_flatbed_empty'
  | 'car_timber'
  | 'machine_lk'
  | 'machine_lk_back'
  | 'machine_paliwiak'
  | 'machine_truck'
  | 'machine_land';

const SPRITE_KEYS: SpriteKey[] = [
  'lds_loco',
  'car_tanker',
  'car_tanker_oil',
  'car_container',
  'car_minecar',
  'car_flatbed_cargo',
  'car_flatbed_empty',
  'car_timber',
  'machine_lk',
  'machine_lk_back',
  'machine_paliwiak',
  'machine_truck',
  'machine_land',
];

const cache: Partial<Record<SpriteKey, HTMLImageElement>> = {};
let started = false;

export function preloadSprites(): void {
  if (started || typeof Image === 'undefined') return;
  started = true;
  for (const key of SPRITE_KEYS) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `./sprites/${key}.png`;
    cache[key] = img;
  }
}

export function getSprite(key: SpriteKey): HTMLImageElement | null {
  if (!started) preloadSprites();
  const img = cache[key];
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  return img;
}
