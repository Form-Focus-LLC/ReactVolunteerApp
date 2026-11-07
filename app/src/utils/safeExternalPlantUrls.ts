const trustedExternalUrls = new Set([
  'https://www.texasinvasives.org/plant_database/detail.php?symbol=SOHA',
  'https://www.texasinvasives.org/plant_database/detail.php?symbol=TRSE6',
  'https://www.texasinvasives.org/plant_database/detail.php?symbol=RARU',
  'https://commons.wikimedia.org/wiki/File:Sorghum_halepense_plant4_NWS_-_Flickr_-_Macleay_Grass_Man.jpg',
  'https://commons.wikimedia.org/wiki/File:A_forage_plant.jpg',
  'https://commons.wikimedia.org/wiki/File:Sorghum_Halepense_Rhizome.jpg',
  'https://commons.wikimedia.org/wiki/File:ChineseTallowSeedpods.jpg',
  'https://commons.wikimedia.org/wiki/File:Triadica_sebifera-IMG_20180531_164952.jpg',
  'https://www.usgs.gov/media/images/chinese-tallow-tree-triadica-sebifera',
  'https://commons.wikimedia.org/wiki/File:Rapistrum_rugosum_leaf1_(14945663595).jpg',
  'https://commons.wikimedia.org/wiki/File:Rapistrum_rugosum_flower1_(14759246657).jpg',
  'https://commons.wikimedia.org/wiki/File:Rapistrum_rugosum_fruit5_(14922739956).jpg',
].map(url => new URL(url).toString()));

export function getSafeExternalUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;

  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== 'https:') return null;
    const normalized = url.toString();
    return trustedExternalUrls.has(normalized) ? normalized : null;
  } catch {
    return null;
  }
}
