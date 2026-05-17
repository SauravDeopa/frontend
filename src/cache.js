const cache = new Map();

export const getCacheKey = (bounds, zoom) =>
  JSON.stringify({
    ...bounds,
    zoom: Math.round(zoom),
  });

export const getCached = (key) => cache.get(key);
export const setCache = (key, data) => cache.set(key, data);