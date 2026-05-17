import axios from "axios";

const BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

/**
 * Fetch store data for the current viewport.
 *
 * @param {object} bounds - { ne: {lat, lng}, sw: {lat, lng} }
 * @param {number} zoom   - current map zoom level
 * @param {object} filters - { state, brand, status } (all optional strings)
 */
export const fetchStores = async (bounds, zoom, filters = {}) => {
  const params = {
    ne_lat: bounds.ne.lat,
    ne_lng: bounds.ne.lng,
    sw_lat: bounds.sw.lat,
    sw_lng: bounds.sw.lng,
    zoom,
  };

  // Only attach filter params when they have a value
  if (filters.state) params.state = filters.state;
  if (filters.brand) params.brand = filters.brand;
  if (filters.status) params.status = filters.status;

  const res = await axios.get(`${BASE_URL}/stores`, { params });
  return res.data;
};
