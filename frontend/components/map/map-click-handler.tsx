'use client';

import { useEffect } from 'react';
import { useMapEvents } from 'react-leaflet';

interface MapClickHandlerProps {
  onMapClick: (lat: number, lng: number) => void;
  center?: [number, number] | null;
}

/** Listens for map clicks and recenters for GPS/search, not for manual map clicks. */
export function MapClickHandler({ onMapClick, center }: MapClickHandlerProps) {
  const map = useMapEvents({
    click(e) {
      onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });
  useEffect(() => {
    if (center) map.setView(center, map.getZoom(), { animate: false });
  }, [map, center]);
  return null;
}
