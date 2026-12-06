/** Cookie holding the admin's active location id; translated to the API's
 * `x-location-id` header by the BFF and by server-side API calls. */
export const LOCATION_COOKIE = "comdigit-location";

/** The API header the backend reads to scope a request to a location. */
export const LOCATION_HEADER = "x-location-id";
